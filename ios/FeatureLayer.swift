/// id → SDK object, fed by the diffs JS sends. Free of SDK types so it can be unit tested.
final class FeatureLayer<Data, Handle> {
  private let idOf: (Data) -> String
  private let create: (Data) -> Handle
  private let update: (_ handle: Handle, _ previous: Data, _ next: Data) -> Void
  private let remove: (Handle) -> Void

  private var data: [String: Data] = [:]
  private var handles: [String: Handle] = [:]

  var count: Int { data.count }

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
      data[id] = nil
      if let handle = handles.removeValue(forKey: id) { remove(handle) }
    }
    for next in upserts {
      let id = idOf(next)
      let previous = data.updateValue(next, forKey: id)
      if let handle = handles[id], let previous {
        update(handle, previous, next)
      } else {
        handles[id] = create(next)
      }
    }
  }

  func handle(_ id: String) -> Handle? { handles[id] }

  func data(_ id: String) -> Data? { data[id] }

  func forEach(_ body: (Data, Handle) -> Void) {
    for (id, handle) in handles { if let item = data[id] { body(item, handle) } }
  }

  func removeAll() {
    handles.values.forEach(remove)
    handles.removeAll()
    data.removeAll()
  }
}
