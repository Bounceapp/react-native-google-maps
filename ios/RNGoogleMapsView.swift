import ExpoModulesCore
import GoogleMaps
import OSLog
import UIKit.UIGestureRecognizerSubclass

// The delegate conformance is isolated to the main actor: the SDK's headers don't say so, but it
// calls its delegate on the main thread, and every callback here touches the view.
final class RNGoogleMapsView: ExpoView, @MainActor GMSMapViewDelegate {
  // Props. Applied in onPropsUpdated, after each batch of prop changes.
  var initialCamera: CameraRecord?
  var mapId: String?
  var mapStyle: String?
  var mapType = MapType.normal
  var padding: InsetsRecord?
  var minZoom: Double?
  var maxZoom: Double?
  var showsUserLocation = false
  var scrollEnabled = true
  var zoomEnabled = true
  var rotateEnabled = true
  var tiltEnabled = true
  var buildingsEnabled = true
  var compassEnabled = true

  let onMapReady = EventDispatcher()
  let onMapPress = EventDispatcher()
  let onMarkerPress = EventDispatcher()
  let onCameraMoveStart = EventDispatcher()
  let onCameraIdle = EventDispatcher()

  private var mapView: GMSMapView?
  private let touches = TouchRecorder()
  private var readySent = false
  private var applied = AppliedProps()
  private var lastMoveWasGesture = false
  private var dashZoom: Float = -1
  /// Camera animations whose promise is still out, so unmounting can settle them.
  private var pendingAnimations: [PendingAnimation] = []

  private lazy var markers = FeatureLayer<MarkerRecord, GMSMarker>(
    idOf: { $0.id },
    create: { [unowned self] in createMarker($0) },
    update: { [unowned self] in updateMarker($0, previous: $1, next: $2) },
    remove: { $0.map = nil },
    leave: { [unowned self] in fadeOut($0, $1, done: $2) },
    stay: { [unowned self] in
      stopFade($0, $1)
      catchUpLook($0, $1)
    }
  )

  private lazy var polylines = FeatureLayer<PolylineRecord, GMSPolyline>(
    idOf: { $0.id },
    create: { [unowned self] in createPolyline($0) },
    update: { [unowned self] in configure($0, $2, previous: $1) },
    remove: { $0.map = nil }
  )

  // Shapes aren't tappable (the SDK default), so taps reach mapView(_:didTapAt:).
  private lazy var polygons = FeatureLayer<PolygonRecord, GMSPolygon>(
    idOf: { $0.id },
    create: { [unowned self] in
      let polygon = GMSPolygon()
      configure(polygon, $0)
      polygon.map = mapView
      return polygon
    },
    update: { [unowned self] in configure($0, $2, previous: $1) },
    remove: { $0.map = nil }
  )

  private lazy var circles = FeatureLayer<CircleRecord, GMSCircle>(
    idOf: { $0.id },
    create: { [unowned self] in
      let circle = GMSCircle()
      configure(circle, $0)
      circle.map = mapView
      return circle
    },
    update: { [unowned self] in configure($0, $2, previous: $1) },
    remove: { $0.map = nil }
  )

  override func layoutSubviews() {
    super.layoutSubviews()
    mapView?.frame = bounds
    // onMapReady promises that the camera and bounds are readable, which needs a laid-out map:
    // the projection is derived from the view's size. Wait a turn so JS event handlers are attached.
    if !readySent, mapView != nil, !bounds.isEmpty {
      readySent = true
      // The size in points, so JS can fit bounds before its own onLayout event arrives.
      let size = bounds.size
      DispatchQueue.main.async { [weak self] in
        self?.onMapReady(["width": size.width, "height": size.height])
      }
    }
  }

  // MARK: - Lifecycle

  /// Creates the map on the first props batch, when the construction-only options are known.
  func onPropsUpdated() {
    guard let mapView else { return createMap() }
    applyProps(mapView)
  }

  /// GMSMapView traps unless GMSServices was given a key first. Expo's `ios.config.googleMapsApiKey`
  /// puts that call in the AppDelegate, but only through its react-native-maps plugin, and a
  /// module's OnCreate isn't guaranteed to run before the first view, so provide it here, once,
  /// from the Info.plist key that config (or the app itself) writes.
  private static let servicesConfigured: Void = {
    if let key = Bundle.main.object(forInfoDictionaryKey: "GMSApiKey") as? String, !key.isEmpty {
      _ = GMSServices.provideAPIKey(key)
    }
  }()

