// Pure geometry helpers, free of UIKit and the Maps SDK so they can be unit tested with SwiftPM.
import CoreGraphics
import CoreLocation
import Foundation

/// Screen rect of a marker whose `groundAnchor` sits on `anchorPoint`.
func markerFrame(anchorPoint: CGPoint, size: CGSize, groundAnchor: CGPoint) -> CGRect {
  CGRect(
    x: anchorPoint.x - groundAnchor.x * size.width,
    y: anchorPoint.y - groundAnchor.y * size.height,
    width: size.width,
    height: size.height)
}

/// Whether `point` is on a marker whose `groundAnchor` sits on `anchorPoint`, turned `rotation`
/// degrees clockwise about it.
func markerContains(_ point: CGPoint, anchorPoint: CGPoint, size: CGSize, groundAnchor: CGPoint, rotation: Double) -> Bool {
  // Turn the point back by the marker's rotation, then test the upright icon rectangle.
  let radians = rotation * .pi / 180
  let dx = point.x - anchorPoint.x
  let dy = point.y - anchorPoint.y
  let upright = CGPoint(x: dx * cos(radians) + dy * sin(radians), y: -dx * sin(radians) + dy * cos(radians))
  return markerFrame(anchorPoint: .zero, size: size, groundAnchor: groundAnchor).contains(upright)
}

/// A marker under the finger, for picking which one a tap belongs to.
struct TapCandidate<ID: Equatable> {
  let id: ID
  /// Squared distance from the finger to the marker's anchor point: only the order matters.
  let distance: CGFloat
  let zIndex: Int32
}

/// Squared distance between two screen points, for `TapCandidate.distance`.
func squaredDistance(_ a: CGPoint, _ b: CGPoint) -> CGFloat {
  (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)
}

/// The marker a tap belongs to among `candidates`, given oldest first: the one whose anchor is
/// nearest the finger; on equal distance the highest zIndex, then the SDK's own choice, else the
/// most recently added. Same rule as Android's `nearestHit`.
func nearestCandidate<ID: Equatable>(_ candidates: [TapCandidate<ID>], sdkChoice: ID?) -> ID? {
  var best: TapCandidate<ID>?
  for candidate in candidates {
    guard let current = best else {
      best = candidate
      continue
    }
    if candidate.distance < current.distance
      || (candidate.distance == current.distance && candidate.zIndex > current.zIndex)
      || (candidate.distance == current.distance && candidate.zIndex == current.zIndex && current.id != sdkChoice)
    {
      best = candidate
    }
  }
  return best?.id
}

/// The longest side an icon gets when no size is requested, so a mis-sized image can't be huge.
let maxIntrinsicIconPoints = 256.0

/// Point size for an icon: the requested size, else the image's own size (already divided by its
/// scale) with its longest side kept to `maxIntrinsicIconPoints`. Same rule as Android's `iconPixelSize`.
func iconPointSize(imageSize: CGSize, width: Double, height: Double) -> CGSize {
  var pointWidth = width > 0 ? width : imageSize.width
  var pointHeight = height > 0 ? height : imageSize.height
  if width <= 0 || height <= 0 {
    let longest = max(pointWidth, pointHeight)
    if longest > maxIntrinsicIconPoints {
      pointWidth *= maxIntrinsicIconPoints / longest
      pointHeight *= maxIntrinsicIconPoints / longest
    }
  }
  return CGSize(width: max(1, pointWidth), height: max(1, pointHeight))
}

/// Ceiling on style spans (one per dash or gap) per polyline. Setting them costs about 1 µs each
/// on the main thread, and a long line zoomed in otherwise needs hundreds of thousands.
let maxDashSpans = 10_000.0

/// Dash and gap lengths in metres for `pattern` (points), stretched when the line would need more
/// than `maxDashSpans`.
func dashLengths(_ pattern: [Double], metresPerPoint: Double, pathLength: Double) -> [Double] {
  let cycle = pattern.reduce(0, +) * metresPerPoint
  let spans = cycle > 0 ? pathLength / cycle * Double(pattern.count) : 0
  let stretch = max(1, spans / maxDashSpans)
  return pattern.map { $0 * metresPerPoint * stretch }
}

// Web Mercator in points, 256 per tile at zoom 0, as the SDK draws it. Same maths as `padCenter`
// in src/components/lib/fitBounds.ts (web) and in Android's CameraPadding.kt.

private let tileSize = 256.0
private let maxLatitude = 85.05112878

/// The camera target that puts `center` in the middle of the view minus `insets` (points), for a
/// camera at `zoom` and `bearing`. Exact for an untilted map. `insets` is a tuple, not an
/// `InsetsRecord`, so this file stays free of Expo for SwiftPM.
func padCenter(
  _ center: CLLocationCoordinate2D, zoom: Double, bearing: Double,
  insets: (top: Double, right: Double, bottom: Double, left: Double)
) -> CLLocationCoordinate2D {
  let sx = (insets.left - insets.right) / 2
  let sy = (insets.top - insets.bottom) / 2
  let theta = bearing * .pi / 180
  let wx = sx * cos(theta) - sy * sin(theta)
  let wy = sx * sin(theta) + sy * cos(theta)
  let worldSize = tileSize * pow(2, zoom)
  let x = (center.longitude + 180) / 360 - wx / worldSize
  let s = sin(min(max(center.latitude, -maxLatitude), maxLatitude) * .pi / 180)
  let y = 0.5 - log((1 + s) / (1 - s)) / (4 * .pi) - wy / worldSize
  // Within the Mercator limits, as a shift can go past a pole, and wrapped to [-180, 180), as it
  // can cross the antimeridian (as Android's LatLng does).
  let latitude = min(max(atan(sinh(.pi * (1 - 2 * y))) * 180 / .pi, -maxLatitude), maxLatitude)
  let longitude = ((x * 360).truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360) - 180
  return CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
}
