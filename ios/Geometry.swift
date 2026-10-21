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