  private func createMap() {
    _ = Self.servicesConfigured
    let options = GMSMapViewOptions()
    options.frame = bounds
    if let initialCamera { options.camera = camera(from: initialCamera, current: nil) }
    if let mapId { options.mapID = GMSMapID(identifier: mapId) }

    let view = GMSMapView(options: options)
    view.delegate = self
    view.settings.myLocationButton = false
    view.settings.indoorPicker = false
    view.settings.compassButton = false
    // Markers with an accessibilityLabel become VoiceOver (and E2E) elements.
    view.accessibilityElementsHidden = false
    view.addGestureRecognizer(touches)
    addSubview(view)
    mapView = view
    applyProps(view)
    setNeedsLayout()
  }

  deinit {
    // GMSMapView and its overlays hold each other strongly; clear() breaks that so the map can be
    // freed. Don't touch the feature layers here: a lazy layer that was never used would be
    // created now, and forming its `unowned self` capture during deallocation is a fatal error.
    // assumeIsolated traps off the main thread, so every strong reference to the view must be
    // main-actor owned: Expo's view registry is, and the icon loads only capture it weakly.
    MainActor.assumeIsolated {
      mapView?.clear()
      mapView?.delegate = nil
    }
  }

  /// Fabric calls this when the view is unmounted (Expo views are never recycled). A camera
  /// animation still running keeps the map alive until it ends, and its CATransaction completion
  /// would only then resolve the promise; stop it here and reject, as Android's OnViewDestroys does.
  override func invalidate() {
    super.invalidate()
    let pending = pendingAnimations
    pendingAnimations.removeAll()
    pending.forEach { $0.settle { $0.reject(MapUnmountedException()) } }
    mapView?.layer.removeAllAnimations()
    markers.finishLeaving()
  }

  // MARK: - Props

  /// What the map has been given. The defaults are a new GMSMapView's own, so the first apply
  /// only sets what differs from them.
  private struct AppliedProps: Equatable {
    var mapStyle: String?
    var mapType: GMSMapViewType = .normal
    var padding: UIEdgeInsets = .zero
    var minZoom: Double?
    var maxZoom: Double?
    var showsUserLocation = false
    var scrollEnabled = true
    var zoomEnabled = true
    var rotateEnabled = true
    var tiltEnabled = true
    var buildingsEnabled = true
    // The SDK hides the compass by default; the prop shows it, as on Android.
    var compassEnabled = false
  }

  /// Sets only what changed: every prop batch comes through here, and the SDK setters aren't free
  /// (`isMyLocationEnabled` owns a location subscription, `mapStyle` re-parses the JSON).
  private func applyProps(_ mapView: GMSMapView) {
    let next = AppliedProps(
      mapStyle: mapStyle,
      mapType: mapViewType(mapType),
      padding: padding.map { UIEdgeInsets(top: $0.top, left: $0.left, bottom: $0.bottom, right: $0.right) } ?? .zero,
      minZoom: minZoom,
      maxZoom: maxZoom,
      showsUserLocation: showsUserLocation,
      scrollEnabled: scrollEnabled,
      zoomEnabled: zoomEnabled,
      rotateEnabled: rotateEnabled,
      tiltEnabled: tiltEnabled,
      buildingsEnabled: buildingsEnabled,
      compassEnabled: compassEnabled
    )
    if next.mapStyle != applied.mapStyle { applyMapStyle(next.mapStyle, to: mapView) }
    if next.mapType != applied.mapType { mapView.mapType = next.mapType }
    if next.padding != applied.padding { mapView.padding = next.padding }
    if next.minZoom != applied.minZoom || next.maxZoom != applied.maxZoom {
      mapView.setMinZoom(Float(next.minZoom ?? Double(kGMSMinZoomLevel)), maxZoom: Float(next.maxZoom ?? Double(kGMSMaxZoomLevel)))
    }
    if next.showsUserLocation != applied.showsUserLocation { mapView.isMyLocationEnabled = next.showsUserLocation }
    if next.scrollEnabled != applied.scrollEnabled { mapView.settings.scrollGestures = next.scrollEnabled }
    if next.zoomEnabled != applied.zoomEnabled { mapView.settings.zoomGestures = next.zoomEnabled }
    if next.rotateEnabled != applied.rotateEnabled { mapView.settings.rotateGestures = next.rotateEnabled }
    if next.tiltEnabled != applied.tiltEnabled { mapView.settings.tiltGestures = next.tiltEnabled }
    if next.buildingsEnabled != applied.buildingsEnabled { mapView.isBuildingsEnabled = next.buildingsEnabled }
    if next.compassEnabled != applied.compassEnabled { mapView.settings.compassButton = next.compassEnabled }
    applied = next
  }

