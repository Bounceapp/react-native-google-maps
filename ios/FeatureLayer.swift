/// id → SDK object, fed by the diffs JS sends. Free of SDK types so it can be unit tested.
final class FeatureLayer<Data, Handle> {
  private let idOf: (Data) -> String
  private let create: (Data) -> Handle
  private let update: (_ handle: Handle, _ previous: Data, _ next: Data) -> Void
  private let remove: (Handle) -> Void

  private final class Entry {
    var data: Data
    let handle: Handle
    /// When it was added, so `forEach` can go oldest first.
    let order: Int
    init(_ data: Data, _ handle: Handle, _ order: Int) { self.data = data; self.handle = handle; self.order = order }
  }

  // One dictionary, so data and handle can't get out of step.
  private var entries: [String: Entry] = [:]
  private var added = 0

  var count: Int { entries.count }

  init(
    idOf: @escaping (Data) -> String,
    create: @escaping (Data) -> Handle,
    update: @escaping (_ handle: Handle, _ previous: Data, _ next: Data) -> Void,
    remove: @escaping (Handle) -> Void
  ) {
    self.idOf = idOf
    self.create = create
    self.update = update
    self.remove = remove
  }

  func apply(upserts: [Data], removes: [String]) {
    for id in removes {
      if let entry = entries.removeValue(forKey: id) { remove(entry.handle) }
    }
    for next in upserts {
      let id = idOf(next)
      if let entry = entries[id] {
        update(entry.handle, entry.data, next)
        entry.data = next
      } else {
        entries[id] = Entry(next, create(next), added)
        added += 1
      }
    }
  }

  func handle(_ id: String) -> Handle? { entries[id]?.handle }

  func data(_ id: String) -> Data? { entries[id]?.data }

  /// Every feature, oldest first, so whatever depends on order (tap ties) is stable.
  func forEach(_ body: (Data, Handle) -> Void) {
    for entry in entries.values.sorted(by: { $0.order < $1.order }) { body(entry.data, entry.handle) }
  }

  func removeAll() {
    entries.values.forEach { remove($0.handle) }
    entries.removeAll()
  }
}
