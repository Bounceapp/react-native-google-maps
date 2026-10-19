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

/// Point size for an icon: the requested size, else the image's own size (already divided by its scale).
func iconPointSize(imageSize: CGSize, width: Double, height: Double) -> CGSize {
  CGSize(
    width: max(1, width > 0 ? width : imageSize.width),
    height: max(1, height > 0 ? height : imageSize.height))
}
