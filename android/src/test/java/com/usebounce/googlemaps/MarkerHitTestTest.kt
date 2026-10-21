package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MarkerHitTestTest {
  /** A 40×40 icon anchored at its centre, sitting on (x, y). */
  private fun box(id: String, x: Float, y: Float, z: Float = 0f, rotation: Float = 0f) =
    HitBox(id, x, y, anchorX = 0.5f, anchorY = 0.5f, width = 40f, height = 40f, rotation = rotation, zIndex = z)

  @Test fun `picks the higher zIndex among overlapping markers`() {
    val boxes = sequenceOf(box("below", 20f, 20f), box("focused", 30f, 30f, z = 10f))
    assertEquals("focused", topmostHit(boxes, 25f, 25f, sdkChoice = "below"))
  }

  @Test fun `keeps the SDK choice on equal zIndex`() {
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f))
    assertEquals("b", topmostHit(boxes, 25f, 25f, sdkChoice = "b"))
    assertEquals("a", topmostHit(boxes, 25f, 25f, sdkChoice = "a"))
  }

  @Test fun `a tie without the SDK's choice goes to the most recently added marker`() {
    // E.g. the SDK picked an untappable marker, which has no box. Boxes come oldest first.
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f), box("c", 25f, 25f))
    assertEquals("c", topmostHit(boxes, 25f, 25f, sdkChoice = "untappable"))
    assertEquals("c", topmostHit(boxes, 25f, 25f, sdkChoice = null))
  }

  @Test fun `the SDK's choice keeps a tie whatever its place`() {
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f), box("c", 25f, 25f))
    for (choice in listOf("a", "b", "c")) assertEquals(choice, topmostHit(boxes, 25f, 25f, sdkChoice = choice))
  }

  @Test fun `ignores markers that don't contain the touch`() {
    val boxes = sequenceOf(box("far", 200f, 200f, z = 99f), box("hit", 20f, 20f))
    assertEquals("hit", topmostHit(boxes, 20f, 20f, sdkChoice = "far"))
  }

  @Test fun `negative zIndex loses to the default`() {
    val boxes = sequenceOf(box("low", 20f, 20f, z = -1f), box("default", 20f, 20f))
    assertEquals("default", topmostHit(boxes, 20f, 20f, sdkChoice = "low"))
  }

  @Test fun `null when nothing contains the touch`() {
    assertNull(topmostHit(sequenceOf(box("a", 100f, 100f)), 0f, 0f, sdkChoice = "a"))
    assertNull(topmostHit(emptySequence(), 0f, 0f, sdkChoice = null))
  }

  @Test fun `the anchor places the icon`() {
    // The default anchor: bottom centre, so the icon sits above the point.
    val pin = HitBox("pin", 100f, 100f, anchorX = 0.5f, anchorY = 1f, width = 26f, height = 40f, rotation = 0f, zIndex = 0f)
    assertTrue(pin.contains(100f, 70f))
    assertFalse(pin.contains(100f, 110f))
    assertTrue(pin.contains(87f, 60f)) // top-left corner: edges count as inside
  }

  @Test fun `a rotated marker is hit where it is drawn`() {
    // 20 wide, 60 tall, anchored at its centre. Turned 90° clockwise it is drawn 60 wide, 20 tall.
    val upright = HitBox("m", 100f, 100f, 0.5f, 0.5f, width = 20f, height = 60f, rotation = 0f, zIndex = 0f)
    val turned = upright.copy(rotation = 90f)
    assertTrue(upright.contains(100f, 125f))
    assertFalse(upright.contains(125f, 100f))
    assertTrue(turned.contains(125f, 100f))
    assertFalse(turned.contains(100f, 125f))
  }

  @Test fun `rotation turns about the anchor`() {
    // A bottom-anchored 20×60 marker turned 90° clockwise points right from its anchor point.
    val pin = HitBox("m", 100f, 100f, 0.5f, 1f, width = 20f, height = 60f, rotation = 90f, zIndex = 0f)
    assertTrue(pin.contains(130f, 100f))
    assertFalse(pin.contains(70f, 100f))
    assertFalse(pin.contains(100f, 70f))
  }

  @Test fun `the tap goes to the topmost hit, else a tappable SDK choice, else the map`() {
    val tappable = { id: String -> id != "untappable" }
    assertEquals("hit", tapTarget(hit = "hit", sdkChoice = "untappable", tappable))
    // No recorded touch, or nothing of ours under it.
    assertEquals("sdk", tapTarget(hit = null, sdkChoice = "sdk", tappable))
    assertNull(tapTarget(hit = null, sdkChoice = "untappable", tappable))
    assertNull(tapTarget(hit = null, sdkChoice = null, tappable))
  }
}
