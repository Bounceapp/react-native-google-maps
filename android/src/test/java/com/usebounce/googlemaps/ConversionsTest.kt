package com.usebounce.googlemaps

import com.google.android.gms.maps.model.Dash
import com.google.android.gms.maps.model.Gap
import com.google.android.gms.maps.model.LatLng
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ConversionsTest {
  @Test fun `line widths keep their fraction`() {
    // 1.5 dp on a 2.625 density screen used to become 3 px.
    assertEquals(3.9375f, pxF(1.5, 2.625f), 0.0001f)
  }

  @Test fun `whole pixels round to the nearest`() {
    assertEquals(4, px(1.5, 2.625f))
    assertEquals(3, px(1.0, 3.4f))
    assertEquals(0, px(0.0, 3f))
  }

  @Test fun `ARGB doubles above 2^31 wrap to the signed int Android uses`() {
    assertEquals(0xff000000.toInt(), argb(4278190080.0))
    assertEquals(0x402563eb, argb(0x402563eb.toDouble()))
    // processColor on Android already sends the signed value.
    assertEquals(-16777216, argb(-16777216.0))
  }

  @Test fun `flat coordinates become points, an odd trailing number is dropped`() {
    assertEquals(listOf(LatLng(1.0, 2.0), LatLng(3.0, 4.0)), points(doubleArrayOf(1.0, 2.0, 3.0, 4.0)))
    assertEquals(listOf(LatLng(1.0, 2.0)), points(doubleArrayOf(1.0, 2.0, 3.0)))
    assertEquals(emptyList<LatLng>(), points(DoubleArray(0)))
  }

  @Test fun `dash patterns alternate dash and gap, in px`() {
    assertNull(pattern(DoubleArray(0), 2f))
    val items = pattern(doubleArrayOf(8.0, 6.0, 1.5), 2f)!!
    assertEquals(listOf(Dash(16f), Gap(12f), Dash(3f)), items)
  }

  @Test fun `holes compare by content`() {
    val a = listOf(doubleArrayOf(1.0, 2.0), doubleArrayOf(3.0, 4.0))
    assertTrue(sameHoles(a, listOf(doubleArrayOf(1.0, 2.0), doubleArrayOf(3.0, 4.0))))
    assertFalse(sameHoles(a, listOf(doubleArrayOf(1.0, 2.0), doubleArrayOf(3.0, 5.0))))
    assertFalse(sameHoles(a, listOf(doubleArrayOf(1.0, 2.0))))
    assertTrue(sameHoles(emptyList(), emptyList()))
  }
}
