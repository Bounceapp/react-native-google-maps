package com.usebounce.googlemaps

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MapHostWiringTest {
  private class Recorder : MapLifecycle.Target {
    val calls = mutableListOf<String>()
    override fun onCreate() { calls += "create" }
    override fun onStart() { calls += "start" }
    override fun onResume() { calls += "resume" }
    override fun onPause() { calls += "pause" }
    override fun onStop() { calls += "stop" }
    override fun onDestroy() { calls += "destroy" }
  }

  /** A host whose lifecycle the test moves by hand; createUnsafe skips the main-thread check. */
  private class Host : LifecycleOwner {
    val registry = LifecycleRegistry.createUnsafe(this)
    override val lifecycle: Lifecycle get() = registry
    fun moveTo(state: Lifecycle.State) { registry.currentState = state }
  }

  private val target = Recorder()
  private val lifecycle = MapLifecycle(target).apply { create() }
  private val scope = CoroutineScope(Job())
  private var attached = false
  /** Posted blocks, run by hand: the next main-loop turn. */
  private val posted = mutableListOf<Runnable>()
  private var resumes = 0
  private val wiring = MapHostWiring(
    lifecycle = lifecycle,
    scope = scope,
    isAttached = { attached },
    post = { posted += it },
    onHostResumed = { resumes++ },
  )

  private fun nextTurn() {
    val due = posted.toList()
    posted.clear()
    due.forEach(Runnable::run)
  }

  private fun attach(owner: LifecycleOwner?) {
    attached = true
    wiring.attached(owner)
  }

  private fun detach() {
    attached = false
    wiring.detached()
  }

  private fun resumedHost() = Host().apply { moveTo(Lifecycle.State.RESUMED) }

  @Test fun `attaching to a resumed host starts and resumes once, without replaying its past`() {
    val host = resumedHost()
    attach(host)
    assertEquals(listOf("create", "start", "resume"), target.calls)
    assertEquals(1, host.registry.observerCount)
  }

  @Test fun `a detach and re-attach in the same turn (reparenting) changes nothing`() {
    val host = resumedHost()
    attach(host)
    target.calls.clear()
    detach()
    attach(host)
    nextTurn()
    assertEquals(emptyList<String>(), target.calls)
    assertEquals(1, host.registry.observerCount)
  }

  @Test fun `a real detach stops the map and stops observing the host`() {
    val host = resumedHost()
    attach(host)
    target.calls.clear()
    detach()
    assertEquals(emptyList<String>(), target.calls) // not before the next turn
    nextTurn()
    assertEquals(listOf("pause", "stop"), target.calls)
    assertEquals(0, host.registry.observerCount)
  }

  @Test fun `a paused host pauses the map without stopping it, and its resume re-applies props`() {
    val host = resumedHost()
    attach(host)
    target.calls.clear()
    host.moveTo(Lifecycle.State.STARTED)
    host.moveTo(Lifecycle.State.RESUMED)
    assertEquals(listOf("pause", "resume"), target.calls)
    assertEquals(1, resumes)
  }

  @Test fun `a stopped host stops the map`() {
    val host = resumedHost()
    attach(host)
    target.calls.clear()
    host.moveTo(Lifecycle.State.CREATED)
    assertEquals(listOf("pause", "stop"), target.calls)
  }

  @Test fun `the host's end stops the map but doesn't destroy it, and the next owner is followed`() {
    // react-native-screens: a Fragment's view lifecycle ends on every push; the view lives on.
    val first = resumedHost()
    attach(first)
    target.calls.clear()
    first.moveTo(Lifecycle.State.DESTROYED)
    assertEquals(listOf("pause", "stop"), target.calls)
    assertEquals(0, first.registry.observerCount)

    detach()
    nextTurn()
    attach(resumedHost())
    assertEquals(listOf("pause", "stop", "start", "resume"), target.calls)
  }

  @Test fun `without an owner the host counts as resumed`() {
    attach(null)
    assertEquals(listOf("create", "start", "resume"), target.calls)
  }

  @Test fun `drop cancels the scope and stops observing at once, and destroys only on the next turn`() {
    val host = resumedHost()
    attach(host)
    target.calls.clear()
    var tornDown = false
    wiring.drop { tornDown = true }

    assertTrue(wiring.dropped)
    assertFalse(scope.isActive)
    assertEquals(0, host.registry.observerCount)
    // Nothing of the MapView yet: the drop runs inside Fabric's frame callback.
    assertEquals(emptyList<String>(), target.calls)
    assertFalse(tornDown)

    nextTurn()
    assertEquals(listOf("pause", "stop", "destroy"), target.calls)
    assertTrue(tornDown)
  }

  @Test fun `after a drop nothing moves the map again`() {
    val host = resumedHost()
    attach(host)
    wiring.drop { }
    wiring.drop { }
    detach()
    attach(host)
    host.moveTo(Lifecycle.State.CREATED)
    nextTurn()
    assertEquals(1, target.calls.count { it == "destroy" })
    assertEquals("destroy", target.calls.last())
    assertEquals(0, host.registry.observerCount)
  }
}
