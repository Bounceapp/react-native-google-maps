package com.usebounce.googlemaps

import kotlin.math.max
import kotlin.math.roundToInt

/** The longest side an icon gets when no size is requested, so a mis-sized image can't be huge. */
internal const val MAX_INTRINSIC_ICON_DP = 256.0

/**
 * Pixel size for an icon: the requested dp size, else the image's own size at its scale factor,
 * with its longest side kept to [MAX_INTRINSIC_ICON_DP].
 */
internal fun iconPixelSize(
  bitmapWidth: Int,
  bitmapHeight: Int,
  width: Double,
  height: Double,
  scale: Double,
  density: Float,
): Pair<Int, Int> {
  var dpWidth = if (width > 0) width else bitmapWidth / scale.coerceAtLeast(1.0)
  var dpHeight = if (height > 0) height else bitmapHeight / scale.coerceAtLeast(1.0)
  if (width <= 0 || height <= 0) {
    val longest = max(dpWidth, dpHeight)
    if (longest > MAX_INTRINSIC_ICON_DP) {
      dpWidth *= MAX_INTRINSIC_ICON_DP / longest
      dpHeight *= MAX_INTRINSIC_ICON_DP / longest
    }
  }
  return (dpWidth * density).roundToInt().coerceAtLeast(1) to (dpHeight * density).roundToInt().coerceAtLeast(1)
}

/**
 * BitmapFactory's inSampleSize for decoding a [sourceWidth]×[sourceHeight] image to at least
 * [targetWidth]×[targetHeight]: the largest power of 2 that doesn't go below the target.
 */
internal fun sampleSize(sourceWidth: Int, sourceHeight: Int, targetWidth: Int, targetHeight: Int): Int {
  var size = 1
  while (sourceWidth / (size * 2) >= targetWidth && sourceHeight / (size * 2) >= targetHeight) size *= 2
  return size
}
