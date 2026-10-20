import ExpoModulesCore

// Defaults live in src/internal/wire.ts, which always sends every field. The initialisers here only
// let Expo build a record before filling it in. Fields without a sensible default are required, so
// a missing one fails the call instead of putting a marker at 0,0.

/// An unknown value fails the prop with a conversion error instead of showing a normal map.
enum MapType: String, Enumerable {
  case normal
  case satellite
  case hybrid
  case terrain
}

struct LatLngRecord: Record {
  @Field(.required) var latitude: Double = 0
  @Field(.required) var longitude: Double = 0
}

/// Every field is optional so the same record serves `initialCamera` and partial `animateCamera` calls.
struct CameraRecord: Record {
  @Field var center: LatLngRecord?
  @Field var zoom: Double?
  @Field var bearing: Double?
  @Field var tilt: Double?
}

struct InsetsRecord: Record {
  @Field var top: Double = 0
  @Field var right: Double = 0
  @Field var bottom: Double = 0
  @Field var left: Double = 0
}

struct IconRecord: Record {
  @Field var uri: String = ""
  @Field var width: Double = 0
  @Field var height: Double = 0
  @Field var scale: Double = 1

  var key: String { "\(uri)|\(width)|\(height)|\(scale)" }
}

struct MarkerRecord: Record {
  @Field(.required) var id: String = ""
  @Field(.required) var latitude: Double = 0
  @Field(.required) var longitude: Double = 0
  @Field var icon: IconRecord?
  @Field var anchorX: Double = 0.5
  @Field var anchorY: Double = 1
  @Field var zIndex: Double = 0
  @Field var opacity: Double = 1
  @Field var rotation: Double = 0
  @Field var flat: Bool = false
  @Field var tappable: Bool = true
  @Field var accessibilityLabel: String?
  // Web only: classic markers have no collision behaviour.
  @Field var collisionBehavior: String?
}

struct PolylineRecord: Record {
  @Field(.required) var id: String = ""
  /// Flat `[lat0, lng0, lat1, lng1, …]`.
  @Field(.required) var coordinates: [Double] = []
  /// ARGB, as produced by `processColor`.
  @Field var color: Double = 0
  @Field var width: Double = 4
  @Field var dashPattern: [Double] = []
  @Field var geodesic: Bool = false
  @Field var zIndex: Double = 0
}

struct PolygonRecord: Record {
  @Field(.required) var id: String = ""
  /// Flat `[lat0, lng0, lat1, lng1, …]`.
  @Field(.required) var coordinates: [Double] = []
  /// Each flat like `coordinates`.
  @Field var holes: [[Double]] = []
  /// ARGB, as produced by `processColor`.
  @Field var fillColor: Double = 0
  @Field var strokeColor: Double = 0
  @Field var strokeWidth: Double = 1
  @Field var geodesic: Bool = false
  @Field var zIndex: Double = 0
}

struct CircleRecord: Record {
  @Field(.required) var id: String = ""
  @Field(.required) var latitude: Double = 0
  @Field(.required) var longitude: Double = 0
  /// Metres.
  @Field(.required) var radius: Double = 0
  @Field var fillColor: Double = 0
  @Field var strokeColor: Double = 0
  @Field var strokeWidth: Double = 1
  @Field var zIndex: Double = 0
}

struct MarkerDiffRecord: Record {
  @Field var upserts: [MarkerRecord] = []
  @Field var removes: [String] = []
}

struct PolylineDiffRecord: Record {
  @Field var upserts: [PolylineRecord] = []
  @Field var removes: [String] = []
}

struct PolygonDiffRecord: Record {
  @Field var upserts: [PolygonRecord] = []
  @Field var removes: [String] = []
}

struct CircleDiffRecord: Record {
  @Field var upserts: [CircleRecord] = []
  @Field var removes: [String] = []
}
