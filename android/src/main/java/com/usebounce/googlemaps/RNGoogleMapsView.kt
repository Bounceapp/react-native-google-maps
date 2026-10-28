package com.usebounce.googlemaps

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Point
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import androidx.annotation.MainThread
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import com.google.android.gms.maps.CameraUpdateFactory
import com.google.android.gms.maps.GoogleMap
import com.google.android.gms.maps.GoogleMapOptions
import com.google.android.gms.maps.MapView
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.Circle
import com.google.android.gms.maps.model.CircleOptions
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.MapStyleOptions
import com.google.android.gms.maps.model.Marker
import com.google.android.gms.maps.model.MarkerOptions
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
  var mapType = MapType.NORMAL
  var padding: InsetsRecord? = null
  var minZoom: Double? = null
  var maxZoom: Double? = null
  var showsUserLocation = false
  var scrollEnabled = true
  var zoomEnabled = true
  var rotateEnabled = true
  var tiltEnabled = true
  var zoomControlsEnabled = false
  var buildingsEnabled = true
  var compassEnabled = true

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
    update = ::updatePolyline,
    remove = { it.remove() },
  )

  private val polygons = FeatureLayer<PolygonRecord, Polygon>(
    idOf = { it.id },
    create = { requireMap().addPolygon(polygonOptions(it)) },
    update = ::updatePolygon,
    remove = { it.remove() },
  )

  private val circles = FeatureLayer<CircleRecord, Circle>(
    idOf = { it.id },
    create = { requireMap().addCircle(circleOptions(it)) },
    update = ::updateCircle,
    remove = { it.remove() },
  )

  private val wiring = MapHostWiring(
    lifecycle = lifecycle,
    scope = viewScope,
    isAttached = ::isAttachedToWindow,
    post = Handler(Looper.getMainLooper())::post,
    onHostResumed = { map?.let(::applyProps) },
  )

  init {
    MapRegistry.add(this)
  }

  // region Lifecycle

  /** Creates the map on the first props batch, when the construction-only options are known. */
  fun onPropsUpdated() {
    if (wiring.dropped) return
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
      val id = markerAtTouch(map, sdkChoice = (marker.tag as? MarkerTag)?.id)
      if (id != null) onMarkerPress(mapOf("id" to id))
      else onMapPress(mapOf("coordinate" to latLngMap(touchCoordinate(map) ?: marker.position)))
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

  /**
   * The marker a tap belongs to, or null for the map. The SDK's pick between overlapping markers can
   * miss the one aimed at (it ignores zIndex) and it has no untappable markers, so pick ourselves:
   * the tappable marker under the finger whose anchor is nearest to it (see [nearestHit]).
   */
  private fun markerAtTouch(map: GoogleMap, sdkChoice: String?): String? {
    val tappable = { id: String -> markers.data(id)?.tappable != false }
    if (touchX.isNaN()) return tapTarget(hit = null, sdkChoice, tappable)
    val projection = map.projection
    val bearing = map.cameraPosition.bearing
    val boxes = markers.entries().mapNotNull { (data, marker) ->
      if (!data.tappable || !marker.isVisible) return@mapNotNull null
      val (width, height) = (marker.tag as? MarkerTag)?.iconSize ?: defaultMarkerSize()
      val point = projection.toScreenLocation(marker.position)
      HitBox(
        id = data.id,
        x = point.x.toFloat(),
        y = point.y.toFloat(),
        anchorX = data.anchorX.toFloat(),
        anchorY = data.anchorY.toFloat(),
        width = width.toFloat(),
        height = height.toFloat(),
        // Flat markers turn with the map, so their rotation is from north, not from the screen's up.
        rotation = data.rotation.toFloat() - if (data.flat) bearing else 0f,
        zIndex = data.zIndex.toFloat(),
      )
    }
    // Nothing of ours under the finger: the SDK hit-tests a slightly larger area than the icon.
    return tapTarget(nearestHit(boxes, touchX, touchY, sdkChoice), sdkChoice, tappable)
  }

  private fun touchCoordinate(map: GoogleMap): LatLng? =
    if (touchX.isNaN()) null else map.projection.fromScreenLocation(Point(touchX.toInt(), touchY.toInt()))

  /** The SDK's default red pin, roughly 27×43 dp. */
  private fun defaultMarkerSize() = px(27.0) to px(43.0)

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    wiring.attached(findViewTreeLifecycleOwner() ?: appContext.currentActivity as? LifecycleOwner)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    wiring.detached()
  }

  fun onLowMemory() {
    mapView?.onLowMemory()
  }

  fun destroy() {
    if (wiring.dropped) return
    MapRegistry.remove(this)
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
    // The MapView goes a moment later, outside Fabric's frame callback (see MapHostWiring.drop).
    wiring.drop {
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
    val buildingsEnabled: Boolean? = null,
  )

  private fun applyProps(map: GoogleMap) {
    val next = AppliedProps(
      mapStyle = mapStyle,
      mapType = when (mapType) {
        MapType.NORMAL -> GoogleMap.MAP_TYPE_NORMAL
        MapType.SATELLITE -> GoogleMap.MAP_TYPE_SATELLITE
        MapType.HYBRID -> GoogleMap.MAP_TYPE_HYBRID
        MapType.TERRAIN -> GoogleMap.MAP_TYPE_TERRAIN
      },
      padding = padding?.let { listOf(px(it.left), px(it.top), px(it.right), px(it.bottom)) } ?: listOf(0, 0, 0, 0),
      minZoom = minZoom,
      maxZoom = maxZoom,
      showsUserLocation = showsUserLocation && hasLocationPermission(),
      buildingsEnabled = buildingsEnabled,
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
    if (next.buildingsEnabled != applied.buildingsEnabled) map.isBuildingsEnabled = next.buildingsEnabled == true
    applied = next

    with(map.uiSettings) {
      isScrollGesturesEnabled = scrollEnabled
      isZoomGesturesEnabled = zoomEnabled
      isRotateGesturesEnabled = rotateEnabled
      isTiltGesturesEnabled = tiltEnabled
      isZoomControlsEnabled = zoomControlsEnabled
      isCompassEnabled = compassEnabled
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
    val icon = data.icon?.let { IconLoader.cached(it, density) }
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
    icon?.let { options.icon(it.descriptor) }

    val marker = requireMap().addMarker(options)
      ?: error("GoogleMap.addMarker returned null")
    marker.tag = MarkerTag(data.id).apply { iconSize = icon?.let { it.width to it.height } }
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
        (marker.tag as? MarkerTag)?.iconSize = null
        marker.isVisible = true
      } else {
        val cached = IconLoader.cached(nextIcon, density)
        if (cached != null) {
          marker.setIcon(cached.descriptor)
          (marker.tag as? MarkerTag)?.iconSize = cached.width to cached.height
          // It may still be hidden, waiting for an icon that never came: the load sees it's out of
          // date and leaves the marker alone.
          marker.isVisible = true
        } else {
          // Keep showing the previous icon until the new one is ready.
          loadIcon(marker, next.id, nextIcon)
        }
      }
    }
  }

  private fun loadIcon(marker: Marker, id: String, icon: IconRecord) {
    // In the view's scope: dropping the view stops waiting at once, so a slow download can't keep
    // it in memory. The load itself goes on for any other map that wants the same icon.
    viewScope.launch {
      val loaded = IconLoader.load(context, icon, density)
      // The marker may have been removed, or given another icon, while this one loaded.
      if (markers.handle(id) !== marker) return@launch
      if (markers.data(id)?.icon?.let(IconLoader::key) != IconLoader.key(icon)) return@launch
      // An icon that can't be loaded leaves the marker as it was: hidden if it is new (never the
      // default pin), on its previous icon if it had one.
      if (loaded == null) return@launch
      marker.setIcon(loaded.descriptor)
      (marker.tag as? MarkerTag)?.iconSize = loaded.width to loaded.height
      marker.isVisible = true
    }
  }

  private fun polylineOptions(data: PolylineRecord) = PolylineOptions()
    .addAll(points(data.coordinates))
    .color(argb(data.color))
    .width(pxF(data.width))
    .pattern(pattern(data.dashPattern, density))
    .geodesic(data.geodesic)
    .zIndex(data.zIndex.toFloat())

  // Sets only what changed: a new path makes the SDK copy and re-tessellate the whole line.
  private fun updatePolyline(polyline: Polyline, previous: PolylineRecord, next: PolylineRecord) {
    if (!previous.coordinates.contentEquals(next.coordinates)) polyline.points = points(next.coordinates)
    if (previous.color != next.color) polyline.color = argb(next.color)
    if (previous.width != next.width) polyline.width = pxF(next.width)
    if (!previous.dashPattern.contentEquals(next.dashPattern)) polyline.pattern = pattern(next.dashPattern, density)
    if (previous.geodesic != next.geodesic) polyline.isGeodesic = next.geodesic
    if (previous.zIndex != next.zIndex) polyline.zIndex = next.zIndex.toFloat()
  }

  // Shapes aren't clickable (the SDK default), so taps reach the map's click listener.
  private fun polygonOptions(data: PolygonRecord) = PolygonOptions()
    .addAll(points(data.coordinates))
    .apply { data.holes.forEach { addHole(points(it)) } }
    .fillColor(argb(data.fillColor))
    .strokeColor(argb(data.strokeColor))
    .strokeWidth(pxF(data.strokeWidth))
    .geodesic(data.geodesic)
    .zIndex(data.zIndex.toFloat())

  private fun updatePolygon(polygon: Polygon, previous: PolygonRecord, next: PolygonRecord) {
    if (!previous.coordinates.contentEquals(next.coordinates)) polygon.points = points(next.coordinates)
    if (!sameHoles(previous.holes, next.holes)) polygon.holes = next.holes.map(::points)
    if (previous.fillColor != next.fillColor) polygon.fillColor = argb(next.fillColor)
    if (previous.strokeColor != next.strokeColor) polygon.strokeColor = argb(next.strokeColor)
    if (previous.strokeWidth != next.strokeWidth) polygon.strokeWidth = pxF(next.strokeWidth)
    if (previous.geodesic != next.geodesic) polygon.isGeodesic = next.geodesic
    if (previous.zIndex != next.zIndex) polygon.zIndex = next.zIndex.toFloat()
  }

  private fun circleOptions(data: CircleRecord) = CircleOptions()
    .center(LatLng(data.latitude, data.longitude))
    .radius(data.radius)
    .fillColor(argb(data.fillColor))
    .strokeColor(argb(data.strokeColor))
    .strokeWidth(pxF(data.strokeWidth))
    .zIndex(data.zIndex.toFloat())

  private fun updateCircle(circle: Circle, previous: CircleRecord, next: CircleRecord) {
    if (previous.latitude != next.latitude || previous.longitude != next.longitude) {
      circle.center = LatLng(next.latitude, next.longitude)
    }
    if (previous.radius != next.radius) circle.radius = next.radius
    if (previous.fillColor != next.fillColor) circle.fillColor = argb(next.fillColor)
    if (previous.strokeColor != next.strokeColor) circle.strokeColor = argb(next.strokeColor)
    if (previous.strokeWidth != next.strokeWidth) circle.strokeWidth = pxF(next.strokeWidth)
    if (previous.zIndex != next.zIndex) circle.zIndex = next.zIndex.toFloat()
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
      if (animation.isCancelled && wiring.dropped) throw MapUnmountedException()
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

  private fun px(dp: Double): Int = px(dp, density)

  private fun pxF(dp: Double): Float = pxF(dp, density)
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

/** Kept on each SDK marker: its id, and the pixel size of the icon it shows (null: the default pin). */
private class MarkerTag(val id: String) {
  var iconSize: Pair<Int, Int>? = null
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
