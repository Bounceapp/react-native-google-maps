package com.usebounce.googlemaps

/**
 * id → SDK object, fed by the diffs JS sends. JS only sends once the map is ready, so every
 * upsert can be materialised at once. Kept free of SDK types so it can be unit tested on the JVM.
 */
class FeatureLayer<Data, Handle>(
  private val idOf: (Data) -> String,
  private val create: (Data) -> Handle,
  private val update: (handle: Handle, previous: Data, next: Data) -> Unit,
  private val remove: (Handle) -> Unit,
) {
  private val data = HashMap<String, Data>()
  private val handles = HashMap<String, Handle>()

  val size: Int get() = data.size

  fun apply(upserts: List<Data>, removes: List<String>) {
    for (id in removes) {
      data.remove(id)
      handles.remove(id)?.let(remove)
    }
    for (next in upserts) {
      val id = idOf(next)
      val previous = data.put(id, next)
      val handle = handles[id]
      if (handle != null && previous != null) {
        update(handle, previous, next)
      } else {
        handles[id] = create(next)
      }
    }
  }

  fun handle(id: String): Handle? = handles[id]

  fun data(id: String): Data? = data[id]

  /** Data and handle of every feature. */
  fun entries(): Sequence<Pair<Data, Handle>> =
    handles.asSequence().mapNotNull { (id, handle) -> data[id]?.let { it to handle } }

  /** Drops every reference. The SDK objects go away with the map. */
  fun clear() {
    data.clear()
    handles.clear()
  }
}
