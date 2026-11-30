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

enum AppearAnimation: String, Enumerable {
  case none
  case pop
  case fade
}

enum DisappearAnimation: String, Enumerable {
  case none
  case fade
}

enum ViewNodeType: String, Enumerable {
  case view
  case text
  case image
}

enum FlexDirection: String, Enumerable {
  case row
  case column
}

/// One node of a marker's iconView, as src/internal/wire.ts's WireViewNode: a flat pre-order list.
struct MarkerViewNodeRecord: Record {
  @Field var type: ViewNodeType = .view
  @Field var childCount: Int = 0
  @Field var width: Double = -1
  @Field var height: Double = -1
  @Field var flexDirection: FlexDirection = .column
  @Field var gap: Double = 0
  @Field var paddingTop: Double = 0
  @Field var paddingRight: Double = 0
  @Field var paddingBottom: Double = 0
  @Field var paddingLeft: Double = 0
  @Field var backgroundColor: Double = 0
  @Field var borderRadius: Double = 0
  @Field var borderWidth: Double = 0
  @Field var borderColor: Double = 0
  @Field var shadowColor: Double = 0
  @Field var shadowOpacity: Double = 0
  @Field var shadowRadius: Double = 0
  @Field var shadowOffsetX: Double = 0
  @Field var shadowOffsetY: Double = 0
  @Field var text: String = ""
  @Field var fontSize: Double = 14
  @Field var fontFamily: String?
  @Field var fontWeight: Double = 0
  @Field var letterSpacing: Double = 0
  @Field var lineHeight: Double = -1
  @Field var color: Double = 0
  @Field var image: IconRecord?

  /// Everything that changes the drawing, so equal trees share one rendered image.
  var key: String {
    "\(type.rawValue),\(childCount),\(width),\(height),\(flexDirection.rawValue),\(gap),\(paddingTop),\(paddingRight),"
      + "\(paddingBottom),\(paddingLeft),\(backgroundColor),\(borderRadius),\(borderWidth),\(borderColor),\(shadowColor),"
      + "\(shadowOpacity),\(shadowRadius),\(shadowOffsetX),\(shadowOffsetY),\(text.count):\(text),\(fontSize),"
      + "\(fontFamily ?? ""),\(fontWeight),\(letterSpacing),\(lineHeight),\(color),\(image?.key ?? "")"
  }
}

struct MarkerRecord: Record {
  @Field(.required) var id: String = ""
  @Field(.required) var latitude: Double = 0
  @Field(.required) var longitude: Double = 0
  @Field var icon: IconRecord?
  @Field var iconView: [MarkerViewNodeRecord] = []
  @Field var appearAnimation: AppearAnimation = .none
  @Field var disappearAnimation: DisappearAnimation = .none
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

  /// What the marker looks like, its iconView or its icon; nil for the SDK's default pin.
  var lookKey: String? {
    if !iconView.isEmpty { return "view|" + iconView.map(\.key).joined(separator: ";") }
    return icon?.key
  }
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
