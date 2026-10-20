package com.usebounce.googlemaps

import com.google.android.gms.maps.model.Dash
import com.google.android.gms.maps.model.Gap
import com.google.android.gms.maps.model.LatLng
import com.google.android.gms.maps.model.PatternItem
import kotlin.math.roundToInt

/** dp → px for line widths and dashes, which the SDK takes as floats: 1.5 dp stays 1.5 dp. */
internal fun pxF(dp: Double, density: Float): Float = (dp * density).toFloat()

/** dp → px for what the SDK takes as whole pixels (padding, sizes), rounded to the nearest. */
internal fun px(dp: Double, density: Float): Int = (dp * density).roundToInt()

/** ARGB from JS, which sends it as a Double because numbers above 2^31 don't fit an Int. */
internal fun argb(value: Double): Int = value.toLong().toInt()

/** `[lat0, lng0, lat1, lng1, …]` → points. An odd trailing number has no pair and is dropped. */
internal fun points(flat: DoubleArray): List<LatLng> =
  List(flat.size / 2) { LatLng(flat[it * 2], flat[it * 2 + 1]) }

/** Alternating dash and gap lengths in dp; null (a solid line) when empty. */
internal fun pattern(dashes: DoubleArray, density: Float): List<PatternItem>? {
  if (dashes.isEmpty()) return null
  return dashes.mapIndexed { i, length ->
    if (i % 2 == 0) Dash(pxF(length, density)) else Gap(pxF(length, density))
  }
}

/** Whether two hole lists hold the same coordinates. */
internal fun sameHoles(a: List<DoubleArray>, b: List<DoubleArray>): Boolean =
  a.size == b.size && a.indices.all { a[it].contentEquals(b[it]) }