  /// A style the SDK rejects keeps the map on its previous one (what Android's `setMapStyle`
  /// does too) and is logged, since a silently default-looking map is hard to trace back.
  private func applyMapStyle(_ json: String?, to mapView: GMSMapView) {
    do {
      mapView.mapStyle = try json.map { try GMSMapStyle(jsonString: $0) }
    } catch {
      log.error("mapStyle rejected by the Maps SDK, keeping the previous style: \(error.localizedDescription, privacy: .public)")
    }
  }

  private func mapViewType(_ type: MapType) -> GMSMapViewType {
    switch type {
    case .normal: .normal
    case .satellite: .satellite
    case .hybrid: .hybrid
    case .terrain: .terrain
    }
  }

  // MARK: - Markers & shapes

  func applyMarkers(_ diff: MarkerDiffRecord) {
    markers.apply(upserts: diff.upserts, removes: diff.removes)
  }

  func applyPolylines(_ diff: PolylineDiffRecord) {
    polylines.apply(upserts: diff.upserts, removes: diff.removes)
  }

  func applyPolygons(_ diff: PolygonDiffRecord) {
    polygons.apply(upserts: diff.upserts, removes: diff.removes)
  }

  func applyCircles(_ diff: CircleDiffRecord) {
    circles.apply(upserts: diff.upserts, removes: diff.removes)
  }

  private func createMarker(_ data: MarkerRecord) -> GMSMarker {
    let marker = GMSMarker(position: CLLocationCoordinate2D(latitude: data.latitude, longitude: data.longitude))
    marker.userData = data.id
    configure(marker, data)
    if data.lookKey == nil {
      show(marker, data)
    } else if let image = readyLook(data) {
      marker.icon = image
      show(marker, data)
    } else {
      // Off the map until its icon is loaded, so the default red pin never flashes.
      loadLook(data, for: marker)
    }
    return marker
  }

  /// Sets only what changed: every GMSMarker setter invalidates, and the title ones touch VoiceOver.
  private func updateMarker(_ marker: GMSMarker, previous: MarkerRecord, next: MarkerRecord) {
    if previous.latitude != next.latitude || previous.longitude != next.longitude {
      marker.position = CLLocationCoordinate2D(latitude: next.latitude, longitude: next.longitude)
    }
    if previous.anchorX != next.anchorX || previous.anchorY != next.anchorY {
      marker.groundAnchor = CGPoint(x: next.anchorX, y: next.anchorY)
    }
    if previous.zIndex != next.zIndex { marker.zIndex = Int32(next.zIndex) }
    if previous.opacity != next.opacity {
      // Lands at once, not when a fade-in still running towards the old opacity ends.
      marker.layer.removeAnimation(forKey: fadeInAnimationKey)
      marker.opacity = Float(next.opacity)
    }
    if previous.rotation != next.rotation { marker.rotation = next.rotation }
    if previous.flat != next.flat { marker.isFlat = next.flat }
    if previous.tappable != next.tappable { marker.isTappable = next.tappable }
    if previous.accessibilityLabel != next.accessibilityLabel {
      marker.title = next.accessibilityLabel
      marker.accessibilityLabel = next.accessibilityLabel
    }
    guard previous.lookKey != next.lookKey else { return }
    if next.lookKey == nil {
      marker.icon = nil
      show(marker, next)
    } else if let image = readyLook(next) {
      marker.icon = image
      // It may still be off the map, waiting for an icon that never came: the load sees it's out
      // of date and leaves the marker alone.
      show(marker, next)
    } else {
      // Keep showing the previous icon until the new one is ready.
      loadLook(next, for: marker)
    }
  }

