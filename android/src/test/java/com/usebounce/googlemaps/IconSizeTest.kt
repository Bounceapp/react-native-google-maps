package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Test

class IconSizeTest {
  @Test fun `uses the requested dp size`() {
    assertEquals(120 to 90, iconPixelSize(10, 10, width = 40.0, height = 30.0, scale = 1.0, density = 3f))
  }

  @Test fun `falls back to the image size at its scale factor`() {
    // A 96×96 @3x image is 32×32 dp, so 64×64 px on a 2x screen.
    assertEquals(64 to 64, iconPixelSize(96, 96, width = 0.0, height = 0.0, scale = 3.0, density = 2f))
  }

  @Test fun `never returns a zero size`() {
    assertEquals(1 to 1, iconPixelSize(0, 0, width = 0.0, height = 0.0, scale = 1.0, density = 1f))
  }
}
