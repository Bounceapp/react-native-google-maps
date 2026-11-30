package com.usebounce.googlemaps

import com.google.android.gms.maps.model.LatLng
import org.junit.Assert.assertEquals
import org.junit.Test

// The same cases as padCenter and clampZoom in src/__tests__/fitBounds.test.ts.
class CameraPaddingTest {
  private val origin = LatLng(0.0, 0.0)
  private val native = 2.0..21.0

  private fun insets(top: Double = 0.0, right: Double = 0.0, bottom: Double = 0.0, left: Double = 0.0) =
    InsetsRecord().also {
      it.top = top
      it.right = right
      it.bottom = bottom
      it.left = left
    }

  private fun bottom128(center: LatLng, zoom: Double, bearing: Double) =
    padCenter(center, zoom, bearing, insets(bottom = 128.0))

  @Test fun `covering the bottom moves the target south`() {
    val target = bottom128(origin, zoom = 0.0, bearing = 0.0)
    assertEquals(-66.51, target.latitude, 0.01)
    assertEquals(0.0, target.longitude, 0.01)
  }

  @Test fun `the shift is smaller at a higher zoom`() {
    assertEquals(-40.98, bottom128(origin, zoom = 1.0, bearing = 0.0).latitude, 0.01)
    assertEquals(-21.94, bottom128(origin, zoom = 2.0, bearing = 0.0).latitude, 0.01)
  }

  @Test fun `the shift follows the screen, so a bearing of 90 moves the target west`() {
    val target = bottom128(origin, zoom = 0.0, bearing = 90.0)
    assertEquals(0.0, target.latitude, 0.01)
    assertEquals(-90.0, target.longitude, 0.01)
  }

  @Test fun `the same inset on every edge leaves the centre alone`() {
    val center = LatLng(38.72, -9.14)
    val target = padCenter(center, 12.0, 30.0, insets(40.0, 40.0, 40.0, 40.0))
    assertEquals(38.72, target.latitude, 1e-9)
    assertEquals(-9.14, target.longitude, 1e-9)
  }

  @Test fun `a shift past a pole stops at the Mercator limit`() {
    val target = padCenter(LatLng(80.0, 0.0), 0.0, 0.0, insets(top = 256.0))
    assertEquals(85.0511, target.latitude, 1e-4)
    assertEquals(0.0, target.longitude, 1e-4)
  }

  @Test fun `a shift across the antimeridian wraps the longitude`() {
    val target = padCenter(LatLng(0.0, 179.0), 0.0, 0.0, insets(right = 128.0))
    assertEquals(0.0, target.latitude, 1e-4)
    assertEquals(-91.0, target.longitude, 1e-4)
  }

  @Test fun `a zoom is kept within the props and the SDK's limits`() {
    assertEquals(18.0, clampZoom(19.0, native, 4.0, 18.0), 0.0)
    assertEquals(4.0, clampZoom(3.0, native, 4.0, 18.0), 0.0)
    assertEquals(10.0, clampZoom(10.0, native, 4.0, 18.0), 0.0)
    assertEquals(21.0, clampZoom(25.0, native), 0.0)
    // A Pixel emulator's floor is 3, above the usual 2.
    assertEquals(3.0, clampZoom(0.0, 3.0..21.0, 0.0, 25.0), 0.0)
  }

  @Test fun `moves well above the floor skip the probe, a bound that grows with the view`() {
    // A phone: 3 above minZoomLevel.
    assertEquals(5.0, floorBound(2.0, 1080, 2130), 0.0)
    // A view over 8192 px long: one above the zoom whose world spans it (64 tiles, zoom 6).
    assertEquals(7.0, floorBound(2.0, 16384, 4000), 0.0)
    // Not laid out yet.
    assertEquals(5.0, floorBound(2.0, 0, 0), 0.0)
  }

  @Test fun `props that cross don't throw, the upper bound wins`() {
    assertEquals(5.0, clampZoom(10.0, native, 8.0, 5.0), 0.0)
  }
}
