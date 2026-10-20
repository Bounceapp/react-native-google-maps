package com.usebounce.googlemaps

/**
 * Drives a MapView through its lifecycle from three inputs: attached to a window, the state of the
 * host Activity, view dropped. An attached map follows the host, as MapView expects: a paused host
 * (a dialog on top) pauses the map, a stopped host stops it. A detached map is stopped.
 * onCreate runs once and onDestroy runs once. Re-attaching only restarts and resumes the existing
 * map. Calling onCreate again would build a second renderer and leak the first one (CVR-13531).
 */
class MapLifecycle(private val target: Target) {
  interface Target {
    fun onCreate()
    fun onStart()
    fun onResume()
    fun onPause()
    fun onStop()
    fun onDestroy()
  }

  enum class State { INITIAL, CREATED, STARTED, RESUMED, DESTROYED }

  var state = State.INITIAL
    private set

  private var created = false
  private var attached = false
  private var host = State.RESUMED

  fun create() {
    created = true
    sync()
  }

  fun setAttached(value: Boolean) {
    attached = value
    sync()
  }

  /** The host Activity's state: [State.CREATED] (stopped), [State.STARTED] (paused) or [State.RESUMED]. */
  fun setHost(state: State) {
    require(state in State.CREATED..State.RESUMED) { "not a host state: $state" }
    host = state
    sync()
  }

  fun destroy() {
    if (state == State.DESTROYED) return
    moveTo(if (state == State.INITIAL) State.INITIAL else State.CREATED)
    if (state != State.INITIAL) target.onDestroy()
    state = State.DESTROYED
  }

  private fun sync() {
    if (!created || state == State.DESTROYED) return
    moveTo(if (attached) host else State.CREATED)
  }

  private fun moveTo(desired: State) {
    while (state != desired) {
      state = when {
        state < desired -> when (state) {
          State.INITIAL -> State.CREATED.also { target.onCreate() }
          State.CREATED -> State.STARTED.also { target.onStart() }
          State.STARTED -> State.RESUMED.also { target.onResume() }
          else -> error("unreachable: $state -> $desired")
        }
        else -> when (state) {
          State.RESUMED -> State.STARTED.also { target.onPause() }
          State.STARTED -> State.CREATED.also { target.onStop() }
          else -> error("unreachable: $state -> $desired")
        }
      }
    }
  }
}
