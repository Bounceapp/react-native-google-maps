// Pure geometry helpers, free of UIKit and the Maps SDK so they can be unit tested with SwiftPM.
import CoreGraphics

/// Screen rect of a marker whose `groundAnchor` sits on `anchorPoint`.
func markerFrame(anchorPoint: CGPoint, size: CGSize, groundAnchor: CGPoint) -> CGRect {
  CGRect(
    x: anchorPoint.x - groundAnchor.x * size.width,
    y: anchorPoint.y - groundAnchor.y * size.height,
    width: size.width,
    height: size.height)
}

/// Point size for an icon: the requested size, else the image's own size (already divided by its scale).
func iconPointSize(imageSize: CGSize, width: Double, height: Double) -> CGSize {
  CGSize(
    width: max(1, width > 0 ? width : imageSize.width),
    height: max(1, height > 0 ? height : imageSize.height))
}
