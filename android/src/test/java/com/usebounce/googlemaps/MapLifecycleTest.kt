package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Test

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

  @Test fun `backgrounding stops an attached map and foregrounding resumes it`() {
    lifecycle.create()
    lifecycle.setAttached(true)
    target.calls.clear()
    lifecycle.setForeground(false)
    lifecycle.setForeground(true)
    assertEquals(listOf("pause", "stop", "start", "resume"), target.calls)
  }

  @Test fun `foregrounding a detached map keeps it stopped`() {
    lifecycle.create()
    lifecycle.setForeground(false)
    lifecycle.setForeground(true)
    assertEquals(listOf("create"), target.calls)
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