  private func configure(_ marker: GMSMarker, _ data: MarkerRecord) {
    marker.groundAnchor = CGPoint(x: data.anchorX, y: data.anchorY)
    marker.zIndex = Int32(data.zIndex)
    marker.opacity = Float(data.opacity)
    marker.rotation = data.rotation
    marker.isFlat = data.flat
    marker.isTappable = data.tappable
    marker.title = data.accessibilityLabel
    marker.accessibilityLabel = data.accessibilityLabel
  }

  /// Icons are rendered for the screen this view is on. Markers only arrive after onMapReady, so
  /// the view has been laid out in a window by then and its traits are known.
  private var displayScale: CGFloat {
    let scale = traitCollection.displayScale
    return scale > 0 ? scale : window?.windowScene?.screen.scale ?? 2
  }

  /// The marker's iconView or icon, if it can be shown at once: cached, or a view whose images are.
  private func readyLook(_ data: MarkerRecord) -> UIImage? {
    guard let key = data.lookKey else { return nil }
    if data.iconView.isEmpty { return data.icon.flatMap(IconLoader.shared.cached) }
    return IconLoader.shared.readyView(data.iconView, key: key, displayScale: displayScale)
  }

  private func loadLook(_ data: MarkerRecord, for marker: GMSMarker) {
    guard let key = data.lookKey else { return }
    let id = data.id
    let loaded = { [weak self, weak marker] (image: UIImage?) in
      guard let self, let marker else { return }
      // The marker may have been removed, or given another look, while this one loaded.
      guard markers.handle(id) === marker, let current = markers.data(id), current.lookKey == key else { return }
      // A look that can't be loaded leaves the marker as it was: off the map if it is new (never
      // the default pin), on its previous look if it had one.
      guard let image else { return }
      marker.icon = image
      show(marker, current)
    }
    if !data.iconView.isEmpty {
      IconLoader.shared.loadView(data.iconView, key: key, displayScale: displayScale, completion: loaded)
    } else if let icon = data.icon {
      IconLoader.shared.load(icon, displayScale: displayScale, completion: loaded)
    }
  }

  /// Puts the marker on the map. A marker landing there for the first time plays its appear
  /// animation, unless reduce motion is on (the SDK would play its pop even then).
  private func show(_ marker: GMSMarker, _ data: MarkerRecord) {
    guard marker.map == nil else { return }
    let animation = UIAccessibility.isReduceMotionEnabled ? AppearAnimation.none : data.appearAnimation
    marker.appearAnimation = animation == .pop ? .pop : .none
    // Transparent before it lands: the SDK draws a new marker before the fade-in below starts.
    if animation == .fade { marker.layer.opacity = 0 }
    marker.map = mapView
    if animation == .fade { fadeIn(marker, data) }
  }

  /// The `fade` appear animation: Core Animation on the marker layer's opacity, like the fade-out,
  /// which can then take over from wherever this one has got to. The SDK's own fade-in
  /// (`kGMSMarkerAnimationFadeIn`) can't be used for that: it is drawn over the layer's opacity,
  /// with no way to read or stop it, so a marker removed while it played finished appearing,
  /// dropped part of the way, then faded.
  ///
  /// The layer's own opacity stays 0 until the animation ends, and the animation stays on the
  /// layer until then, so no frame before or after it shows the marker at the wrong opacity.
  private func fadeIn(_ marker: GMSMarker, _ data: MarkerRecord) {
    let id = data.id
    CATransaction.begin()
    CATransaction.setCompletionBlock { [weak self, weak marker] in
      // Not if a fade-out took over, or the marker went: both remove this animation first.
      guard let self, let marker, marker.layer.animation(forKey: fadeInAnimationKey) != nil else { return }
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      marker.layer.opacity = Float(markers.data(id)?.opacity ?? data.opacity)
      marker.layer.removeAnimation(forKey: fadeInAnimationKey)
      CATransaction.commit()
    }
    let animation = CABasicAnimation(keyPath: kGMSMarkerLayerOpacity)
    animation.fromValue = 0
    animation.toValue = data.opacity
    animation.duration = fadeDuration
    animation.timingFunction = CAMediaTimingFunction(name: .easeOut)
    animation.fillMode = .forwards
    animation.isRemovedOnCompletion = false
    marker.layer.add(animation, forKey: fadeInAnimationKey)
    CATransaction.commit()
  }

