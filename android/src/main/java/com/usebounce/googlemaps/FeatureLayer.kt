package com.usebounce.googlemaps

/**
 * id → SDK object, fed by the diffs JS sends. JS only sends once the map is ready, so every
 * upsert can be materialised at once. Kept free of SDK types so it can be unit tested on the JVM.
 * Iterates in the order features were first added, so whatever depends on order (tap ties) is
 * stable.
 *
 * A removed feature can leave with an animation: [leave] starts it and returns true, and calls
 * `done` when it ends. Until then the feature is out of [entries], [handle] and [data] (so taps and
 * late icon loads skip it), and re-adding its id stops the animation ([stay]) and keeps the object.
 */
internal class FeatureLayer<Data, Handle>(
  private val idOf: (Data) -> String,
  private val create: (Data) -> Handle,
  private val update: (handle: Handle, previous: Data, next: Data) -> Unit,
  private val remove: (Handle) -> Unit,
  private val leave: (handle: Handle, data: Data, done: () -> Unit) -> Boolean = { _, _, _ -> false },
  private val stay: (handle: Handle, data: Data) -> Unit = { _, _ -> },
) {
  /** [order] is when it was added: a feature that comes back from a removal keeps its place. */
  private class Entry<Data, Handle>(var data: Data, val handle: Handle, val order: Long)

  /** One per removal animation, so a `done` from an earlier one can't end a later one. */
  private class Leaving<Data, Handle>(val entry: Entry<Data, Handle>)

  // One map, so data and handle can't get out of step: an entry exists only once its SDK object
  // does. If create throws, the layer holds what it held before that item.
  private val entries = LinkedHashMap<String, Entry<Data, Handle>>()
  private val leaving = HashMap<String, Leaving<Data, Handle>>()
  private var added = 0L

  val size: Int get() = entries.size

  fun apply(upserts: List<Data>, removes: List<String>) {
    for (id in removes) entries.remove(id)?.let { removeEntry(id, it) }
    for (next in upserts) {
      val id = idOf(next)
      val entry = entries[id] ?: leaving.remove(id)?.entry?.also {
        stay(it.handle, it.data)
        entries[id] = it
      }
      if (entry != null) {
        update(entry.handle, entry.data, next)
        entry.data = next
      } else {
        entries[id] = Entry(next, create(next), added++)
      }
    }
  }

  private fun removeEntry(id: String, entry: Entry<Data, Handle>) {
    val token = Leaving(entry)
    leaving[id] = token
    val animating = leave(entry.handle, entry.data) {
      if (leaving[id] === token) {
        leaving.remove(id)
        remove(entry.handle)
      }
    }
    if (!animating && leaving[id] === token) {
      leaving.remove(id)
      remove(entry.handle)
    }
  }

  fun handle(id: String): Handle? = entries[id]?.handle

  fun data(id: String): Data? = entries[id]?.data

  /**
   * Data and handle of every feature, oldest first. The map is already in that order unless a
   * feature came back from a removal, so the sort has next to nothing to do.
   */
  fun entries(): Sequence<Pair<Data, Handle>> =
    entries.values.sortedBy { it.order }.asSequence().map { it.data to it.handle }

  /** Stops every removal animation and removes those features now. */
  fun finishLeaving() {
    val gone = leaving.values.toList()
    leaving.clear()
    for (it in gone) {
      stay(it.entry.handle, it.entry.data)
      remove(it.entry.handle)
    }
  }

  /** Drops every reference. The SDK objects go away with the map. */
  fun clear() {
    finishLeaving()
    entries.clear()
  }
}
