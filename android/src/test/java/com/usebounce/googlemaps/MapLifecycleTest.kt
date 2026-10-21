package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class MapLifecycleTest {
  private class Recorder : MapLifecycle.Target {
    val calls = mutableListOf<String>()
    override fun onCreate() { calls += "create" }
    override fun onStart() { calls += "start" }
    override fun onResume() { calls += "resume" }
    override fun onPause() { calls += "pause" }
    override fun onStop() { calls += "stop" }
    override fun onDestroy() { calls += "destroy" }
  }

  private val target = Recorder()
  private val lifecycle = MapLifecycle(target)

  @Test fun `does nothing before the map is created`() {
    lifecycle.setAttached(true)
    assertEquals(emptyList<String>(), target.calls)
  }

  @Test fun `creates, starts and resumes once attached`() {
    lifecycle.create()
    lifecycle.setAttached(true)
    assertEquals(listOf("create", "start", "resume"), target.calls)
    assertEquals(MapLifecycle.State.RESUMED, lifecycle.state)
  }

  @Test fun `creating while attached goes straight to resumed`() {
    lifecycle.setAttached(true)
    lifecycle.create()
    assertEquals(listOf("create", "start", "resume"), target.calls)
  }

  @Test fun `detach and re-attach never re-creates the map`() {
    lifecycle.create()
    repeat(20) {
      lifecycle.setAttached(true)
      lifecycle.setAttached(false)
    }
    assertEquals(1, target.calls.count { it == "create" })
    assertEquals(20, target.calls.count { it == "resume" })
    assertEquals(20, target.calls.count { it == "stop" })
    assertEquals(MapLifecycle.State.CREATED, lifecycle.state)
  }

  @Test fun `a stopped host stops an attached map and a resumed host resumes it`() {
    lifecycle.create()
    lifecycle.setAttached(true)
    target.calls.clear()
    lifecycle.setHost(MapLifecycle.State.CREATED)
    lifecycle.setHost(MapLifecycle.State.RESUMED)
    assertEquals(listOf("pause", "stop", "start", "resume"), target.calls)
  }

  @Test fun `a paused host pauses the map without stopping it`() {
    // A permission dialog, an in-app review sheet or multi-window: the map is still visible.
    lifecycle.create()
    lifecycle.setAttached(true)
    target.calls.clear()
    lifecycle.setHost(MapLifecycle.State.STARTED)
    assertEquals(MapLifecycle.State.STARTED, lifecycle.state)
    lifecycle.setHost(MapLifecycle.State.RESUMED)
    assertEquals(listOf("pause", "resume"), target.calls)
  }

  @Test fun `attaching while the host is stopped keeps the map created`() {
    lifecycle.create()
    lifecycle.setHost(MapLifecycle.State.CREATED)
    lifecycle.setAttached(true)
    assertEquals(listOf("create"), target.calls)
  }

  @Test fun `resuming the host of a detached map keeps it stopped`() {
    lifecycle.create()
    lifecycle.setHost(MapLifecycle.State.CREATED)
    lifecycle.setHost(MapLifecycle.State.RESUMED)
    assertEquals(listOf("create"), target.calls)
  }

  @Test fun `host stopped, view detached, host resumed`() {
    lifecycle.create()
    lifecycle.setAttached(true)
    target.calls.clear()
    lifecycle.setHost(MapLifecycle.State.CREATED)
    lifecycle.setAttached(false)
    lifecycle.setHost(MapLifecycle.State.RESUMED)
    assertEquals(listOf("pause", "stop"), target.calls)
  }

  @Test fun `destroy from a stopped host only destroys`() {
    lifecycle.create()
    lifecycle.setAttached(true)
    lifecycle.setHost(MapLifecycle.State.CREATED)
    target.calls.clear()
    lifecycle.destroy()
    assertEquals(listOf("destroy"), target.calls)
  }

  @Test(expected = IllegalArgumentException::class)
  fun `only Activity states are host states`() {
    lifecycle.setHost(MapLifecycle.State.DESTROYED)
  }

  @Test fun `random event sequences only make valid MapView calls`() {
    val random = Random(13531)
    val hostStates = listOf(MapLifecycle.State.CREATED, MapLifecycle.State.STARTED, MapLifecycle.State.RESUMED)
    repeat(500) {
      val target = Recorder()
      val lifecycle = MapLifecycle(target)
      repeat(40) {
        when (random.nextInt(10)) {
          0 -> lifecycle.create()
          1, 2, 3 -> lifecycle.setAttached(random.nextBoolean())
          4, 5, 6, 7, 8 -> lifecycle.setHost(hostStates.random(random))
          else -> if (random.nextInt(4) == 0) lifecycle.destroy()
        }
      }
      lifecycle.destroy()
      assertValidMapViewCalls(target.calls)
    }
  }

  /** Replays the calls against MapView's own lifecycle: each must be legal from where it is. */
  private fun assertValidMapViewCalls(calls: List<String>) {
    var state = "none"
    for (call in calls) {
      val from = when (call) {
        "create" -> "none"
        "start" -> "created"
        "resume" -> "started"
        "pause" -> "resumed"
        "stop" -> "started"
        "destroy" -> "created"
        else -> error(call)
      }
      assertEquals("$call from $state in $calls", from, state)
      state = when (call) {
        "create", "stop" -> "created"
        "start", "pause" -> "started"
        "resume" -> "resumed"
        else -> "destroyed"
      }
    }
    assertTrue("onCreate at most once: $calls", calls.count { it == "create" } <= 1)
    assertTrue("ends destroyed if created: $calls", "create" !in calls || state == "destroyed")
  }

  @Test fun `destroy unwinds a resumed map`() {
    lifecycle.create()
    lifecycle.setAttached(true)
    target.calls.clear()
    lifecycle.destroy()
    assertEquals(listOf("pause", "stop", "destroy"), target.calls)
    assertEquals(MapLifecycle.State.DESTROYED, lifecycle.state)
  }

  @Test fun `destroy is idempotent and ignores later events`() {
    lifecycle.create()
    lifecycle.destroy()
    lifecycle.destroy()
    lifecycle.setAttached(true)
    assertEquals(listOf("create", "destroy"), target.calls)
  }

  @Test fun `destroying a map that was never created calls nothing`() {
    lifecycle.destroy()
    assertEquals(emptyList<String>(), target.calls)
  }
}