  /// The `fade` disappear animation: Core Animation on the marker's GMSMarkerLayer opacity, which
  /// the SDK renders itself. Taps pass through the marker while it fades.
  private func fadeOut(_ marker: GMSMarker, _ data: MarkerRecord, done: @escaping () -> Void) -> Bool {
    guard data.disappearAnimation == .fade, marker.map != nil, !UIAccessibility.isReduceMotionEnabled
    else { return false }
    marker.isTappable = false
    CATransaction.begin()
    CATransaction.setCompletionBlock(done)
    let animation = CABasicAnimation(keyPath: kGMSMarkerLayerOpacity)
    // From the opacity on screen, which a fade-in may still be on its way up to.
    animation.fromValue = marker.layer.presentation()?.opacity ?? marker.layer.opacity
    animation.toValue = 0
    animation.duration = fadeDuration
    animation.timingFunction = CAMediaTimingFunction(name: .easeIn)
    marker.layer.removeAnimation(forKey: fadeInAnimationKey)
    marker.layer.add(animation, forKey: fadeAnimationKey)
    marker.layer.opacity = 0
    CATransaction.commit()
    return true
  }

  /// Stops a fade-out (the marker was added back, or the map is going) at the marker's opacity.
  private func stopFade(_ marker: GMSMarker, _ data: MarkerRecord) {
    marker.layer.removeAnimation(forKey: fadeAnimationKey)
    marker.opacity = Float(data.opacity)
    marker.isTappable = data.tappable
  }

  /// For a marker added back mid-fade. While it was leaving it was out of `markers`, so a look
  /// that finished loading then was dropped by `loadLook`; it is in the cache now. A look still
  /// loading needs nothing: its load finds the marker back in the layer.
  private func catchUpLook(_ marker: GMSMarker, _ data: MarkerRecord) {
    guard let image = readyLook(data), marker.icon !== image else { return }
    marker.icon = image
  }

  private func createPolyline(_ data: PolylineRecord) -> GMSPolyline {
    let polyline = GMSPolyline()
    configure(polyline, data)
    polyline.map = mapView
    return polyline
  }

  /// Sets what differs from `previous`, everything without one: a new path makes the SDK copy and
  /// re-tessellate the whole line.
  private func configure(_ polyline: GMSPolyline, _ data: PolylineRecord, previous: PolylineRecord? = nil) {
    if previous?.coordinates != data.coordinates { polyline.path = path(data.coordinates) }
    if previous?.color != data.color { polyline.strokeColor = uiColor(fromARGB: data.color) }
    if previous?.width != data.width { polyline.strokeWidth = data.width }
    if previous?.geodesic != data.geodesic { polyline.geodesic = data.geodesic }
    if previous?.zIndex != data.zIndex { polyline.zIndex = Int32(data.zIndex) }
    // The dash spans are built from the path and the colour.
    if previous?.coordinates != data.coordinates || previous?.color != data.color
      || previous?.dashPattern != data.dashPattern {
      applyDashes(polyline, data)
    }
  }

  private func configure(_ polygon: GMSPolygon, _ data: PolygonRecord, previous: PolygonRecord? = nil) {
    if previous?.coordinates != data.coordinates { polygon.path = path(data.coordinates) }
    if previous?.holes != data.holes { polygon.holes = data.holes.map(path) }
    if previous?.fillColor != data.fillColor { polygon.fillColor = uiColor(fromARGB: data.fillColor) }
    if previous?.strokeColor != data.strokeColor { polygon.strokeColor = uiColor(fromARGB: data.strokeColor) }
    if previous?.strokeWidth != data.strokeWidth { polygon.strokeWidth = data.strokeWidth }
    if previous?.geodesic != data.geodesic { polygon.geodesic = data.geodesic }
    if previous?.zIndex != data.zIndex { polygon.zIndex = Int32(data.zIndex) }
  }

  private func configure(_ circle: GMSCircle, _ data: CircleRecord, previous: CircleRecord? = nil) {
    if previous?.latitude != data.latitude || previous?.longitude != data.longitude {
      circle.position = CLLocationCoordinate2D(latitude: data.latitude, longitude: data.longitude)
    }
    if previous?.radius != data.radius { circle.radius = data.radius }
    if previous?.fillColor != data.fillColor { circle.fillColor = uiColor(fromARGB: data.fillColor) }
    if previous?.strokeColor != data.strokeColor { circle.strokeColor = uiColor(fromARGB: data.strokeColor) }
    if previous?.strokeWidth != data.strokeWidth { circle.strokeWidth = data.strokeWidth }
    if previous?.zIndex != data.zIndex { circle.zIndex = Int32(data.zIndex) }
  }

