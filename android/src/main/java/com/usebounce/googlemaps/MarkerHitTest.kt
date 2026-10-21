package com.usebounce.googlemaps

import kotlin.math.cos
import kotlin.math.sin

/** Where a marker is drawn, in the map view's pixel coordinates. */
internal data class HitBox(
  val id: String,
  /** Screen position of the marker's anchor point. */
  val x: Float,
  val y: Float,
  /** The anchor as a fraction of the icon, like `MarkerOptions.anchor`. */
  val anchorX: Float,
  val anchorY: Float,
  val width: Float,
  val height: Float,
  /** Degrees clockwise on screen, about the anchor. */
  val rotation: Float,
  val zIndex: Float,
) {
  fun contains(px: Float, py: Float): Boolean {
    // Turn the point back by the marker's rotation, then test the upright icon rectangle.
    val radians = Math.toRadians(rotation.toDouble())
    val dx = px - x
    val dy = py - y
    val ux = dx * cos(radians) + dy * sin(radians)
    val uy = -dx * sin(radians) + dy * cos(radians)
    val left = -anchorX * width
    val top = -anchorY * height
    return ux >= left && ux <= left + width && uy >= top && uy <= top + height
  }
}

/**
 * The marker a tap belongs to: the topmost [hit], else the SDK's choice if it is tappable. Null means
 * the map: the SDK has no untappable markers, so a tap it gives to one has to fall through here.
 */
internal fun tapTarget(hit: String?, sdkChoice: String?, isTappable: (String) -> Boolean): String? =
  hit ?: sdkChoice?.takeIf(isTappable)

/**
 * The Maps SDKs ignore zIndex when deciding which of several overlapping markers receives a tap,
 * so a focused pin drawn on top can lose the tap to a neighbour underneath. Returns the id of the
 * topmost box containing (x, y), or null if none does. On equal zIndex the SDK's own choice wins,
 * else the box that comes last in [boxes] (the most recently added marker).
 */
internal fun topmostHit(boxes: Sequence<HitBox>, x: Float, y: Float, sdkChoice: String?): String? {
  var best: HitBox? = null
  for (box in boxes) {
    if (!box.contains(x, y)) continue
    val current = best
    if (current == null || box.zIndex > current.zIndex || (box.zIndex == current.zIndex && current.id != sdkChoice)) {
      best = box
    }
  }
  return best?.id
}
