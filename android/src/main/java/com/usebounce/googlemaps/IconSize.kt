package com.usebounce.googlemaps

import kotlin.math.roundToInt

/** Pixel size for an icon: the requested dp size, else the image's own size at its scale factor. */
fun iconPixelSize(
  bitmapWidth: Int,
  bitmapHeight: Int,
  width: Double,
  height: Double,
  scale: Double,
  density: Float,
): Pair<Int, Int> {
  val dpWidth = if (width > 0) width else bitmapWidth / scale.coerceAtLeast(1.0)
  val dpHeight = if (height > 0) height else bitmapHeight / scale.coerceAtLeast(1.0)
  return (dpWidth * density).roundToInt().coerceAtLeast(1) to (dpHeight * density).roundToInt().coerceAtLeast(1)
}
