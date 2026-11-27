// Pure geometry helpers, free of UIKit and the Maps SDK so they can be unit tested with SwiftPM.
import CoreGraphics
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

/// A latitude/longitude rectangle, for leaving out the markers a tap can't reach before they cost
/// SDK calls. `west` is greater than `east` when it lies across the antimeridian.
struct GeoBox {
  let south: Double
  let north: Double
  let west: Double
  let east: Double

  func contains(latitude: Double, longitude: Double) -> Bool {
    guard latitude >= south, latitude <= north else { return false }
    let wrapped = GeoBox.wrap(longitude)
    return west <= east ? wrapped >= west && wrapped <= east : wrapped >= west || wrapped <= east
  }

  /// The smallest box around `points`, which must span less than half a turn of longitude: past
  /// that, points alone don't say which way round the box goes. nil without points.
  static func around(_ points: [(latitude: Double, longitude: Double)]) -> GeoBox? {
    let longitudes = points.map { wrap($0.longitude) }
    guard let south = points.map(\.latitude).min(), let north = points.map(\.latitude).max(),
      let west = longitudes.min(), let east = longitudes.max()
    else { return nil }
    if east - west <= 180 { return GeoBox(south: south, north: north, west: west, east: east) }
    // The points are on both sides of the antimeridian: the box runs from the western-most of
    // the eastern ones (positive) round to the eastern-most of the western ones (negative).
    guard let eastSide = longitudes.filter({ $0 > 0 }).min(), let westSide = longitudes.filter({ $0 <= 0 }).max()
    else { return nil }
    return GeoBox(south: south, north: north, west: eastSide, east: westSide)
  }

  /// Into [-180, 180).
  private static func wrap(_ longitude: Double) -> Double {
    let turned = (longitude + 180).truncatingRemainder(dividingBy: 360)
    return (turned < 0 ? turned + 360 : turned) - 180
  }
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
