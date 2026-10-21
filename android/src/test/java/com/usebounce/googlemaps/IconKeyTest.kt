package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class IconKeyTest {
  @Test fun `same icon, same key`() {
    assertEquals(iconKey("pin_blue", 38.0, 38.0, 2.0), iconKey("pin_blue", 38.0, 38.0, 2.0))
  }

  @Test fun `size and scale are part of the key`() {
    assertNotEquals(iconKey("pin", 38.0, 38.0, 2.0), iconKey("pin", 40.0, 38.0, 2.0))
    assertNotEquals(iconKey("pin", 38.0, 38.0, 2.0), iconKey("pin", 38.0, 38.0, 3.0))
  }

  @Test fun `a data URI goes in as a digest, not in full`() {
    val image = "data:image/png;base64," + "A".repeat(10_000)
    val key = iconKey(image, 38.0, 38.0, 1.0)
    assertTrue(key.length < 100)
    assertEquals(key, iconKey(image, 38.0, 38.0, 1.0))
    assertNotEquals(key, iconKey(image + "B", 38.0, 38.0, 1.0))
  }

  @Test fun `the cache key tells densities apart`() {
    val key = iconKey("pin", 38.0, 38.0, 2.0)
    assertNotEquals(iconCacheKey(key, 2f), iconCacheKey(key, 3f))
  }
}
