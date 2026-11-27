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

  @Test fun `the nearest anchor wins over a higher zIndex`() {
    // The touch is on both icons, 5 px from "aimed" and 15 px from the raised neighbour.
    val boxes = sequenceOf(box("aimed", 20f, 20f), box("raised", 40f, 20f, z = 10f))
    assertEquals("aimed", nearestHit(boxes, 25f, 20f, sdkChoice = "raised"))
    assertEquals("raised", nearestHit(boxes, 35f, 20f, sdkChoice = "aimed"))
  }

  @Test fun `the nearest anchor wins whatever the order`() {
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f), box("c", 40f, 40f))
    assertEquals("a", nearestHit(boxes, 22f, 22f, sdkChoice = "c"))
    assertEquals("b", nearestHit(boxes, 31f, 29f, sdkChoice = "c"))
    assertEquals("c", nearestHit(boxes, 38f, 39f, sdkChoice = "a"))
  }

  @Test fun `a distance tie goes to the higher zIndex`() {
    val boxes = sequenceOf(box("below", 20f, 20f), box("focused", 30f, 30f, z = 10f))
    assertEquals("focused", nearestHit(boxes, 25f, 25f, sdkChoice = "below"))
  }

  @Test fun `negative zIndex loses a distance tie to the default`() {
    val boxes = sequenceOf(box("low", 20f, 20f, z = -1f), box("default", 20f, 20f))
    assertEquals("default", nearestHit(boxes, 20f, 20f, sdkChoice = "low"))
  }

  @Test fun `a full tie keeps the SDK choice`() {
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f))
    assertEquals("b", nearestHit(boxes, 25f, 25f, sdkChoice = "b"))
    assertEquals("a", nearestHit(boxes, 25f, 25f, sdkChoice = "a"))
  }

  @Test fun `a full tie without the SDK's choice goes to the most recently added marker`() {
    // E.g. the SDK picked an untappable marker, which has no box. Boxes come oldest first.
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f), box("c", 30f, 20f), box("d", 20f, 30f))
    assertEquals("d", nearestHit(boxes, 25f, 25f, sdkChoice = "untappable"))
    assertEquals("d", nearestHit(boxes, 25f, 25f, sdkChoice = null))
  }

  @Test fun `the SDK's choice keeps a full tie whatever its place`() {
    val boxes = sequenceOf(box("a", 20f, 20f), box("b", 30f, 30f), box("c", 30f, 20f))
    for (choice in listOf("a", "b", "c")) assertEquals(choice, nearestHit(boxes, 25f, 25f, sdkChoice = choice))
  }

  @Test fun `ignores markers that don't contain the touch`() {
    // "far" would be nearer by anchor if its icon were big enough, but the touch is off it.
    val boxes = sequenceOf(box("far", 200f, 200f, z = 99f), box("hit", 20f, 20f))
    assertEquals("hit", nearestHit(boxes, 20f, 20f, sdkChoice = "far"))
  }

  @Test fun `distance is measured to the anchor, not the icon's centre`() {
    // A bottom-anchored pin's icon sits above its anchor, so a touch at the icon's centre (100, 80) is
    // 20 px from the pin and 10 px from the dot.
    val pin = HitBox("pin", 100f, 100f, anchorX = 0.5f, anchorY = 1f, width = 40f, height = 40f, rotation = 0f, zIndex = 0f)
    val dot = box("dot", 100f, 70f)
    assertEquals("pin", nearestHit(sequenceOf(pin, dot), 100f, 88f, sdkChoice = "dot"))
    assertEquals("dot", nearestHit(sequenceOf(pin, dot), 100f, 80f, sdkChoice = "pin"))
  }

  @Test fun `null when nothing contains the touch`() {
    assertNull(nearestHit(sequenceOf(box("a", 100f, 100f)), 0f, 0f, sdkChoice = "a"))
    assertNull(nearestHit(emptySequence(), 0f, 0f, sdkChoice = null))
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

  @Test fun `the tap goes to the nearest hit, else a tappable SDK choice, else the map`() {
    val tappable = { id: String -> id != "untappable" }
    assertEquals("hit", tapTarget(hit = "hit", sdkChoice = "untappable", tappable))
    // No recorded touch, or nothing of ours under it.
    assertEquals("sdk", tapTarget(hit = null, sdkChoice = "sdk", tappable))
    assertNull(tapTarget(hit = null, sdkChoice = "untappable", tappable))
    assertNull(tapTarget(hit = null, sdkChoice = null, tappable))
  }

  @Test fun `a box around points holds what lies between them`() {
    val box = GeoBox.around(listOf(38.70 to -9.20, 38.72 to -9.18, 38.74 to -9.21, 38.71 to -9.23))
    assertTrue(box.contains(38.72, -9.20))
    assertTrue(box.contains(38.70, -9.23)) // edges count as inside
    assertFalse(box.contains(38.75, -9.20))
    assertFalse(box.contains(38.72, -9.17))
  }

  @Test fun `a box across the antimeridian holds both of its sides and nothing else`() {
    val box = GeoBox.around(listOf(10.0 to 179.9, 10.0 to -179.9, 11.0 to -179.8, 11.0 to 179.8))
    assertTrue(box.contains(10.5, 179.95))
    assertTrue(box.contains(10.5, -179.95))
    assertTrue(box.contains(10.5, 180.0))
    assertTrue(box.contains(10.5, -180.0))
    assertFalse(box.contains(10.5, 0.0))
    assertFalse(box.contains(10.5, 179.0))
    assertFalse(box.contains(10.5, -179.0))
  }

  @Test fun `a longitude given past half a turn is the same place`() {
    val box = GeoBox.around(listOf(10.0 to -171.0, 11.0 to -169.0))
    assertTrue(box.contains(10.5, 190.0))
    assertTrue(box.contains(10.5, -530.0))
    assertFalse(box.contains(10.5, 170.0))
  }
}