  private func path(_ flat: [Double]) -> GMSMutablePath {
    let path = GMSMutablePath()
    stride(from: 0, to: flat.count - 1, by: 2).forEach {
      path.add(CLLocationCoordinate2D(latitude: flat[$0], longitude: flat[$0 + 1]))
    }
    return path
  }

  /// The iOS SDK measures dashes along the line in metres, not on screen, so convert the
  /// point lengths at the current zoom and redo it when the zoom changes.
  private func applyDashes(_ polyline: GMSPolyline, _ data: PolylineRecord) {
    guard !data.dashPattern.isEmpty, let mapView, let path = polyline.path else {
      polyline.spans = nil
      return
    }
    let camera = mapView.camera
    let metresPerPoint = 156_543.033_92 * cos(camera.target.latitude * .pi / 180) / pow(2, Double(camera.zoom))
    let solid = GMSStrokeStyle.solidColor(uiColor(fromARGB: data.color))
    let clear = GMSStrokeStyle.solidColor(.clear)
    let styles = data.dashPattern.indices.map { $0 % 2 == 0 ? solid : clear }
    // Measured along the line as it is drawn: a geodesic polyline's segments are great circles.
    let kind: GMSLengthKind = data.geodesic ? .geodesic : .rhumb
    let lengths = dashLengths(data.dashPattern, metresPerPoint: metresPerPoint, pathLength: path.length(of: kind))
    polyline.spans = GMSStyleSpans(path, styles, lengths.map { NSNumber(value: $0) }, kind)
  }


  // MARK: - Camera

  /// Resolves once the camera has stopped, so `getCamera` then reads where it arrived: at the
  /// CATransaction completion if the camera is on the target, else on the first `idleAt` after it
  /// (the completion can fire too early, docs/DESIGN.md), or `idleFallbackNanoseconds` after it if
  /// no idle comes. A later command settles it at once. A
  /// gesture doesn't: the iOS SDK animates on through one (checked with a HID swipe), unlike
  /// Android. Unmounting rejects it (invalidate).
  ///
  /// With `padding` (points), the target goes in the middle of the view minus it, on top of the
  /// map's own padding, worked out from the camera as the move starts.
  func animateCamera(_ camera: CameraRecord, duration: Double, padding: InsetsRecord?, promise: Promise) {
    guard let mapView else { return promise.reject(MapNotReadyException()) }
    settlePendingAnimations()
    let unpadded = self.camera(from: camera, current: mapView.camera)
    let position = padding.map { padded(unpadded, by: $0, in: mapView) } ?? unpadded
    // A move to where the camera already is may never be followed by an idle.
    if duration == 0 || isSameCamera(position, mapView.camera) {
      mapView.camera = position
      return promise.resolve()
    }
    let pending = PendingAnimation(promise)
    pendingAnimations.append(pending)
    CATransaction.begin()
    if duration > 0 { CATransaction.setAnimationDuration(duration / 1000) }
    CATransaction.setCompletionBlock { [weak self] in
      guard !pending.settled else { return }
      // Already there: nothing to wait for. Otherwise (the completion can come a frame or two
      // early, or the SDK adjusted the target), the idle or the fallback settles it.
      if let self, let camera = self.mapView?.camera, self.isSameCamera(camera, position) {
        return self.settle(pending)
      }
      pending.timingEnded = true
      pending.fallback = Task { @MainActor [weak self] in
        try? await Task.sleep(nanoseconds: idleFallbackNanoseconds)
        self?.settle(pending)
      }
    }
    mapView.animate(to: position)
    CATransaction.commit()
  }

  private func settle(_ pending: PendingAnimation) {
    pending.settle { $0.resolve() }
    pendingAnimations.removeAll { $0 === pending }
  }

  /// Within what the SDK can show (about a millimetre at zoom 21), so a camera that went through
  /// a float round trip, or `getCamera` fed back in, still counts as the same.
  private func isSameCamera(_ a: GMSCameraPosition, _ b: GMSCameraPosition) -> Bool {
    abs(a.target.latitude - b.target.latitude) < 1e-8 && abs(a.target.longitude - b.target.longitude) < 1e-8
      && abs(a.zoom - b.zoom) < 1e-4 && abs(a.bearing - b.bearing) < 1e-4
      && abs(a.viewingAngle - b.viewingAngle) < 1e-4
  }

