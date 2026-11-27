package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class FeatureLayerTest {
  private data class Item(val id: String, val value: Int)
  private class Handle(var item: Item, var removed: Boolean = false)

  private val created = mutableListOf<Handle>()
  private val updates = mutableListOf<Pair<Item, Item>>()
  private val layer = FeatureLayer<Item, Handle>(
    idOf = { it.id },
    create = { Handle(it).also(created::add) },
    update = { handle, previous, next -> handle.item = next; updates += previous to next },
    remove = { it.removed = true },
  )

  @Test fun `creates a handle for each new id`() {
    layer.apply(listOf(Item("a", 1), Item("b", 2)), emptyList())
    assertEquals(listOf("a", "b"), created.map { it.item.id })
    assertEquals(0, updates.size)
  }

  @Test fun `upserting an existing id updates its handle in place`() {
    layer.apply(listOf(Item("a", 1)), emptyList())
    val handle = layer.handle("a")
    layer.apply(listOf(Item("a", 2)), emptyList())
    assertSame(handle, layer.handle("a"))
    assertEquals(listOf(Item("a", 1) to Item("a", 2)), updates)
    assertEquals(1, created.size)
  }

  @Test fun `removes drop the handle and the data`() {
    layer.apply(listOf(Item("a", 1)), emptyList())
    val handle = layer.handle("a")!!
    layer.apply(emptyList(), listOf("a"))
    assertTrue(handle.removed)
    assertNull(layer.handle("a"))
    assertNull(layer.data("a"))
    assertEquals(0, layer.size)
  }

  @Test fun `removes run before upserts so an id can be replaced in one diff`() {
    layer.apply(listOf(Item("a", 1)), emptyList())
    val old = layer.handle("a")!!
    layer.apply(listOf(Item("a", 2)), listOf("a"))
    assertTrue(old.removed)
    assertEquals(Item("a", 2), layer.handle("a")!!.item)
  }

  @Test fun `removing an unknown id is a no-op`() {
    layer.apply(emptyList(), listOf("missing"))
    assertEquals(0, layer.size)
  }

  @Test fun `clear forgets everything`() {
    layer.apply(listOf(Item("a", 1)), emptyList())
    layer.clear()
    assertNull(layer.handle("a"))
    assertEquals(0, layer.size)
  }

  @Test fun `iterates in the order items were added`() {
    layer.apply(listOf(Item("c", 1), Item("a", 1), Item("b", 1)), emptyList())
    layer.apply(listOf(Item("a", 2), Item("d", 1)), listOf("c"))
    assertEquals(listOf("a", "b", "d"), layer.entries().map { it.first.id }.toList())
  }

  @Test fun `a create that throws leaves the layer consistent`() {
    val failing = FeatureLayer<Item, Handle>(
      idOf = { it.id },
      create = { if (it.id == "bad") error("addMarker returned null") else Handle(it) },
      update = { handle, _, next -> handle.item = next },
      remove = { it.removed = true },
    )
    try {
      failing.apply(listOf(Item("a", 1), Item("bad", 1), Item("c", 1)), emptyList())
      fail("create should have thrown")
    } catch (_: IllegalStateException) {
    }
    // Everything before the failure landed; the failed item left no trace, so a retry creates it.
    assertEquals(1, failing.size)
    assertEquals(listOf("a"), failing.entries().map { it.first.id }.toList())
    assertNull(failing.data("bad"))
    assertNull(failing.handle("bad"))
  }

  @Test fun `the same id twice in one diff creates once, then updates`() {
    layer.apply(listOf(Item("a", 1), Item("a", 2)), emptyList())
    assertEquals(1, created.size)
    assertEquals(listOf(Item("a", 1) to Item("a", 2)), updates)
    assertEquals(Item("a", 2), layer.data("a"))
  }

  @Test fun `keeps data and handles in step over many updates and removes`() {
    layer.apply(List(1000) { Item("$it", it) }, emptyList())
    layer.apply(List(500) { Item("$it", it + 1) }, List(500) { "${it + 500}" })
    assertEquals(500, layer.size)
    assertEquals(500, updates.size)
  }

  /** A layer whose removals animate: `done` is kept per handle until the test ends the animation. */
  private val pending = mutableMapOf<Handle, () -> Unit>()
  private val stayed = mutableListOf<Item>()
  private val animated = FeatureLayer<Item, Handle>(
    idOf = { it.id },
    create = { Handle(it).also(created::add) },
    update = { handle, previous, next -> handle.item = next; updates += previous to next },
    remove = { it.removed = true },
    leave = { handle, data, done -> if (data.value < 0) false else true.also { pending[handle] = done } },
    stay = { handle, data -> pending.remove(handle); stayed += data },
  )

  @Test fun `an animated removal keeps the object until done, but hides it from lookups`() {
    animated.apply(listOf(Item("a", 1)), emptyList())
    val handle = animated.handle("a")!!
    animated.apply(emptyList(), listOf("a"))
    assertFalse(handle.removed)
    assertNull(animated.handle("a"))
    assertNull(animated.data("a"))
    assertEquals(0, animated.entries().count())
    pending.getValue(handle)()
    assertTrue(handle.removed)
  }

  @Test fun `leave can decline and the object goes at once`() {
    animated.apply(listOf(Item("a", -1)), emptyList())
    val handle = animated.handle("a")!!
    animated.apply(emptyList(), listOf("a"))
    assertTrue(handle.removed)
  }

  @Test fun `re-adding mid-animation stops it and keeps the same object`() {
    animated.apply(listOf(Item("a", 1)), emptyList())
    val handle = animated.handle("a")!!
    animated.apply(emptyList(), listOf("a"))
    val done = pending.getValue(handle)
    animated.apply(listOf(Item("a", 2)), emptyList())
    assertSame(handle, animated.handle("a"))
    assertEquals(listOf(Item("a", 1)), stayed)
    assertEquals(listOf(Item("a", 1) to Item("a", 2)), updates)
    assertEquals(1, created.size)
    // The stopped animation's late `done` must not remove the marker that came back.
    done()
    assertFalse(handle.removed)
    assertSame(handle, animated.handle("a"))
  }

  @Test fun `re-adding mid-animation keeps its place in the order`() {
    animated.apply(listOf(Item("a", 1), Item("b", 1), Item("c", 1)), emptyList())
    animated.apply(emptyList(), listOf("a"))
    animated.apply(listOf(Item("a", 1), Item("d", 1)), emptyList())
    assertEquals(listOf("a", "b", "c", "d"), animated.entries().map { it.first.id }.toList())
  }

  @Test fun `a done from an earlier removal can't end a later one`() {
    animated.apply(listOf(Item("a", 1)), emptyList())
    val handle = animated.handle("a")!!
    animated.apply(emptyList(), listOf("a"))
    val first = pending.getValue(handle)
    animated.apply(listOf(Item("a", 1)), emptyList())
    animated.apply(emptyList(), listOf("a"))
    first()
    assertFalse(handle.removed)
    pending.getValue(handle)()
    assertTrue(handle.removed)
  }

  @Test fun `finishLeaving stops every animation and removes those objects now`() {
    animated.apply(listOf(Item("a", 1), Item("b", 1)), emptyList())
    val a = animated.handle("a")!!
    val b = animated.handle("b")!!
    animated.apply(emptyList(), listOf("a"))
    animated.finishLeaving()
    assertTrue(a.removed)
    assertFalse(b.removed)
    assertEquals(listOf(Item("a", 1)), stayed)
  }

  @Test fun `clear ends removal animations too`() {
    animated.apply(listOf(Item("a", 1)), emptyList())
    val handle = animated.handle("a")!!
    animated.apply(emptyList(), listOf("a"))
    animated.clear()
    assertTrue(handle.removed)
    assertEquals(0, animated.size)
  }
}
