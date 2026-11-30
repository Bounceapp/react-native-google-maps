package com.usebounce.googlemaps

import com.google.android.gms.maps.model.LatLng
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sinh

// Web Mercator in dp, 256 per tile at zoom 0, as the SDK draws it. Same maths as `padCenter` in
// src/components/lib/fitBounds.ts (web) and in ios/Geometry.swift.

private const val TILE_SIZE = 256.0
private const val MAX_LATITUDE = 85.05112878

/**
 * The camera target that puts [center] in the middle of the view minus [insets] (dp), for a
 * camera at [zoom] and [bearing]. Exact for an untilted map.
 */
internal fun padCenter(center: LatLng, zoom: Double, bearing: Double, insets: InsetsRecord): LatLng {
  val sx = (insets.left - insets.right) / 2
  val sy = (insets.top - insets.bottom) / 2
  val theta = Math.toRadians(bearing)
  val wx = sx * cos(theta) - sy * sin(theta)
  val wy = sx * sin(theta) + sy * cos(theta)
  val worldSize = TILE_SIZE * 2.0.pow(zoom)
  val x = (center.longitude + 180) / 360 - wx / worldSize
  val y = worldY(center.latitude) - wy / worldSize
  // Within the Mercator limits, as a shift can go past a pole, and wrapped to [-180, 180), as it
  // can cross the antimeridian (LatLng wraps too; done here so all three platforms match).
  val latitude = Math.toDegrees(atan(sinh(PI * (1 - 2 * y)))).coerceIn(-MAX_LATITUDE, MAX_LATITUDE)
  val longitude = ((x * 360) % 360 + 360) % 360 - 180
  return LatLng(latitude, longitude)
}

/**
 * [zoom] as the map will show it: within the SDK's [range] and the [minZoom]/[maxZoom] props. The
 * shift must be worked out at this zoom, or it is the wrong size. Doesn't throw when the props
 * cross the limits: the upper bound wins, as in JS.
 */
internal fun clampZoom(
  zoom: Double,
  range: ClosedFloatingPointRange<Double>,
  minZoom: Double? = null,
  maxZoom: Double? = null,
): Double {
  val lower = max(range.start, minZoom ?: range.start)
  val upper = min(range.endInclusive, maxZoom ?: range.endInclusive)
  return min(upper, max(lower, zoom))
}

/**
 * A zoom the view's real floor doesn't reach, so a move at or above it can skip the probe. The
 * floor has been seen 1 above `minZoomLevel` (3 for 2 on a Pixel emulator), and it grows with the
 * view's size. So the bound is 3 above `minZoomLevel`, raised for a view so large that one more
 * than the zoom whose world spans its longest side, in pixels, is higher.
 */
internal fun floorBound(minZoomLevel: Double, widthPx: Int, heightPx: Int): Double {
  val longest = max(widthPx, heightPx)
  val covering = if (longest > 0) log2(longest / TILE_SIZE) else 0.0
  return max(minZoomLevel + 3, covering + 1)
}

/** 0 at the northern Mercator limit, 1 at the southern one. */
private fun worldY(latitude: Double): Double {
  val s = sin(Math.toRadians(latitude.coerceIn(-MAX_LATITUDE, MAX_LATITUDE)))
  return 0.5 - ln((1 + s) / (1 - s)) / (4 * PI)
}
