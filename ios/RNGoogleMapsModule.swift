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

      OnViewDidUpdateProps { (view: RNGoogleMapsView) in view.onPropsUpdated() }

      AsyncFunction("applyMarkers") { (view: RNGoogleMapsView, diff: MarkerDiffRecord) in
        view.applyMarkers(diff)
      }.runOnQueue(.main)
      AsyncFunction("applyPolylines") { (view: RNGoogleMapsView, diff: PolylineDiffRecord) in
        view.applyPolylines(diff)
      }.runOnQueue(.main)
      AsyncFunction("applyPolygons") { (view: RNGoogleMapsView, diff: PolygonDiffRecord) in
        view.applyPolygons(diff)
      }.runOnQueue(.main)
      AsyncFunction("applyCircles") { (view: RNGoogleMapsView, diff: CircleDiffRecord) in
        view.applyCircles(diff)
      }.runOnQueue(.main)
      AsyncFunction("animateCamera") { (view: RNGoogleMapsView, camera: CameraRecord, duration: Double, promise: Promise) in
        view.animateCamera(camera, duration: duration, promise: promise)
      }.runOnQueue(.main)
      AsyncFunction("getCamera") { (view: RNGoogleMapsView) in
        try view.getCamera()
      }.runOnQueue(.main)
      AsyncFunction("getBounds") { (view: RNGoogleMapsView) in
        try view.getBounds()
      }.runOnQueue(.main)
    }
  }
}
