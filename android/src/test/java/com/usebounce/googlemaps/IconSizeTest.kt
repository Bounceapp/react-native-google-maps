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

  @Test fun `a scale below 1 counts as 1`() {
    assertEquals(30 to 60, iconPixelSize(20, 40, 0.0, 0.0, 0.5, 1.5f))
  }

  @Test fun `rounds to the nearest pixel`() {
    // 10.5 dp × 1.5 = 15.75 px
    assertEquals(16 to 16, iconPixelSize(100, 100, 10.5, 10.5, 1.0, 1.5f))
  }

  @Test fun `an image without a requested size keeps its longest side to 256 dp`() {
    // A 2000×1000 px image at 1x would be 2000×1000 dp; capped to 256×128 dp, ×2 density.
    assertEquals(512 to 256, iconPixelSize(2000, 1000, width = 0.0, height = 0.0, scale = 1.0, density = 2f))
  }

  @Test fun `a requested size isn't capped`() {
    assertEquals(600 to 600, iconPixelSize(10, 10, width = 300.0, height = 300.0, scale = 1.0, density = 2f))
  }

  @Test fun `subsamples by the largest power of 2 that still covers the target`() {
    // A 2000×2000 image shown at 38 dp on a 3x screen (114 px): 2000/16 = 125 ≥ 114, 2000/32 = 62 < 114.
    assertEquals(16, sampleSize(2000, 2000, 114, 114))
    assertEquals(1, sampleSize(100, 100, 100, 100))
    assertEquals(1, sampleSize(150, 150, 100, 100))
    // The tighter side decides.
    assertEquals(2, sampleSize(1000, 400, 100, 200))
  }
}