  func getCamera() throws -> CameraValues {
    guard let mapView else { throw MapNotReadyException() }
    return CameraValues(mapView.camera)
  }

  func getBounds() throws -> BoundsValues {
    guard let mapView else { throw MapNotReadyException() }
    return BoundsValues(mapView)
  }

  /// `position` with its target shifted by `padding`, worked out at the zoom the map will show.
  /// GMSMapView's `minZoom`/`maxZoom` already include the zoom props.
  private func padded(_ position: GMSCameraPosition, by padding: InsetsRecord, in mapView: GMSMapView) -> GMSCameraPosition {
    let zoom = Double(min(max(position.zoom, mapView.minZoom), mapView.maxZoom))
    let target = padCenter(
      position.target, zoom: zoom, bearing: position.bearing,
      insets: (padding.top, padding.right, padding.bottom, padding.left))
    return GMSCameraPosition(target: target, zoom: Float(zoom), bearing: position.bearing, viewingAngle: position.viewingAngle)
  }

  private func camera(from record: CameraRecord, current: GMSCameraPosition?) -> GMSCameraPosition {
    let target = record.center.map { CLLocationCoordinate2D(latitude: $0.latitude, longitude: $0.longitude) }
      ?? current?.target ?? CLLocationCoordinate2D(latitude: 0, longitude: 0)
    return GMSCameraPosition(
      target: target,
      zoom: record.zoom.map(Float.init) ?? current?.zoom ?? 0,
      bearing: record.bearing ?? current?.bearing ?? 0,
      viewingAngle: record.tilt ?? current?.viewingAngle ?? 0)
  }

  // MARK: - GMSMapViewDelegate

  func mapView(_ mapView: GMSMapView, didTap marker: GMSMarker) -> Bool {
    // The iOS SDK picks between overlapping markers by its own rules (zIndex ignored), so a tap
    // aimed at one pin can land on a neighbour whose icon overlaps it. Pick the nearest one ourselves.
    let winner = touches.location.flatMap { nearestMarker(at: $0, in: mapView, sdkChoice: marker) } ?? marker
    if let id = winner.userData as? String { onMarkerPress(["id": id]) }
    // Returning true skips the SDK's default: centring the camera and opening an info window.
    return true
  }

  /// Of the tappable markers whose icon contains `point`, the one whose anchor is nearest to it
  /// (see `nearestCandidate`).
  private func nearestMarker(at point: CGPoint, in mapView: GMSMapView, sdkChoice: GMSMarker) -> GMSMarker? {
    // The markers under the finger, oldest first (forEach's order).
    var hits: [GMSMarker] = []
    var candidates: [TapCandidate<Int>] = []
    markers.forEach { data, marker in
      guard marker.map != nil, data.tappable else { return }
      let size = marker.icon?.size ?? defaultMarkerSize
      let anchor = mapView.projection.point(for: marker.position)
      // Flat markers turn with the map, so their rotation is from north, not from the screen's up.
      let rotation = marker.rotation - (marker.isFlat ? mapView.camera.bearing : 0)
      let groundAnchor = CGPoint(x: data.anchorX, y: data.anchorY)
      guard markerContains(point, anchorPoint: anchor, size: size, groundAnchor: groundAnchor, rotation: rotation)
      else { return }
      candidates.append(TapCandidate(id: hits.count, distance: squaredDistance(point, anchor), zIndex: marker.zIndex))
      hits.append(marker)
    }
    let winner = nearestCandidate(candidates, sdkChoice: hits.firstIndex { $0 === sdkChoice })
    return winner.map { hits[$0] }
  }

  func mapView(_ mapView: GMSMapView, didTapAt coordinate: CLLocationCoordinate2D) {
    onMapPress(["coordinate": coordinateDictionary(coordinate)])
  }

  func mapView(_ mapView: GMSMapView, willMove gesture: Bool) {
    lastMoveWasGesture = gesture
    onCameraMoveStart(["gesture": gesture])
  }

  /// A replaced animation counts as finished, as on Android (`onCancel` resolves there).
  private func settlePendingAnimations() {
    let pending = pendingAnimations
    pendingAnimations.removeAll()
    pending.forEach { $0.settle { $0.resolve() } }
  }

