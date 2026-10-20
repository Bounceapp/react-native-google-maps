package com.usebounce.googlemaps

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import androidx.annotation.MainThread
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.Circle
import com.google.android.gms.maps.model.CircleOptions
import com.google.android.gms.maps.model.Dash
import com.google.android.gms.maps.model.Gap
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.MapStyleOptions
import com.google.android.gms.maps.model.Marker
import com.google.android.gms.maps.model.MarkerOptions
import com.google.android.gms.maps.model.PatternItem
import com.google.android.gms.maps.model.Polygon
import com.google.android.gms.maps.model.PolygonOptions
import com.google.android.gms.maps.model.Polyline
import com.google.android.gms.maps.model.PolylineOptions
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.Collections
import java.util.WeakHashMap
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine

@SuppressLint("ViewConstructor")
class RNGoogleMapsView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // MapView adds and lays out its own children (logo, compass, renderer surface). React Native
  // doesn't lay out views it didn't create, so let Android do it.
  override val shouldUseAndroidLayout = true

  // Props. Applied in onPropsUpdated, after each batch of prop changes.
  var initialCamera: CameraRecord? = null
  var mapId: String? = null
  var liteMode = false
  var mapStyle: String? = null
  var mapType: String? = null
  var padding: InsetsRecord? = null
  var minZoom: Double? = null
  var maxZoom: Double? = null
  var showsUserLocation = false
  var scrollEnabled = true
  var zoomEnabled = true
  var rotateEnabled = true
  var tiltEnabled = true
  var zoomControlsEnabled = false

  private val onMapReady by EventDispatcher<Map<String, Any?>>()
  private val onMapPress by EventDispatcher<Map<String, Any?>>()
  private val onMarkerPress by EventDispatcher<Map<String, Any?>>()
  private val onCameraMoveStart by EventDispatcher<Map<String, Any?>>()
  private val onCameraIdle by EventDispatcher<Map<String, Any?>>()

  private var mapView: MapView? = null
  private var map: GoogleMap? = null
  private val density = resources.displayMetrics.density
  private var applied = AppliedProps()
  private var lastMoveWasGesture = false
  private var touchX = Float.NaN
  private var touchY = Float.NaN

  /** Set in [destroy]; the MapView itself is torn down a moment later (see there). */
  private var dropped = false

  /** Work tied to this map. Cancelled in [destroy], so nothing it waits on keeps the view alive. */
  private val viewScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

  private val lifecycle = MapLifecycle(object : MapLifecycle.Target {
    override fun onCreate() { mapView?.onCreate(null) }
    override fun onStart() { mapView?.onStart() }
    override fun onResume() { mapView?.onResume() }
    override fun onPause() { mapView?.onPause() }
    override fun onStop() { mapView?.onStop() }
    override fun onDestroy() { mapView?.onDestroy() }
  })

  private val markers = FeatureLayer<MarkerRecord, Marker>(
    idOf = { it.id },
    create = ::createMarker,
    update = ::updateMarker,
    remove = { it.remove() },
  )

  private val polylines = FeatureLayer<PolylineRecord, Polyline>(
    idOf = { it.id },
    create = { requireMap().addPolyline(polylineOptions(it)) },
    update = { handle, _, next -> updatePolyline(handle, next) },
    remove = { it.remove() },
  )

  private val polygons = FeatureLayer<PolygonRecord, Polygon>(
    idOf = { it.id },
    create = { requireMap().addPolygon(polygonOptions(it)) },
    update = { handle, _, next -> updatePolygon(handle, next) },
    remove = { it.remove() },
  )

  private val circles = FeatureLayer<CircleRecord, Circle>(
    idOf = { it.id },
    create = { requireMap().addCircle(circleOptions(it)) },
    update = { handle, _, next -> updateCircle(handle, next) },
    remove = { it.remove() },
  )

  /** What hosts this view (see [observeHost]). Null while detached, or when nothing reports one. */
  private var host: Lifecycle? = null
  private var replayingHost = false
  private val hostObserver = LifecycleEventObserver { _, event ->
    if (replayingHost) return@LifecycleEventObserver
    lifecycle.setHost(hostState(event.targetState))
    // Not the end of the map: under react-native-screens the host is a Fragment's view lifecycle,
    // which ends on every push while React Native keeps the view. The map is destroyed only when
    // the view is dropped; on its next attach it follows the new owner.
    if (event == Lifecycle.Event.ON_DESTROY) stopObservingHost()
    // Location permission is usually granted in a dialog over the map, which pauses the host.
    if (event == Lifecycle.Event.ON_RESUME) map?.let(::applyProps)
  }

  init {
    MapRegistry.add(this)
  }

  // region Lifecycle

  /** Creates the map on the first props batch, when the construction-only options are known. */
  fun onPropsUpdated() {
    if (dropped) return
    if (mapView == null) {
      createMap()
    } else {
      map?.let(::applyProps)
    }
  }

  private fun createMap() {
    val options = GoogleMapOptions()
      .liteMode(liteMode)
      .mapToolbarEnabled(false)
    mapId?.let(options::mapId)
    initialCamera?.let { options.camera(cameraPosition(it, null)) }

    val view = MapView(context, options)
    mapView = view
    addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    lifecycle.create()
    viewScope.launch {
      setUpMap(view.awaitMap())
      // onMapReady promises that the camera and bounds are readable and that ref commands run at
      // once. A ready map alone doesn't give that: the projection needs the view's size too.
      awaitLaidOut()
      dispatchMapReady()
    }
  }

  private fun setUpMap(map: GoogleMap) {
    this.map = map

    map.uiSettings.isMyLocationButtonEnabled = false
    map.uiSettings.isMapToolbarEnabled = false
    map.uiSettings.isIndoorLevelPickerEnabled = false

    // Returning true skips the SDK's default: centring the camera and opening an info window.
    map.setOnMarkerClickListener { marker ->
      val tapped = marker.tag as? String
      val id = tapped?.let { topmostMarkerAtTouch(map, it) }
      if (id != null && markers.data(id)?.tappable != false) onMarkerPress(mapOf("id" to id))
      true
    }
    map.setOnMapClickListener { onMapPress(mapOf("coordinate" to latLngMap(it))) }
    map.setOnCameraMoveStartedListener { reason ->
      lastMoveWasGesture = reason == GoogleMap.OnCameraMoveStartedListener.REASON_GESTURE
      onCameraMoveStart(mapOf("gesture" to lastMoveWasGesture))
    }
    map.setOnCameraIdleListener { onCameraIdle(cameraEvent(map)) }

    applyProps(map)
  }

  private fun dispatchMapReady() {
    // The size in dp, so JS can fit bounds before its own onLayout event arrives.
    onMapReady(mapOf("width" to width / density.toDouble(), "height" to height / density.toDouble()))
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    // Remember where the finger went down; the SDK's marker click doesn't say.
    if (event.actionMasked == MotionEvent.ACTION_DOWN) {
      touchX = event.x
      touchY = event.y
    }
    return super.dispatchTouchEvent(event)
  }

  /** See [topmostHit]: the SDK ignores zIndex between overlapping markers, so pick ourselves. */
  private fun topmostMarkerAtTouch(map: GoogleMap, sdkChoice: String): String {
    if (touchX.isNaN()) return sdkChoice
    val projection = map.projection
    val boxes = markers.entries().mapNotNull { (data, marker) ->
      if (!data.tappable || !marker.isVisible) return@mapNotNull null
      val (width, height) = data.icon?.let(IconLoader::size) ?: defaultMarkerSize()
      val point = projection.toScreenLocation(marker.position)
      HitBox(
        id = data.id,
        left = point.x - data.anchorX.toFloat() * width,
        top = point.y - data.anchorY.toFloat() * height,
        width = width.toFloat(),
        height = height.toFloat(),
        zIndex = data.zIndex.toFloat(),
      )
    }
    return topmostHit(boxes, touchX, touchY, sdkChoice)
  }

  /** The SDK's default red pin, roughly 27×43 dp. */
  private fun defaultMarkerSize() = px(27.0) to px(43.0)

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    observeHost()
    lifecycle.setAttached(true)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    // React Native detaches and re-attaches views synchronously when it reparents them. Wait a
    // main-loop turn so those moves don't pause and resume the renderer.
    post {
      if (!isAttachedToWindow) {
        lifecycle.setAttached(false)
        stopObservingHost()
      }
    }
  }

  /**
   * Follows the lifecycle of the window this view is in: the Activity, or a dialog (an RN `<Modal>`)
   * when it has an owner, else the current Activity. With neither, the host counts as resumed.
   * The map then pauses with the host and stops only when the host stops, as MapView expects.
   */
  private fun observeHost() {
    val next = (findViewTreeLifecycleOwner() ?: appContext.currentActivity as? LifecycleOwner)?.lifecycle
    if (next === host) return
    stopObservingHost()
    host = next
    if (next != null) {
      // addObserver replays every step up to the host's state (created, started, resumed). An
      // attached map would follow them down and back up, so skip them and jump to the state.
      replayingHost = true
      next.addObserver(hostObserver)
      replayingHost = false
    }
    lifecycle.setHost(next?.currentState?.let(::hostState) ?: MapLifecycle.State.RESUMED)
  }

  private fun hostState(state: Lifecycle.State) = when (state) {
    Lifecycle.State.RESUMED -> MapLifecycle.State.RESUMED
    Lifecycle.State.STARTED -> MapLifecycle.State.STARTED
    else -> MapLifecycle.State.CREATED
  }

  private fun stopObservingHost() {
    host?.removeObserver(hostObserver)
    host = null
  }

  fun onLowMemory() {
    mapView?.onLowMemory()
  }

  fun destroy() {
    if (dropped) return
    dropped = true
    viewScope.cancel()
    MapRegistry.remove(this)
    stopObservingHost()
    markers.clear()
    polylines.clear()
    polygons.clear()
    circles.clear()
    map?.let {
      it.setOnMarkerClickListener(null)
      it.setOnMapClickListener(null)
      it.setOnCameraMoveStartedListener(null)
      it.setOnCameraIdleListener(null)
      it.clear()
    }
    map = null
    // Fabric drops views from inside a Choreographer frame callback, and MapView.onPause/onStop/
    // onDestroy called there can leave the SDK renderer's own frame callback queued for good,
    // holding the whole MapView (play-services-maps 20.1.0, see docs/DESIGN.md). So tear the
    // MapView down from a plain main-thread message instead.
    Handler(Looper.getMainLooper()).post {
      lifecycle.destroy()
      mapView = null
      removeAllViews()
    }
  }

  // endregion

  // region Props

  private data class AppliedProps(
    val mapStyle: String? = null,
    val mapType: Int? = null,
    val padding: List<Int>? = null,
    val minZoom: Double? = null,
    val maxZoom: Double? = null,
    val showsUserLocation: Boolean? = null,
  )

  private fun applyProps(map: GoogleMap) {
    val next = AppliedProps(
      mapStyle = mapStyle,
      mapType = when (mapType) {
        "satellite" -> GoogleMap.MAP_TYPE_SATELLITE
        "hybrid" -> GoogleMap.MAP_TYPE_HYBRID
        "terrain" -> GoogleMap.MAP_TYPE_TERRAIN
        else -> GoogleMap.MAP_TYPE_NORMAL
      },
      padding = padding?.let { listOf(px(it.left), px(it.top), px(it.right), px(it.bottom)) } ?: listOf(0, 0, 0, 0),
      minZoom = minZoom,
      maxZoom = maxZoom,
      showsUserLocation = showsUserLocation && hasLocationPermission(),
    )
    // Some of these setters re-render the map, so only call them when something changed.
    if (next.mapStyle != applied.mapStyle) map.setMapStyle(next.mapStyle?.let(::MapStyleOptions))
    if (next.mapType != applied.mapType) map.mapType = next.mapType!!
    if (next.padding != applied.padding) next.padding!!.let { (l, t, r, b) -> map.setPadding(l, t, r, b) }
    if (next.minZoom != applied.minZoom || next.maxZoom != applied.maxZoom) {
      map.resetMinMaxZoomPreference()
      next.minZoom?.let { map.setMinZoomPreference(it.toFloat()) }
      next.maxZoom?.let { map.setMaxZoomPreference(it.toFloat()) }
    }
    if (next.showsUserLocation != applied.showsUserLocation) setMyLocationEnabled(map, next.showsUserLocation == true)
    applied = next

    with(map.uiSettings) {
      isScrollGesturesEnabled = scrollEnabled
      isZoomGesturesEnabled = zoomEnabled
      isRotateGesturesEnabled = rotateEnabled
      isTiltGesturesEnabled = tiltEnabled
      isZoomControlsEnabled = zoomControlsEnabled
    }
  }

  @SuppressLint("MissingPermission")
  private fun setMyLocationEnabled(map: GoogleMap, enabled: Boolean) {
    map.isMyLocationEnabled = enabled
  }

  private fun hasLocationPermission(): Boolean =
    listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION).any {
      ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
    }

  // endregion

  // region Markers & shapes

  fun applyMarkers(diff: MarkerDiffRecord) = markers.apply(diff.upserts, diff.removes)

  fun applyPolylines(diff: PolylineDiffRecord) = polylines.apply(diff.upserts, diff.removes)

  fun applyPolygons(diff: PolygonDiffRecord) = polygons.apply(diff.upserts, diff.removes)

  fun applyCircles(diff: CircleDiffRecord) = circles.apply(diff.upserts, diff.removes)

  private fun createMarker(data: MarkerRecord): Marker {
    val icon = data.icon?.let(IconLoader::cached)
    val options = MarkerOptions()
      .position(LatLng(data.latitude, data.longitude))
      .anchor(data.anchorX.toFloat(), data.anchorY.toFloat())
      .zIndex(data.zIndex.toFloat())
      .alpha(data.opacity.toFloat())
      .rotation(data.rotation.toFloat())
      .flat(data.flat)
      .title(data.accessibilityLabel)
      // Hidden until its icon is loaded, so the default red pin never flashes.
      .visible(data.icon == null || icon != null)
    icon?.let(options::icon)

    val marker = requireMap().addMarker(options)
      ?: error("GoogleMap.addMarker returned null")
    marker.tag = data.id
    if (data.icon != null && icon == null) loadIcon(marker, data.id, data.icon!!)
    return marker
  }

  private fun updateMarker(marker: Marker, previous: MarkerRecord, next: MarkerRecord) {
    if (previous.latitude != next.latitude || previous.longitude != next.longitude) {
      marker.position = LatLng(next.latitude, next.longitude)
    }
    if (previous.anchorX != next.anchorX || previous.anchorY != next.anchorY) {
      marker.setAnchor(next.anchorX.toFloat(), next.anchorY.toFloat())
    }
    if (previous.zIndex != next.zIndex) marker.zIndex = next.zIndex.toFloat()
    if (previous.opacity != next.opacity) marker.alpha = next.opacity.toFloat()
    if (previous.rotation != next.rotation) marker.rotation = next.rotation.toFloat()
    if (previous.flat != next.flat) marker.isFlat = next.flat
    if (previous.accessibilityLabel != next.accessibilityLabel) marker.title = next.accessibilityLabel

    val previousKey = previous.icon?.let(IconLoader::key)
    val nextIcon = next.icon
    if (previousKey != nextIcon?.let(IconLoader::key)) {
      if (nextIcon == null) {
        marker.setIcon(null)
        marker.isVisible = true
      } else {
        // Keep showing the previous icon until the new one is ready.
        IconLoader.cached(nextIcon)?.let(marker::setIcon) ?: loadIcon(marker, next.id, nextIcon)
      }
    }
  }

  private fun loadIcon(marker: Marker, id: String, icon: IconRecord) {
    IconLoader.load(context, icon) { descriptor ->
      // The marker may have been removed, or given another icon, while this one loaded.
      if (markers.handle(id) !== marker) return@load
      if (markers.data(id)?.icon?.let(IconLoader::key) != IconLoader.key(icon)) return@load
      descriptor?.let(marker::setIcon)
      marker.isVisible = true
    }
  }

  private fun polylineOptions(data: PolylineRecord) = PolylineOptions()
    .addAll(points(data.coordinates))
    .color(argb(data.color))
    .width(px(data.width).toFloat())
    .pattern(pattern(data.dashPattern))
    .geodesic(data.geodesic)
    .zIndex(data.zIndex.toFloat())

  private fun updatePolyline(polyline: Polyline, data: PolylineRecord) {
    polyline.points = points(data.coordinates)
    polyline.color = argb(data.color)
    polyline.width = px(data.width).toFloat()
    polyline.pattern = pattern(data.dashPattern)
    polyline.isGeodesic = data.geodesic
    polyline.zIndex = data.zIndex.toFloat()
  }

  // Shapes aren't clickable (the SDK default), so taps reach the map's click listener.
  private fun polygonOptions(data: PolygonRecord) = PolygonOptions()
    .addAll(points(data.coordinates))
    .apply { data.holes.forEach { addHole(points(it)) } }
    .fillColor(argb(data.fillColor))
    .strokeColor(argb(data.strokeColor))
    .strokeWidth(px(data.strokeWidth).toFloat())
    .geodesic(data.geodesic)
    .zIndex(data.zIndex.toFloat())

  private fun updatePolygon(polygon: Polygon, data: PolygonRecord) {
    polygon.points = points(data.coordinates)
    polygon.holes = data.holes.map(::points)
    polygon.fillColor = argb(data.fillColor)
    polygon.strokeColor = argb(data.strokeColor)
    polygon.strokeWidth = px(data.strokeWidth).toFloat()
    polygon.isGeodesic = data.geodesic
    polygon.zIndex = data.zIndex.toFloat()
  }

  private fun circleOptions(data: CircleRecord) = CircleOptions()
    .center(LatLng(data.latitude, data.longitude))
    .radius(data.radius)
    .fillColor(argb(data.fillColor))
    .strokeColor(argb(data.strokeColor))
    .strokeWidth(px(data.strokeWidth).toFloat())
    .zIndex(data.zIndex.toFloat())

  private fun updateCircle(circle: Circle, data: CircleRecord) {
    circle.center = LatLng(data.latitude, data.longitude)
    circle.radius = data.radius
    circle.fillColor = argb(data.fillColor)
    circle.strokeColor = argb(data.strokeColor)
    circle.strokeWidth = px(data.strokeWidth).toFloat()
    circle.zIndex = data.zIndex.toFloat()
  }

  private fun argb(value: Double): Int = value.toLong().toInt()

  private fun points(flat: DoubleArray): List<LatLng> =
    List(flat.size / 2) { LatLng(flat[it * 2], flat[it * 2 + 1]) }

  private fun pattern(dashes: DoubleArray): List<PatternItem>? {
    if (dashes.isEmpty()) return null
    return dashes.mapIndexed { i, length ->
      if (i % 2 == 0) Dash(px(length).toFloat()) else Gap(px(length).toFloat())
    }
  }

  // endregion

  // region Camera

  /** Returns when the camera arrives, or when a gesture or another command interrupts it. */
  suspend fun animateCamera(camera: CameraRecord, duration: Double) {
    val map = map ?: throw MapNotReadyException()
    val update = CameraUpdateFactory.newCameraPosition(cameraPosition(camera, map.cameraPosition))
    if (duration == 0.0) return map.moveCamera(update)
    // A child of the view's scope, so dropping the view ends the call: nothing says the SDK calls
    // onCancel when the map goes away mid-animation.
    val animation = viewScope.async {
      suspendCancellableCoroutine { continuation ->
        val callback = object : GoogleMap.CancelableCallback {
          override fun onFinish() = continuation.resume(Unit)
          override fun onCancel() = continuation.resume(Unit)
        }
        if (duration < 0) map.animateCamera(update, callback)
        else map.animateCamera(update, duration.toInt().coerceAtLeast(1), callback)
        continuation.invokeOnCancellation { map.stopAnimation() }
      }
    }
    try {
      animation.await()
    } catch (e: CancellationException) {
      if (animation.isCancelled && dropped) throw MapUnmountedException()
      throw e
    }
  }

  fun getCamera(): Map<String, Any> = cameraMap(requireMap().cameraPosition)

  fun getBounds(): Map<String, Any> = boundsMap(requireMap())

  private fun cameraPosition(camera: CameraRecord, current: CameraPosition?): CameraPosition {
    val center = camera.center?.let { LatLng(it.latitude, it.longitude) } ?: current?.target ?: LatLng(0.0, 0.0)
    return CameraPosition.Builder()
      .target(center)
      .zoom(camera.zoom?.toFloat() ?: current?.zoom ?: 0f)
      .bearing(camera.bearing?.toFloat() ?: current?.bearing ?: 0f)
      .tilt(camera.tilt?.toFloat() ?: current?.tilt ?: 0f)
      .build()
  }

  private fun cameraEvent(map: GoogleMap) = mapOf(
    "camera" to cameraMap(map.cameraPosition),
    "bounds" to boundsMap(map),
    "gesture" to lastMoveWasGesture,
  )

  private fun cameraMap(position: CameraPosition) = mapOf(
    "center" to latLngMap(position.target),
    "zoom" to position.zoom.toDouble(),
    "bearing" to position.bearing.toDouble(),
    "tilt" to position.tilt.toDouble(),
  )

  private fun boundsMap(map: GoogleMap): Map<String, Any> {
    val bounds = map.projection.visibleRegion.latLngBounds
    return mapOf("northEast" to latLngMap(bounds.northeast), "southWest" to latLngMap(bounds.southwest))
  }

  private fun latLngMap(latLng: LatLng) = mapOf("latitude" to latLng.latitude, "longitude" to latLng.longitude)

  // endregion

  private fun requireMap(): GoogleMap = map ?: throw MapNotReadyException()

  private fun px(dp: Double): Int = (dp * density).toInt()
}

