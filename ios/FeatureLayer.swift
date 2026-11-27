/// id → SDK object, fed by the diffs JS sends. Free of SDK types so it can be unit tested.
///
/// A removed feature can leave with an animation: `leave` starts it and returns true, and calls
/// `done` when it ends. Until then the feature is out of `forEach`, `handle` and `data` (so taps
/// and late icon loads skip it), and re-adding its id stops the animation (`stay`) and keeps the
/// object.
final class FeatureLayer<Data, Handle> {
  private let idOf: (Data) -> String
  private let create: (Data) -> Handle
  private let update: (_ handle: Handle, _ previous: Data, _ next: Data) -> Void
  private let remove: (Handle) -> Void
  private let leave: (_ handle: Handle, _ data: Data, _ done: @escaping () -> Void) -> Bool
  private let stay: (_ handle: Handle, _ data: Data) -> Void

  private final class Entry {
    var data: Data
    let handle: Handle
    /// When it was added, so `forEach` can go oldest first.
    let order: Int
    init(_ data: Data, _ handle: Handle, _ order: Int) { self.data = data; self.handle = handle; self.order = order }
  }

  /// One per removal animation, so a `done` from an earlier one can't end a later one.
  private final class Leaving {
    let entry: Entry
    init(_ entry: Entry) { self.entry = entry }
  }

  // One dictionary, so data and handle can't get out of step.
  private var entries: [String: Entry] = [:]
  private var leaving: [String: Leaving] = [:]
  private var added = 0

  var count: Int { entries.count }

  init(
    idOf: @escaping (Data) -> String,
    create: @escaping (Data) -> Handle,
    update: @escaping (_ handle: Handle, _ previous: Data, _ next: Data) -> Void,
    remove: @escaping (Handle) -> Void,
    leave: @escaping (_ handle: Handle, _ data: Data, _ done: @escaping () -> Void) -> Bool = { _, _, _ in false },
    stay: @escaping (_ handle: Handle, _ data: Data) -> Void = { _, _ in }
  ) {
    self.idOf = idOf
    self.create = create
    self.update = update
    self.remove = remove
    self.leave = leave
    self.stay = stay
  }

  func apply(upserts: [Data], removes: [String]) {
    for id in removes {
      if let entry = entries.removeValue(forKey: id) { removeEntry(id, entry) }
    }
    for next in upserts {
      let id = idOf(next)
      var entry = entries[id]
      if entry == nil, let back = leaving.removeValue(forKey: id)?.entry {
        stay(back.handle, back.data)
        entries[id] = back
        entry = back
      }
      if let entry {
        update(entry.handle, entry.data, next)
        entry.data = next
      } else {
        entries[id] = Entry(next, create(next), added)
        added += 1
      }
    }
  }

  private func removeEntry(_ id: String, _ entry: Entry) {
    let token = Leaving(entry)
    leaving[id] = token
    let animating = leave(entry.handle, entry.data) { [weak self] in
      guard let self, leaving[id] === token else { return }
      leaving[id] = nil
      remove(entry.handle)
    }
    if !animating, leaving[id] === token {
      leaving[id] = nil
      remove(entry.handle)
    }
  }

  func handle(_ id: String) -> Handle? { entries[id]?.handle }

  func data(_ id: String) -> Data? { entries[id]?.data }

  /// Every feature, oldest first, so whatever depends on order (tap ties) is stable.
  func forEach(_ body: (Data, Handle) -> Void) {
    for entry in entries.values.sorted(by: { $0.order < $1.order }) { body(entry.data, entry.handle) }
  }

  /// Stops every removal animation and removes those features now.
  func finishLeaving() {
    let gone = leaving.values
    leaving.removeAll()
    for item in gone {
      stay(item.entry.handle, item.entry.data)
      remove(item.entry.handle)
    }
  }

  func removeAll() {
    finishLeaving()
    entries.values.forEach { remove($0.handle) }
    entries.removeAll()
  }
}
