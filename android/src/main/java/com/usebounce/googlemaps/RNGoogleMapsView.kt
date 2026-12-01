package com.usebounce.googlemaps

import android.Manifest
import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Point
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import android.view.animation.PathInterpolator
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
import kotlin.math.max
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
    remove = { marker ->
      (marker.tag as? MarkerTag)?.let { tag -> tag.pop?.let { tag.pop = null; it.cancel() } }
      marker.remove()
    },
    leave = ::fadeOut,
    stay = { marker, data ->
      stopFade(marker, data)
      catchUpLook(marker, data)
    },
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
      padInitialCamera()
      dispatchMapReady()
    }
  }

  /**
   * Puts the initial camera's target in the middle of the view minus the padding prop, as iOS and
   * web do. The SDK leaves it in the middle of the whole view: setPadding doesn't move the camera,
   * and the padding is set before the view has a size.
   */
  private fun padInitialCamera() {
    val map = map ?: return
    val camera = initialCamera ?: return
    if (applied.padding.orEmpty().all { it == 0 }) return
    map.moveCamera(CameraUpdateFactory.newCameraPosition(padded(cameraPosition(camera, null), null, map)))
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
    // Only markers still in the layer: one fading out is gone as far as taps are concerned.
    val tappable = { id: String -> markers.data(id)?.tappable == true }
    if (touchX.isNaN()) return tapTarget(hit = null, sdkChoice, tappable)
    val projection = map.projection
    val bearing = map.cameraPosition.bearing
    val boxes = markers.entries().mapNotNull { (data, marker) ->
      if (!data.tappable || !marker.isVisible) return@mapNotNull null
      val (width, height) = (marker.tag as? MarkerTag)?.icon?.let { it.width to it.height } ?: defaultMarkerSize()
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
    // Appear animations hold their marker until they end; stop them with the map.
    for ((_, marker) in markers.entries()) {
      val tag = marker.tag as? MarkerTag ?: continue
      tag.pop?.let { tag.pop = null; it.cancel() }
    }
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
    val ready = readyLook(data)
    val options = MarkerOptions()
      .position(LatLng(data.latitude, data.longitude))
      .anchor(data.anchorX.toFloat(), data.anchorY.toFloat())
      .zIndex(data.zIndex.toFloat())
      .alpha(data.opacity.toFloat())
      .rotation(data.rotation.toFloat())
      .flat(data.flat)
      .title(data.accessibilityLabel)
      // Hidden until its icon is loaded, so the default red pin never flashes.
      .visible(false)
    ready?.let { options.icon(it.descriptor) }

    val marker = requireMap().addMarker(options)
      ?: error("GoogleMap.addMarker returned null")
    marker.tag = MarkerTag(data.id).apply { icon = ready }
    if (data.lookKey() == null || ready != null) show(marker, data) else loadLook(marker, data)
    return marker
  }

  private fun updateMarker(marker: Marker, previous: MarkerRecord, next: MarkerRecord) {
    // A change to what an appear animation drives (the pop's anchor and opacity, the fade's
    // opacity) lands at once, not when the animation, still running towards the old values, ends.
    // Any other change leaves it running, as on iOS and web.
    if (previous.opacity != next.opacity || previous.anchorX != next.anchorX || previous.anchorY != next.anchorY) {
      endPop(marker, next)
    }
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

    if (previous.lookKey() == next.lookKey()) return
    val tag = marker.tag as MarkerTag
    if (next.lookKey() == null) {
      marker.setIcon(null)
      tag.icon = null
      show(marker, next)
      return
    }
    val ready = readyLook(next)
    if (ready != null) {
      marker.setIcon(ready.descriptor)
      tag.icon = ready
      // It may still be hidden, waiting for an icon that never came: the load sees it's out of
      // date and leaves the marker alone.
      show(marker, next)
    } else {
      // Keep showing the previous icon until the new one is ready.
      loadLook(marker, next)
    }
  }

  /** The marker's iconView or icon, if it can be shown at once: cached, or a view whose images are. */
  private fun readyLook(data: MarkerRecord): IconLoader.Icon? {
    val key = data.lookKey() ?: return null
    if (data.iconView.isEmpty()) return data.icon?.let { IconLoader.cached(it, density) }
    return IconLoader.readyView(context, data.iconView, key, density)
  }

  private fun loadLook(marker: Marker, data: MarkerRecord) {
    val key = data.lookKey() ?: return
    val id = data.id
    // In the view's scope: dropping the view stops waiting at once, so a slow download can't keep
    // it in memory. The load itself goes on for any other map that wants the same icon.
    // Dispatched, not immediate: a fast load can finish without suspending, and its check below
    // must run after the layer has stored this marker, or it reads the marker as removed.
    viewScope.launch(Dispatchers.Main) {
      val loaded = if (data.iconView.isNotEmpty()) {
        IconLoader.loadView(context, data.iconView, key, density)
      } else {
        data.icon?.let { IconLoader.load(context, it, density) }
      }
      // The marker may have been removed, or given another look, while this one loaded.
      if (markers.handle(id) !== marker) return@launch
      val current = markers.data(id) ?: return@launch
      if (current.lookKey() != key) return@launch
      // A look that can't be loaded leaves the marker as it was: hidden if it is new (never the
      // default pin), on its previous look if it had one.
      if (loaded == null) return@launch
      marker.setIcon(loaded.descriptor)
      (marker.tag as MarkerTag).icon = loaded
      show(marker, current)
    }
  }

  /** Shows the marker, and plays its appear animation if this is its first time on the map. */
  private fun show(marker: Marker, data: MarkerRecord) {
    val tag = marker.tag as MarkerTag
    val appearing = !tag.shown
    tag.shown = true
    marker.isVisible = true
    if (!appearing) return
    when (data.appearAnimation) {
      // With animations off in the system settings, the animator jumps straight to its end.
      AppearAnimation.POP -> pop(marker, data)
      AppearAnimation.FADE -> if (animatorsEnabled()) fadeIn(marker, data)
      AppearAnimation.NONE -> {}
    }
  }

  /** The `fade` appear animation: the marker's alpha from 0, kept in [MarkerTag.pop] like the pop. */
  private fun fadeIn(marker: Marker, data: MarkerRecord) {
    val tag = marker.tag as MarkerTag
    val animator = ValueAnimator.ofFloat(0f, data.opacity.toFloat()).apply {
      duration = FADE_DURATION_MS
      interpolator = PathInterpolator(0f, 0f, 0.58f, 1f) // CSS ease-out, as on web
    }
    animator.addUpdateListener { marker.alpha = it.animatedValue as Float }
    animator.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (tag.pop !== animation) return
        markers.data(tag.id)?.let { endPop(marker, it) }
      }
    })
    tag.pop = animator
    marker.alpha = 0f
    animator.start()
  }

  /**
   * The `pop` appear animation, without the scale: a classic marker can't scale, and a new bitmap
   * every frame shows as flicker (the SDK draws nothing until each one is uploaded). So it fades
   * in while its anchor moves from its centre to its own anchor, which carries it from centred on
   * the coordinate to rest. Both are cheap marker properties; the icon is never swapped.
   */
  private fun pop(marker: Marker, data: MarkerRecord) {
    val tag = marker.tag as MarkerTag
    val animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = POP_DURATION_MS
      interpolator = PathInterpolator(0f, 0f, 0.58f, 1f) // CSS ease-out, as on iOS and web
    }
    animator.addUpdateListener {
      val t = it.animatedValue as Float
      marker.setAnchor((0.5 + (data.anchorX - 0.5) * t).toFloat(), (0.5 + (data.anchorY - 0.5) * t).toFloat())
      marker.alpha = (data.opacity * t).toFloat()
    }
    animator.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (tag.pop !== animation) return
        markers.data(tag.id)?.let { endPop(marker, it) }
      }
    })
    tag.pop = animator
    // Hidden until the first frame, which comes a vsync later.
    marker.alpha = 0f
    animator.start()
  }

  /**
   * The `fade` disappear animation, on the marker's own alpha like [pop]. A ValueAnimator, not an
   * ObjectAnimator: R8 renames `Marker.setAlpha` in release builds, so the reflective "alpha"
   * property is not found and the marker never fades. Follows the system animator duration scale;
   * with animations off the marker goes at once.
   */
  private fun fadeOut(marker: Marker, data: MarkerRecord, done: () -> Unit): Boolean {
    if (data.disappearAnimation != DisappearAnimation.FADE || !marker.isVisible || !animatorsEnabled()) return false
    val tag = marker.tag as MarkerTag
    // A marker removed while it is still appearing fades from where it is: putting it at rest
    // first would flash it to full opacity. [stopFade] puts it at rest if it comes back.
    tag.pop?.let { tag.pop = null; it.cancel() }
    val animator = ValueAnimator.ofFloat(marker.alpha, 0f).apply {
      duration = FADE_DURATION_MS
      interpolator = PathInterpolator(0.42f, 0f, 1f, 1f) // CSS ease-in, as on iOS and web
    }
    animator.addUpdateListener { marker.alpha = it.animatedValue as Float }
    animator.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (tag.fade !== animation) return
        tag.fade = null
        done()
      }
    })
    tag.fade = animator
    animator.start()
    return true
  }

  /**
   * Stops a fade-out (the marker was added back, or the map is going) with the marker at rest: its
   * opacity, and its anchor, which a pop the fade-out interrupted left part of the way.
   */
  private fun stopFade(marker: Marker, data: MarkerRecord) {
    val tag = marker.tag as? MarkerTag ?: return
    val animator = tag.fade ?: return
    tag.fade = null
    animator.cancel()
    marker.setAnchor(data.anchorX.toFloat(), data.anchorY.toFloat())
    marker.alpha = data.opacity.toFloat()
  }

  /**
   * For a marker added back mid-fade. While it was leaving it was out of [markers], so a look that
   * finished loading then was dropped by [loadLook]; it is in the cache now. A look still loading
   * needs nothing: its load finds the marker back in the layer.
   */
  private fun catchUpLook(marker: Marker, data: MarkerRecord) {
    val tag = marker.tag as? MarkerTag ?: return
    val ready = readyLook(data) ?: return
    if (ready === tag.icon) return
    marker.setIcon(ready.descriptor)
    tag.icon = ready
  }

  private fun animatorsEnabled(): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      ValueAnimator.areAnimatorsEnabled()
    } else {
      Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
    }

  /** Puts a popping marker back at rest: its anchor and opacity. */
  private fun endPop(marker: Marker, data: MarkerRecord) {
    val tag = marker.tag as MarkerTag
    val animator = tag.pop ?: return
    tag.pop = null
    animator.cancel()
    marker.setAnchor(data.anchorX.toFloat(), data.anchorY.toFloat())
    marker.alpha = data.opacity.toFloat()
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

  /**
   * Returns when the camera arrives, or when a gesture or another command interrupts it. With
   * [padding] (dp), the target goes in the middle of the view minus it, on top of the map's own
   * padding. The camera is read here, as the move starts, so nothing can change it in between.
   */
  suspend fun animateCamera(camera: CameraRecord, duration: Double, padding: InsetsRecord?) {
    val map = map ?: throw MapNotReadyException()
    val move = ++cameraMoves
    // The map's padding prop needs the zoom clamp too, even for a move that adds no padding.
    val clamp = padding != null || applied.padding.orEmpty().any { it != 0 }
    if (duration == 0.0) {
      val position = cameraPosition(camera, map.cameraPosition)
      return map.moveCamera(CameraUpdateFactory.newCameraPosition(if (clamp) padded(position, padding, map) else position))
    }
    // A child of the view's scope, so dropping the view ends the call: nothing says the SDK calls
    // onCancel when the map goes away mid-animation.
    val animation = viewScope.async {
      // Play services 24 can report an animation started in the same frame as the probe's moves as
      // finished before it moves, so the probe goes a frame ahead. The camera is read after it, and
      // a move made meanwhile interrupts this one, as it would have without the wait.
      val zoom = camera.zoom ?: map.cameraPosition.zoom.toDouble()
      val floor = if (clamp && belowFloorBound(zoom, map)) zoomFloor(map, map.minZoomLevel.toDouble()) else null
      if (floor != null) {
        nextFrame()
        if (move != cameraMoves) return@async
      }
      var position = cameraPosition(camera, map.cameraPosition)
      if (clamp) position = padded(position, padding, map, floor?.toDouble())
      val update = CameraUpdateFactory.newCameraPosition(position)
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

  /**
   * [position] at the zoom the map will show, with its target shifted by [padding] (if any) at that
   * zoom. The SDK clamps a zoom about the view's centre, not the padded one, so we clamp first
   * (docs/DESIGN.md, "Camera padding"). [floor] is the view's floor if already probed.
   */
  private fun padded(position: CameraPosition, padding: InsetsRecord?, map: GoogleMap, floor: Double? = null): CameraPosition {
    val min = map.minZoomLevel.toDouble()
    val max = map.maxZoomLevel.toDouble()
    var zoom = clampZoom(position.zoom.toDouble(), min..max, applied.minZoom, applied.maxZoom)
    if (belowFloorBound(zoom, map)) {
      zoom = clampZoom(zoom, (floor ?: zoomFloor(map, min).toDouble())..max, applied.minZoom, applied.maxZoom)
    }
    val target = padding?.let { padCenter(position.target, zoom, position.bearing.toDouble(), it) } ?: position.target
    return CameraPosition(target, zoom.toFloat(), position.tilt, position.bearing)
  }

  /** Counts [animateCamera] calls, so a move held for a frame knows whether a later one started. */
  private var cameraMoves = 0

  /** Whether [zoom], once clamped, may be below the view's floor. Moves further in skip the probe. */
  private fun belowFloorBound(zoom: Double, map: GoogleMap): Boolean {
    val min = map.minZoomLevel.toDouble()
    val clamped = clampZoom(zoom, min..map.maxZoomLevel.toDouble(), applied.minZoom, applied.maxZoom)
    return clamped < floorBound(min, width, height)
  }

  /** Resumes on the next frame. */
  private suspend fun nextFrame() = suspendCancellableCoroutine { continuation ->
    val callback = Choreographer.FrameCallback { continuation.resume(Unit) }
    Choreographer.getInstance().postFrameCallback(callback)
    continuation.invokeOnCancellation { Choreographer.getInstance().removeFrameCallback(callback) }
  }

  /**
   * The lowest zoom the view really shows, which `minZoomLevel` can understate: asks for zoom 0,
   * reads the zoom the SDK shows, and puts the camera back, in the same main-thread task. Why it
   * is measured per move, and what it does to camera events: docs/DESIGN.md, "Camera padding".
   */
  private fun zoomFloor(map: GoogleMap, minZoomLevel: Double): Float {
    // A lite map draws a bitmap per camera move, and can't animate anyway.
    if (liteMode) return minZoomLevel.toFloat()
    val saved = map.cameraPosition
    try {
      map.moveCamera(CameraUpdateFactory.newCameraPosition(CameraPosition(saved.target, 0f, 0f, saved.bearing)))
      return max(map.cameraPosition.zoom, minZoomLevel.toFloat())
    } finally {
      map.moveCamera(CameraUpdateFactory.newCameraPosition(saved))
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

/** Kept on each SDK marker: its id and what it shows. */
private class MarkerTag(val id: String) {
  /** The loaded icon or iconView, whose size hit testing uses; null for the default pin. */
  var icon: IconLoader.Icon? = null
  /** Whether it has been on the map, so the appear animation plays once. */
  var shown = false
  /** The running appear animation (pop or fade). */
  var pop: ValueAnimator? = null
  /** The running fade-out animation. */
  var fade: ValueAnimator? = null
}

/** The `pop` appear animation's length (MarkerAppearAnimation in types.ts). */
private const val POP_DURATION_MS = 150L

/** The `fade` appear and disappear animations' length (types.ts). */
private const val FADE_DURATION_MS = 150L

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
