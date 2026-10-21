package com.usebounce.googlemaps

import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.cancel

/**
 * Feeds a map view's [MapLifecycle] from the world around it: attached to a window or not, the
 * lifecycle of what hosts it, the view being dropped. Free of `View`, so it is unit tested on the
 * JVM; the view passes in what it needs.
 */
internal class MapHostWiring(
  private val lifecycle: MapLifecycle,
  /** The view's scope, cancelled when the view is dropped. */
  private val scope: CoroutineScope,
  /** Whether the view is attached to a window right now. */
  private val isAttached: () -> Boolean,
  /** Runs a block as a plain main-thread message, after the current one. */
  private val post: (Runnable) -> Unit,
  /** Called on every resume of the host. */
  private val onHostResumed: () -> Unit,
) {
  /** Set by [drop]. The MapView itself is torn down a moment later (see there). */
  var dropped = false
    private set

  private var host: Lifecycle? = null
  private var replaying = false
  private val observer = LifecycleEventObserver { _, event ->
    if (replaying) return@LifecycleEventObserver
    lifecycle.setHost(hostState(event.targetState))
    // Not the end of the map: under react-native-screens the host is a Fragment's view lifecycle,
    // which ends on every push while React Native keeps the view. The map is destroyed only when
    // the view is dropped; on its next attach it follows the new owner.
    if (event == Lifecycle.Event.ON_DESTROY) stopObserving()
    // Location permission is usually granted in a dialog over the map, which pauses the host.
    if (event == Lifecycle.Event.ON_RESUME) onHostResumed()
  }

  /**
   * The view was attached; [owner] is the lifecycle of the window it is in (the Activity, or a
   * dialog such as an RN `<Modal>` when it has one), else the current Activity. With neither, the
   * host counts as resumed. The map then pauses with the host and stops only when the host stops,
   * as MapView expects.
   */
  fun attached(owner: LifecycleOwner?) {
    if (dropped) return
    observe(owner?.lifecycle)
    lifecycle.setAttached(true)
  }

  fun detached() {
    // React Native detaches and re-attaches views synchronously when it reparents them. Wait a
    // main-loop turn so those moves don't pause and resume the renderer.
    post(Runnable {
      if (!isAttached()) {
        lifecycle.setAttached(false)
        stopObserving()
      }
    })
  }

  /**
   * The view was dropped. Fabric drops views from inside a Choreographer frame callback, and
   * MapView.onPause/onStop/onDestroy called there can leave the SDK renderer's own frame callback
   * queued for good, holding the whole MapView (play-services-maps 20.1.0, see docs/DESIGN.md).
   * So the MapLifecycle, and then [teardown], run from a plain main-thread message instead.
   */
  fun drop(teardown: () -> Unit) {
    if (dropped) return
    dropped = true
    scope.cancel()
    stopObserving()
    post(Runnable {
      lifecycle.destroy()
      teardown()
    })
  }

  private fun observe(next: Lifecycle?) {
    if (next === host) return
    stopObserving()
    host = next
    if (next != null) {
      // addObserver replays every step up to the host's state (created, started, resumed). An
      // attached map would follow them down and back up, so skip them and jump to the state.
      replaying = true
      next.addObserver(observer)
      replaying = false
    }
    lifecycle.setHost(next?.currentState?.let(::hostState) ?: MapLifecycle.State.RESUMED)
  }

  private fun stopObserving() {
    host?.removeObserver(observer)
    host = null
  }

  private fun hostState(state: Lifecycle.State) = when (state) {
    Lifecycle.State.RESUMED -> MapLifecycle.State.RESUMED
    Lifecycle.State.STARTED -> MapLifecycle.State.STARTED
    else -> MapLifecycle.State.CREATED
  }
}
