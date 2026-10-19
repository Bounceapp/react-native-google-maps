package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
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
    assertEquals(true, handle.removed)
    assertNull(layer.handle("a"))
    assertNull(layer.data("a"))
    assertEquals(0, layer.size)
  }

  @Test fun `removes run before upserts so an id can be replaced in one diff`() {
    layer.apply(listOf(Item("a", 1)), emptyList())
    val old = layer.handle("a")!!
    layer.apply(listOf(Item("a", 2)), listOf("a"))
    assertEquals(true, old.removed)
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

  @Test fun `handles 1000 items`() {
    layer.apply(List(1000) { Item("$it", it) }, emptyList())
    layer.apply(List(500) { Item("$it", it + 1) }, List(500) { "${it + 500}" })
    assertEquals(500, layer.size)
    assertEquals(500, updates.size)
  }
}
