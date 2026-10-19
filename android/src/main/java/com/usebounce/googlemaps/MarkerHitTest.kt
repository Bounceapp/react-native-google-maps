package com.usebounce.googlemaps

/** A marker's on-screen rectangle, in the map view's pixel coordinates. */
data class HitBox(
  val id: String,
  val left: Float,
  val top: Float,
  val width: Float,
  val height: Float,
  val zIndex: Float,
)

/**
 * The Maps SDKs ignore zIndex when deciding which of several overlapping markers receives a tap,
 * so a focused pin drawn on top can lose the tap to a neighbour underneath. Returns the id of the
 * topmost box containing (x, y); on equal zIndex the SDK's own choice wins.
 */
fun topmostHit(boxes: Sequence<HitBox>, x: Float, y: Float, sdkChoice: String): String {
  var best: HitBox? = null
  for (box in boxes) {
    if (x < box.left || x > box.left + box.width || y < box.top || y > box.top + box.height) continue
    val current = best
    if (current == null || box.zIndex > current.zIndex || (box.zIndex == current.zIndex && box.id == sdkChoice)) {
      best = box
    }
  }
  return best?.id ?: sdkChoice
}
