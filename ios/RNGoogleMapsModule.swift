import ExpoModulesCore
import GoogleMaps

public class RNGoogleMapsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RNGoogleMaps")

    // The API key is provided in RNGoogleMapsView.createMap, right before the first map needs it.
    View(RNGoogleMapsView.self) {
      Events("onMapReady", "onMapPress", "onMarkerPress", "onCameraMoveStart", "onCameraIdle")

      Prop("initialCamera") { (view: RNGoogleMapsView, value: CameraRecord?) in view.initialCamera = value }
      Prop("mapId") { (view: RNGoogleMapsView, value: String?) in view.mapId = value }
      Prop("mapStyle") { (view: RNGoogleMapsView, value: String?) in view.mapStyle = value }
      Prop("mapType") { (view: RNGoogleMapsView, value: MapType?) in view.mapType = value ?? .normal }
      Prop("padding") { (view: RNGoogleMapsView, value: InsetsRecord?) in view.padding = value }
      Prop("minZoom") { (view: RNGoogleMapsView, value: Double?) in view.minZoom = value }
      Prop("maxZoom") { (view: RNGoogleMapsView, value: Double?) in view.maxZoom = value }
      Prop("showsUserLocation") { (view: RNGoogleMapsView, value: Bool?) in view.showsUserLocation = value ?? false }
      Prop("scrollEnabled") { (view: RNGoogleMapsView, value: Bool?) in view.scrollEnabled = value ?? true }
      Prop("zoomEnabled") { (view: RNGoogleMapsView, value: Bool?) in view.zoomEnabled = value ?? true }
      Prop("rotateEnabled") { (view: RNGoogleMapsView, value: Bool?) in view.rotateEnabled = value ?? true }
      Prop("tiltEnabled") { (view: RNGoogleMapsView, value: Bool?) in view.tiltEnabled = value ?? true }
      Prop("buildingsEnabled") { (view: RNGoogleMapsView, value: Bool?) in view.buildingsEnabled = value ?? true }
      Prop("compassEnabled") { (view: RNGoogleMapsView, value: Bool?) in view.compassEnabled = value ?? true }

      OnViewDidUpdateProps { (view: RNGoogleMapsView) in view.onPropsUpdated() }

      // The view functions run on the main queue, which the compiler can't see through
      // runOnQueue, so each one states it with assumeIsolated (as Expo does for props).
      AsyncFunction("applyMarkers") { (view: RNGoogleMapsView, diff: MarkerDiffRecord) in
        MainActor.assumeIsolated { view.applyMarkers(diff) }
      }.runOnQueue(.main)
      AsyncFunction("applyPolylines") { (view: RNGoogleMapsView, diff: PolylineDiffRecord) in
        MainActor.assumeIsolated { view.applyPolylines(diff) }
      }.runOnQueue(.main)
      AsyncFunction("applyPolygons") { (view: RNGoogleMapsView, diff: PolygonDiffRecord) in
        MainActor.assumeIsolated { view.applyPolygons(diff) }
      }.runOnQueue(.main)
      AsyncFunction("applyCircles") { (view: RNGoogleMapsView, diff: CircleDiffRecord) in
        MainActor.assumeIsolated { view.applyCircles(diff) }
      }.runOnQueue(.main)
      AsyncFunction("animateCamera") {
        (view: RNGoogleMapsView, camera: CameraRecord, duration: Double, padding: InsetsRecord?, promise: Promise) in
        MainActor.assumeIsolated { view.animateCamera(camera, duration: duration, padding: padding, promise: promise) }
      }.runOnQueue(.main)
      AsyncFunction("getCamera") { (view: RNGoogleMapsView) in
        try MainActor.assumeIsolated { try view.getCamera() }.dictionary
      }.runOnQueue(.main)
      AsyncFunction("getBounds") { (view: RNGoogleMapsView) in
        try MainActor.assumeIsolated { try view.getBounds() }.dictionary
      }.runOnQueue(.main)
    }
  }
}
