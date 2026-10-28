package com.usebounce.googlemaps

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SharedLoadsTest {
  // Unconfined runs a coroutine inline like Main.immediate does on the main thread.
  private val loads = SharedLoads<String, String?>(CoroutineScope(Dispatchers.Unconfined))

  @Test fun `a load that finishes without suspending leaves nothing in flight`() = runBlocking {
    assertEquals("icon", loads.load("pin") { "icon" })
    assertEquals(0, loads.size)
  }

  @Test fun `a failed load is retried on the next call`() = runBlocking {
    var fetches = 0
    assertNull(loads.load("pin") { fetches++; null })
    assertEquals("icon", loads.load("pin") { fetches++; "icon" })
    assertEquals(2, fetches)
  }

  @Test fun `loads of the same key share one fetch`() = runBlocking {
    val gate = CompletableDeferred<String>()
    var fetches = 0
    val first = async(Dispatchers.Unconfined) { loads.load("pin") { fetches++; gate.await() } }
    val second = async(Dispatchers.Unconfined) { loads.load("pin") { fetches++; "other" } }
    assertEquals(1, loads.size)
    gate.complete("icon")
    assertEquals("icon", first.await())
    assertEquals("icon", second.await())
    assertEquals(1, fetches)
    assertEquals(0, loads.size)
  }
}
