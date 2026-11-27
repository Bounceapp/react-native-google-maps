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
 * The marker a tap belongs to: the nearest [hit], else the SDK's choice if it is tappable. Null means
 * the map: the SDK has no untappable markers, so a tap it gives to one has to fall through here.
 */
internal fun tapTarget(hit: String?, sdkChoice: String?, isTappable: (String) -> Boolean): String? =
  hit ?: sdkChoice?.takeIf(isTappable)

/**
 * The Maps SDKs pick between overlapping markers by their own rules (zIndex ignored), so a tap aimed
 * at one pin can land on a neighbour whose icon overlaps it. Returns the id of the box containing
 * (x, y) whose anchor is nearest to it, or null if none does. On equal distance the higher zIndex
 * wins, then the SDK's own choice, else the box that comes last in [boxes] (the most recently added).
 */
internal fun nearestHit(boxes: Sequence<HitBox>, x: Float, y: Float, sdkChoice: String?): String? {
  var best: HitBox? = null
  var bestDistance = Float.POSITIVE_INFINITY
  for (box in boxes) {
    if (!box.contains(x, y)) continue
    // Squared: only the order matters, so no square root.
    val distance = (box.x - x) * (box.x - x) + (box.y - y) * (box.y - y)
    val current = best
    val wins = current == null ||
      distance < bestDistance ||
      (distance == bestDistance && box.zIndex > current.zIndex) ||
      (distance == bestDistance && box.zIndex == current.zIndex && current.id != sdkChoice)
    if (wins) {
      best = box
      bestDistance = distance
    }
  }
  return best?.id
}

/**
 * A latitude/longitude rectangle, for leaving out the markers a tap can't reach before they cost
 * SDK calls. [west] is greater than [east] when it lies across the antimeridian.
 */
internal class GeoBox(val south: Double, val north: Double, val west: Double, val east: Double) {
  fun contains(latitude: Double, longitude: Double): Boolean {
    if (latitude < south || latitude > north) return false
    val wrapped = wrap(longitude)
    return if (west <= east) wrapped in west..east else wrapped >= west || wrapped <= east
  }

  companion object {
    /**
     * The smallest box around [points] (latitude to longitude), which must span less than half a
     * turn of longitude: past that, points alone don't say which way round the box goes.
     */
    fun around(points: List<Pair<Double, Double>>): GeoBox {
      val south = points.minOf { it.first }
      val north = points.maxOf { it.first }
      val longitudes = points.map { wrap(it.second) }
      val west = longitudes.min()
      val east = longitudes.max()
      if (east - west <= 180) return GeoBox(south, north, west, east)
      // The points are on both sides of the antimeridian: the box runs from the western-most of
      // the eastern ones (positive) round to the eastern-most of the western ones (negative).
      return GeoBox(south, north, west = longitudes.filter { it > 0 }.min(), east = longitudes.filter { it <= 0 }.max())
    }

    /** Into [-180, 180). */
    private fun wrap(longitude: Double): Double = ((longitude + 180) % 360 + 360) % 360 - 180
  }
}
