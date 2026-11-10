import XCTest
@testable import RNGoogleMaps

final class MarkerViewLayoutTests: XCTestCase {
  // A distance pill: a 16 pt icon and a 40×21 label, in a row with 8/4 padding and a 4 gap.
  private let pill: [LayoutNode] = [
    LayoutNode(kind: .view, childCount: 2, isRow: true, gap: 4, paddingTop: 4, paddingRight: 8, paddingBottom: 4, paddingLeft: 8),
    LayoutNode(kind: .image, width: 16, height: 16),
    LayoutNode(kind: .text),
  ]

  private func label(_ index: Int) -> (width: Double, height: Double) { (40, 21) }

  func testRowSizesToItsContentAndCentresTheCrossAxis() {
    XCTAssertEqual(layoutMarkerView(pill, measureText: label), [
      LayoutFrame(x: 0, y: 0, width: 76, height: 29),
      LayoutFrame(x: 8, y: 6.5, width: 16, height: 16),
      LayoutFrame(x: 28, y: 4, width: 40, height: 21),
    ])
  }

  func testPaddingAroundANestedViewOffsetsIt() {
    let wrapped = [LayoutNode(kind: .view, childCount: 1, paddingTop: 12, paddingRight: 12, paddingBottom: 21, paddingLeft: 12)] + pill
    let frames = layoutMarkerView(wrapped, measureText: label)
    XCTAssertEqual(frames[0], LayoutFrame(x: 0, y: 0, width: 100, height: 62))
    XCTAssertEqual(frames[1], LayoutFrame(x: 12, y: 12, width: 76, height: 29))
    XCTAssertEqual(frames[3], LayoutFrame(x: 40, y: 16, width: 40, height: 21))
  }

  func testFixedSizeCentresItsContentInsideTheBorder() {
    // A meeting point: a 36 pt ring with a 3 pt border around a 12 pt dot.
    let frames = layoutMarkerView([
      LayoutNode(kind: .view, childCount: 1, width: 36, height: 36, borderWidth: 3),
      LayoutNode(kind: .view, width: 12, height: 12),
    ], measureText: label)
    XCTAssertEqual(frames[1], LayoutFrame(x: 12, y: 12, width: 12, height: 12))
  }

  func testColumnStacksWithGapsAndCentresHorizontally() {
    let frames = layoutMarkerView([
      LayoutNode(kind: .view, childCount: 2, gap: 2),
      LayoutNode(kind: .image, width: 10, height: 10),
      LayoutNode(kind: .image, width: 20, height: 5),
    ], measureText: label)
    XCTAssertEqual(frames, [
      LayoutFrame(x: 0, y: 0, width: 20, height: 17),
      LayoutFrame(x: 5, y: 0, width: 10, height: 10),
      LayoutFrame(x: 0, y: 12, width: 20, height: 5),
    ])
  }

  func testEmptyViewIsItsPaddingAndBorder() {
    let frames = layoutMarkerView([LayoutNode(kind: .view, paddingTop: 2, paddingLeft: 3, borderWidth: 1)], measureText: label)
    XCTAssertEqual(frames, [LayoutFrame(x: 0, y: 0, width: 5, height: 4)])
  }

  func testPopContainerHoldsTheStartBelowABottomAnchoredMarker() {
    // 100×62 anchored at its bottom centre: at 60% (60×37.2) centred on the anchor it reaches
    // 18.6 below the marker, so the box grows down and the anchor moves up within it.
    let pop = popContainer(width: 100, height: 62, anchorX: 0.5, anchorY: 1, scale: 0.6)
    XCTAssertEqual(pop.frame.x, 0)
    XCTAssertEqual(pop.frame.y, 0)
    XCTAssertEqual(pop.frame.width, 100)
    XCTAssertEqual(pop.frame.height, 80.6, accuracy: 1e-9)
    XCTAssertEqual(pop.anchorX, 0.5)
    XCTAssertEqual(pop.anchorY, 62 / 80.6, accuracy: 1e-9)
  }

  func testPopContainerOfACentredMarkerIsTheMarker() {
    let pop = popContainer(width: 40, height: 40, anchorX: 0.5, anchorY: 0.5, scale: 0.6)
    XCTAssertEqual(pop.frame, LayoutFrame(x: 0, y: 0, width: 40, height: 40))
    XCTAssertEqual(pop.anchorX, 0.5)
    XCTAssertEqual(pop.anchorY, 0.5)
  }
}
