package com.usebounce.googlemaps

import android.content.ComponentCallbacks2
import android.content.res.Configuration
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RNGoogleMapsModule : Module() {
  private val memoryCallbacks = object : ComponentCallbacks2 {
    override fun onTrimMemory(level: Int) {
      @Suppress("DEPRECATION")
      if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) RNGoogleMapsView.liveViews.toList().forEach { it.onLowMemory() }
    }

    override fun onConfigurationChanged(newConfig: Configuration) = Unit

    @Deprecated("Deprecated in Java")
    override fun onLowMemory() = RNGoogleMapsView.liveViews.toList().forEach { it.onLowMemory() }
  }

  override fun definition() = ModuleDefinition {
    Name("RNGoogleMaps")

    OnCreate { appContext.reactContext?.applicationContext?.registerComponentCallbacks(memoryCallbacks) }
    OnDestroy { appContext.reactContext?.applicationContext?.unregisterComponentCallbacks(memoryCallbacks) }

    OnActivityEntersForeground {
      RNGoogleMapsView.isAppInForeground = true
      RNGoogleMapsView.liveViews.toList().forEach { it.setForeground(true) }
    }
    OnActivityEntersBackground {
      RNGoogleMapsView.isAppInForeground = false
      RNGoogleMapsView.liveViews.toList().forEach { it.setForeground(false) }
    }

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

      OnViewDidUpdateProps { view -> view.onPropsUpdated() }
      OnViewDestroys { view -> view.destroy() }

      // View functions run on the main thread.
      AsyncFunction("applyMarkers") { view: RNGoogleMapsView, diff: MarkerDiffRecord -> view.applyMarkers(diff) }
      AsyncFunction("applyPolylines") { view: RNGoogleMapsView, diff: PolylineDiffRecord -> view.applyPolylines(diff) }
      AsyncFunction("applyPolygons") { view: RNGoogleMapsView, diff: PolygonDiffRecord -> view.applyPolygons(diff) }
      AsyncFunction("applyCircles") { view: RNGoogleMapsView, diff: CircleDiffRecord -> view.applyCircles(diff) }
      AsyncFunction("animateCamera") { view: RNGoogleMapsView, camera: CameraRecord, duration: Double, promise: Promise ->
        view.animateCamera(camera, duration, promise)
      }
      AsyncFunction("getCamera") { view: RNGoogleMapsView -> view.getCamera() }
      AsyncFunction("getBounds") { view: RNGoogleMapsView -> view.getBounds() }
    }
  }
}
