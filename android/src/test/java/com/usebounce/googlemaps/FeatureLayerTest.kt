package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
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
}
