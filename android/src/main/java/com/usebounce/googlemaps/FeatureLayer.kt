package com.usebounce.googlemaps

/**
 * id → SDK object, fed by the diffs JS sends. JS only sends once the map is ready, so every
 * upsert can be materialised at once. Kept free of SDK types so it can be unit tested on the JVM.
 * Iterates in the order features were added, which is the order the SDK draws equal zIndexes in.
 */
internal class FeatureLayer<Data, Handle>(
  private val idOf: (Data) -> String,
  private val create: (Data) -> Handle,
  private val update: (handle: Handle, previous: Data, next: Data) -> Unit,
  private val remove: (Handle) -> Unit,
) {
  private class Entry<Data, Handle>(var data: Data, val handle: Handle)

  // One map, so data and handle can't get out of step: an entry exists only once its SDK object
  // does. If create throws, the layer holds what it held before that item.
  private val entries = LinkedHashMap<String, Entry<Data, Handle>>()

  val size: Int get() = entries.size

  fun apply(upserts: List<Data>, removes: List<String>) {
    for (id in removes) entries.remove(id)?.let { remove(it.handle) }
    for (next in upserts) {
      val id = idOf(next)
      val entry = entries[id]
      if (entry != null) {
        update(entry.handle, entry.data, next)
        entry.data = next
      } else {
        entries[id] = Entry(next, create(next))
      }
    }
  }

  fun handle(id: String): Handle? = entries[id]?.handle

  fun data(id: String): Data? = entries[id]?.data

  /** Data and handle of every feature, oldest first. */
  fun entries(): Sequence<Pair<Data, Handle>> = entries.values.asSequence().map { it.data to it.handle }

  /** Drops every reference. The SDK objects go away with the map. */
  fun clear() = entries.clear()
}