private suspend fun MapView.awaitMap(): GoogleMap =
  suspendCancellableCoroutine { continuation -> getMapAsync { continuation.resume(it) } }

private suspend fun View.awaitLaidOut() {
  if (width > 0 && height > 0) return
  suspendCancellableCoroutine { continuation ->
    val listener = object : View.OnLayoutChangeListener {
      override fun onLayoutChange(
        view: View, left: Int, top: Int, right: Int, bottom: Int,
        oldLeft: Int, oldTop: Int, oldRight: Int, oldBottom: Int,
      ) {
        if (view.width == 0 || view.height == 0) return
        view.removeOnLayoutChangeListener(this)
        continuation.resume(Unit)
      }
    }
    addOnLayoutChangeListener(listener)
    continuation.invokeOnCancellation { removeOnLayoutChangeListener(listener) }
  }
}

/** The live map views, so the module can pass on low-memory events. */
@MainThread
internal object MapRegistry {
  private val views: MutableSet<RNGoogleMapsView> = Collections.newSetFromMap(WeakHashMap())

  fun add(view: RNGoogleMapsView) = views.add(view)

  fun remove(view: RNGoogleMapsView) = views.remove(view)

  fun onLowMemory() = views.toList().forEach { it.onLowMemory() }
}

/** A camera animation still running when the view was dropped. */
class MapUnmountedException : CodedException("ERR_MAP_UNMOUNTED", "The map was unmounted", null)

/** JS waits for onMapReady before calling view functions, so this only fires if a consumer bypasses it. */
class MapNotReadyException : CodedException("ERR_MAP_NOT_READY", "The map is not ready", null)
