import XCTest
@testable import RNGoogleMaps

final class FeatureLayerTests: XCTestCase {
  private struct Item { let id: String; let value: Int }
  private final class Handle { var item: Item; var removed = false; init(_ item: Item) { self.item = item } }

  private var created: [Handle] = []
  private var updates: [(Int, Int)] = []
  private lazy var layer = FeatureLayer<Item, Handle>(
    idOf: { $0.id },
    create: { [unowned self] in let h = Handle($0); created.append(h); return h },
    update: { [unowned self] handle, previous, next in handle.item = next; updates.append((previous.value, next.value)) },
    remove: { $0.removed = true }
  )

  func testCreatesOnFirstUpsert() {
    layer.apply(upserts: [Item(id: "a", value: 1), Item(id: "b", value: 2)], removes: [])
    XCTAssertEqual(created.map(\.item.id).sorted(), ["a", "b"])
    XCTAssertEqual(layer.count, 2)
  }

  func testUpdatesInPlace() {
    layer.apply(upserts: [Item(id: "a", value: 1)], removes: [])
    let handle = layer.handle("a")
    layer.apply(upserts: [Item(id: "a", value: 2)], removes: [])
    XCTAssertTrue(layer.handle("a") === handle)
    XCTAssertEqual(created.count, 1)
    XCTAssertEqual(updates.count, 1)
    XCTAssertEqual(updates.first?.0, 1)
    XCTAssertEqual(updates.first?.1, 2)
  }

  func testRemovesHandleAndData() {
    layer.apply(upserts: [Item(id: "a", value: 1)], removes: [])
    let handle = layer.handle("a")!
    layer.apply(upserts: [], removes: ["a"])
    XCTAssertTrue(handle.removed)
    XCTAssertNil(layer.handle("a"))
    XCTAssertNil(layer.data("a"))
  }

  func testRemovesRunBeforeUpserts() {
    layer.apply(upserts: [Item(id: "a", value: 1)], removes: [])
    let old = layer.handle("a")!
    layer.apply(upserts: [Item(id: "a", value: 2)], removes: ["a"])
    XCTAssertTrue(old.removed)
    XCTAssertEqual(layer.handle("a")?.item.value, 2)
  }

  func testRemoveAll() {
    layer.apply(upserts: [Item(id: "a", value: 1), Item(id: "b", value: 2)], removes: [])
    layer.removeAll()
    XCTAssertTrue(created.allSatisfy(\.removed))
    XCTAssertEqual(layer.count, 0)
  }

  func testThousandItems() {
    layer.apply(upserts: (0..<1000).map { Item(id: "\($0)", value: $0) }, removes: [])
    layer.apply(upserts: (0..<500).map { Item(id: "\($0)", value: $0 + 1) }, removes: (500..<1000).map { "\($0)" })
    XCTAssertEqual(layer.count, 500)
    XCTAssertEqual(updates.count, 500)
  }

  func testForEachGoesInTheOrderItemsWereAdded() {
    layer.apply(upserts: [Item(id: "c", value: 1), Item(id: "a", value: 1), Item(id: "b", value: 1)], removes: [])
    layer.apply(upserts: [Item(id: "a", value: 2), Item(id: "d", value: 1)], removes: ["c"])
    var ids: [String] = []
    layer.forEach { item, _ in ids.append(item.id) }
    XCTAssertEqual(ids, ["a", "b", "d"])
  }
}