  func mapView(_ mapView: GMSMapView, idleAt position: GMSCameraPosition) {
    // The camera has stopped: animations whose timing has ended have arrived. An idle before that
    // is the previous move's, arriving just after this one started.
    for pending in pendingAnimations where pending.timingEnded { settle(pending) }
    if abs(position.zoom - dashZoom) > 0.25 {
      dashZoom = position.zoom
      polylines.forEach { data, polyline in applyDashes(polyline, data) }
    }
    onCameraIdle(["camera": CameraValues(position).dictionary, "bounds": BoundsValues(mapView).dictionary, "gesture": lastMoveWasGesture])
  }
}

// MARK: - Values sent to JS

// Plain values, not dictionaries: `getCamera` and `getBounds` return them from the main actor
// through assumeIsolated, which only lets Sendable results out.

struct CameraValues: Sendable {
  let center: CLLocationCoordinate2D
  let zoom: Double
  let bearing: Double
  let tilt: Double

  @MainActor
  init(_ camera: GMSCameraPosition) {
    center = camera.target
    zoom = Double(camera.zoom)
    bearing = camera.bearing
    tilt = camera.viewingAngle
  }

  var dictionary: [String: Any] {
    ["center": coordinateDictionary(center), "zoom": zoom, "bearing": bearing, "tilt": tilt]
  }
}

struct BoundsValues: Sendable {
  let northEast: CLLocationCoordinate2D
  let southWest: CLLocationCoordinate2D

  @MainActor
  init(_ mapView: GMSMapView) {
    let bounds = GMSCoordinateBounds(region: mapView.projection.visibleRegion())
    northEast = bounds.northEast
    southWest = bounds.southWest
  }

  var dictionary: [String: Any] {
    ["northEast": coordinateDictionary(northEast), "southWest": coordinateDictionary(southWest)]
  }
}

func coordinateDictionary(_ c: CLLocationCoordinate2D) -> [String: Any] {
  ["latitude": c.latitude, "longitude": c.longitude]
}

private let log = Logger(subsystem: "com.usebounce.googlemaps", category: "RNGoogleMapsView")

/// Size of the SDK's default red pin, used for hit testing markers without an icon.
private let defaultMarkerSize = CGSize(width: 26, height: 40)

/// The `fade` appear and disappear animations' length (types.ts).
private let fadeDuration = 0.15
private let fadeAnimationKey = "rngooglemaps.fade"
private let fadeInAnimationKey = "rngooglemaps.fadeIn"

/// Remembers where the last touch began without taking part in gesture recognition.
final class TouchRecorder: UIGestureRecognizer, UIGestureRecognizerDelegate {
  private(set) var location: CGPoint?

  init() {
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesBegan = false
    delaysTouchesEnded = false
    delegate = self
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    location = touches.first.map { $0.location(in: view) }
    state = .failed
  }

  func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    true
  }
}

/// How long after the CATransaction completion a move resolves if no idle has come. The idle
/// usually comes about 35 ms after it, but can be over a second late after an interruption.
private let idleFallbackNanoseconds: UInt64 = 500_000_000

/// A promise that settles once: the CATransaction completion, the idle and the fallback can each
/// try, and the completion still runs after `invalidate` rejected it.
@MainActor
final class PendingAnimation {
  private let promise: Promise
  private(set) var settled = false
  /// Core Animation's timing has ended (the CATransaction completion).
  var timingEnded = false
  /// Resolves the move if no idle comes; cancelled once it has settled.
  var fallback: Task<Void, Never>?

  init(_ promise: Promise) { self.promise = promise }

  func settle(_ body: (Promise) -> Void) {
    guard !settled else { return }
    settled = true
    fallback?.cancel()
    body(promise)
  }
}

// Expo's Exception is `@unchecked Sendable` and subclasses must restate it. Safe: no state of
// their own, and `reason` is a constant. Expo derives the code from the class name.

/// JS waits for onMapReady before calling view functions, so this only fires if a consumer bypasses it.
final class MapNotReadyException: Exception, @unchecked Sendable {
  override var reason: String { "The map is not ready" }
}

/// A camera animation still running when the view was dropped.
final class MapUnmountedException: Exception, @unchecked Sendable {
  override var reason: String { "The map was unmounted" }
}
