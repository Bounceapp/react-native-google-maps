package com.usebounce.googlemaps

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RNGoogleMapsModule : Module() {
  // MapView only asks for onLowMemory. Trim levels don't map to it: TRIM_MEMORY_UI_HIDDEN, for one,
  // comes every time the user leaves the app, and flushing the map caches then makes tiles reload
  // on return. They only trim the icon cache.
  private val memoryCallbacks = object : ComponentCallbacks2 {
    override fun onTrimMemory(level: Int) = IconLoader.trim(level)

    override fun onConfigurationChanged(newConfig: Configuration) = Unit

    @Deprecated("Deprecated in Java")
    override fun onLowMemory() = MapRegistry.onLowMemory()
  }

  override fun definition() = ModuleDefinition {
    Name("RNGoogleMaps")

    OnCreate { appContext.reactContext?.applicationContext?.registerComponentCallbacks(memoryCallbacks) }
    OnDestroy { appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(memoryCallbacks) }

    View(RNGoogleMapsView::class) {
      Events("onMapReady", "onMapPress", "onMarkerPress", "onCameraMoveStart", "onCameraIdle")

      Prop("initialCamera") { view: RNGoogleMapsView, value: CameraRecord? -> view.initialCamera = value }
      Prop("mapId") { view: RNGoogleMapsView, value: String? -> view.mapId = value }
      Prop("liteMode") { view: RNGoogleMapsView, value: Boolean? -> view.liteMode = value ?: false }
      Prop("mapStyle") { view: RNGoogleMapsView, value: String? -> view.mapStyle = value }
      Prop("mapType") { view: RNGoogleMapsView, value: MapType? -> view.mapType = value ?: MapType.NORMAL }
      Prop("padding") { view: RNGoogleMapsView, value: InsetsRecord? -> view.padding = value }
      Prop("minZoom") { view: RNGoogleMapsView, value: Double? -> view.minZoom = value }
      Prop("maxZoom") { view: RNGoogleMapsView, value: Double? -> view.maxZoom = value }
      Prop("showsUserLocation") { view: RNGoogleMapsView, value: Boolean? -> view.showsUserLocation = value ?: false }
      Prop("scrollEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.scrollEnabled = value ?: true }
      Prop("zoomEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.zoomEnabled = value ?: true }
      Prop("rotateEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.rotateEnabled = value ?: true }
      Prop("tiltEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.tiltEnabled = value ?: true }
      Prop("zoomControlsEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.zoomControlsEnabled = value ?: false }
      Prop("buildingsEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.buildingsEnabled = value ?: true }
      Prop("compassEnabled") { view: RNGoogleMapsView, value: Boolean? -> view.compassEnabled = value ?: true }

      OnViewDidUpdateProps { view -> view.onPropsUpdated() }
      OnViewDestroys { view -> view.destroy() }

      // View functions run on the main thread.
      AsyncFunction("applyMarkers") { view: RNGoogleMapsView, diff: MarkerDiffRecord -> view.applyMarkers(diff) }
      AsyncFunction("applyPolylines") { view: RNGoogleMapsView, diff: PolylineDiffRecord -> view.applyPolylines(diff) }
      AsyncFunction("applyPolygons") { view: RNGoogleMapsView, diff: PolygonDiffRecord -> view.applyPolygons(diff) }
      AsyncFunction("applyCircles") { view: RNGoogleMapsView, diff: CircleDiffRecord -> view.applyCircles(diff) }
      AsyncFunction("animateCamera") Coroutine { view: RNGoogleMapsView, camera: CameraRecord, duration: Double, padding: InsetsRecord? ->
        view.animateCamera(camera, duration, padding)
      }
      AsyncFunction("getCamera") { view: RNGoogleMapsView -> view.getCamera() }
      AsyncFunction("getBounds") { view: RNGoogleMapsView -> view.getBounds() }
    }
  }
}
