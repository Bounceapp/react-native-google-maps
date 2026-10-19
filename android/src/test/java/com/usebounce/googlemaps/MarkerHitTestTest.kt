package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Test

class MarkerHitTestTest {
  private fun box(id: String, left: Float, top: Float, size: Float = 40f, z: Float = 0f) =
    HitBox(id, left, top, size, size, z)

  @Test fun `picks the higher zIndex among overlapping markers`() {
    val boxes = sequenceOf(box("below", 0f, 0f), box("focused", 10f, 10f, z = 10f))
    assertEquals("focused", topmostHit(boxes, 20f, 20f, sdkChoice = "below"))
  }

  @Test fun `keeps the SDK choice on equal zIndex`() {
    val boxes = sequenceOf(box("a", 0f, 0f), box("b", 10f, 10f))
    assertEquals("b", topmostHit(boxes, 20f, 20f, sdkChoice = "b"))
    assertEquals("a", topmostHit(boxes, 20f, 20f, sdkChoice = "a"))
  }

  @Test fun `ignores markers that don't contain the touch`() {
    val boxes = sequenceOf(box("far", 200f, 200f, z = 99f), box("hit", 0f, 0f))
    assertEquals("hit", topmostHit(boxes, 20f, 20f, sdkChoice = "hit"))
  }

  @Test fun `falls back to the SDK choice when nothing contains the touch`() {
    // E.g. the SDK hit-tests a slightly larger area than our icon rectangle.
    assertEquals("sdk", topmostHit(sequenceOf(box("a", 100f, 100f)), 0f, 0f, sdkChoice = "sdk"))
  }

  @Test fun `edges count as inside`() {
    assertEquals("a", topmostHit(sequenceOf(box("a", 0f, 0f, z = 1f)), 40f, 40f, sdkChoice = "x"))
  }
}
