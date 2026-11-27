import XCTest
@testable import RNGoogleMaps

final class GeometryTests: XCTestCase {
  func testIconUsesRequestedSize() {
    XCTAssertEqual(iconPointSize(imageSize: CGSize(width: 10, height: 10), width: 40, height: 30), CGSize(width: 40, height: 30))
  }

  func testIconFallsBackToImageSize() {
    XCTAssertEqual(iconPointSize(imageSize: CGSize(width: 28, height: 28), width: 0, height: 0), CGSize(width: 28, height: 28))
  }

  func testIconNeverZero() {
    XCTAssertEqual(iconPointSize(imageSize: .zero, width: 0, height: 0), CGSize(width: 1, height: 1))
  }

  func testIntrinsicSizeKeepsItsLongestSideTo256() {
    XCTAssertEqual(iconPointSize(imageSize: CGSize(width: 1024, height: 512), width: 0, height: 0), CGSize(width: 256, height: 128))
    XCTAssertEqual(iconPointSize(imageSize: CGSize(width: 100, height: 2000), width: 0, height: 0), CGSize(width: 12.8, height: 256))
  }

  func testRequestedSizeIsNotCapped() {
    XCTAssertEqual(iconPointSize(imageSize: CGSize(width: 10, height: 10), width: 600, height: 300), CGSize(width: 600, height: 300))
  }

  func testCapAppliesWhenOnlyOneSideIsRequested() {
    // Width from the image (2000), height requested: the pair is scaled together, like Android.
    XCTAssertEqual(iconPointSize(imageSize: CGSize(width: 2000, height: 1000), width: 0, height: 100), CGSize(width: 256, height: 12.8))
  }

  func testMarkerFrameCentredAnchor() {
    let frame = markerFrame(anchorPoint: CGPoint(x: 100, y: 100), size: CGSize(width: 40, height: 40), groundAnchor: CGPoint(x: 0.5, y: 0.5))
    XCTAssertEqual(frame, CGRect(x: 80, y: 80, width: 40, height: 40))
  }

  func testMarkerFrameBottomCentreAnchor() {
    let frame = markerFrame(anchorPoint: CGPoint(x: 100, y: 100), size: CGSize(width: 26, height: 40), groundAnchor: CGPoint(x: 0.5, y: 1))
    XCTAssertEqual(frame, CGRect(x: 87, y: 60, width: 26, height: 40))
  }

  func testRotatedMarkerIsHitWhereItIsDrawn() {
    // 20 wide, 60 tall, anchored at its centre. Turned 90° clockwise it is drawn 60 wide, 20 tall.
    let anchor = CGPoint(x: 100, y: 100)
    let size = CGSize(width: 20, height: 60)
    let centre = CGPoint(x: 0.5, y: 0.5)
    XCTAssertTrue(markerContains(CGPoint(x: 100, y: 125), anchorPoint: anchor, size: size, groundAnchor: centre, rotation: 0))
    XCTAssertFalse(markerContains(CGPoint(x: 125, y: 100), anchorPoint: anchor, size: size, groundAnchor: centre, rotation: 0))
    XCTAssertTrue(markerContains(CGPoint(x: 125, y: 100), anchorPoint: anchor, size: size, groundAnchor: centre, rotation: 90))
    XCTAssertFalse(markerContains(CGPoint(x: 100, y: 125), anchorPoint: anchor, size: size, groundAnchor: centre, rotation: 90))
  }

  func testRotationTurnsAboutTheGroundAnchor() {
    // A bottom-anchored marker turned 90° clockwise points right from its anchor point.
    let anchor = CGPoint(x: 100, y: 100)
    let size = CGSize(width: 20, height: 60)
    let bottom = CGPoint(x: 0.5, y: 1)
    XCTAssertTrue(markerContains(CGPoint(x: 130, y: 100), anchorPoint: anchor, size: size, groundAnchor: bottom, rotation: 90))
    XCTAssertFalse(markerContains(CGPoint(x: 70, y: 100), anchorPoint: anchor, size: size, groundAnchor: bottom, rotation: 90))
    XCTAssertFalse(markerContains(CGPoint(x: 100, y: 70), anchorPoint: anchor, size: size, groundAnchor: bottom, rotation: 90))
  }

  /// Candidates oldest first, their ids their index.
  private func candidates(_ values: [(distance: CGFloat, zIndex: Int32)]) -> [TapCandidate<Int>] {
    values.enumerated().map { TapCandidate(id: $0.offset, distance: $0.element.distance, zIndex: $0.element.zIndex) }
  }

  func testSquaredDistance() {
    XCTAssertEqual(squaredDistance(CGPoint(x: 1, y: 2), CGPoint(x: 4, y: 6)), 25)
  }

  func testTapGoesToTheNearestAnchorOverAHigherZIndex() {
    XCTAssertEqual(nearestCandidate(candidates([(25, 0), (225, 10)]), sdkChoice: 1), 0)
    XCTAssertEqual(nearestCandidate(candidates([(225, 10), (4, 0), (25, 0)]), sdkChoice: 0), 1)
  }

  func testADistanceTieGoesToTheHighestZIndex() {
    XCTAssertEqual(nearestCandidate(candidates([(50, 0), (50, 10), (50, 0)]), sdkChoice: 0), 1)
    XCTAssertEqual(nearestCandidate(candidates([(50, -1), (50, 0)]), sdkChoice: 0), 1)
  }

  func testSDKChoiceKeepsAFullTieWhateverItsPlace() {
    for sdkChoice in 0..<3 {
      XCTAssertEqual(nearestCandidate(candidates([(50, 0), (50, 0), (50, 0)]), sdkChoice: sdkChoice), sdkChoice)
    }
  }

  func testAFullTieWithoutTheSDKChoiceGoesToTheMostRecentlyAdded() {
    // E.g. the SDK picked a marker whose box doesn't contain the finger.
    XCTAssertEqual(nearestCandidate(candidates([(50, 0), (50, 0), (50, 0)]), sdkChoice: nil), 2)
    XCTAssertEqual(nearestCandidate(candidates([(50, 0), (50, 0), (50, 0)]), sdkChoice: 7), 2)
  }

  func testNoCandidateNoMarker() {
    XCTAssertNil(nearestCandidate(candidates([]), sdkChoice: 0))
  }

  func testBoxAroundPointsHoldsWhatLiesBetweenThem() throws {
    let box = try XCTUnwrap(GeoBox.around([(38.70, -9.20), (38.72, -9.18), (38.74, -9.21), (38.71, -9.23)]))
    XCTAssertTrue(box.contains(latitude: 38.72, longitude: -9.20))
    XCTAssertTrue(box.contains(latitude: 38.70, longitude: -9.23))  // edges count as inside
    XCTAssertFalse(box.contains(latitude: 38.75, longitude: -9.20))
    XCTAssertFalse(box.contains(latitude: 38.72, longitude: -9.17))
  }

  func testBoxAcrossTheAntimeridianHoldsBothOfItsSidesAndNothingElse() throws {
    let box = try XCTUnwrap(GeoBox.around([(10, 179.9), (10, -179.9), (11, -179.8), (11, 179.8)]))
    XCTAssertTrue(box.contains(latitude: 10.5, longitude: 179.95))
    XCTAssertTrue(box.contains(latitude: 10.5, longitude: -179.95))
    XCTAssertTrue(box.contains(latitude: 10.5, longitude: 180))
    XCTAssertTrue(box.contains(latitude: 10.5, longitude: -180))
    XCTAssertFalse(box.contains(latitude: 10.5, longitude: 0))
    XCTAssertFalse(box.contains(latitude: 10.5, longitude: 179))
    XCTAssertFalse(box.contains(latitude: 10.5, longitude: -179))
  }

  func testLongitudeGivenPastHalfATurnIsTheSamePlace() throws {
    let box = try XCTUnwrap(GeoBox.around([(10, -171), (11, -169)]))
    XCTAssertTrue(box.contains(latitude: 10.5, longitude: 190))
    XCTAssertTrue(box.contains(latitude: 10.5, longitude: -530))
    XCTAssertFalse(box.contains(latitude: 10.5, longitude: 170))
  }

  func testNoPointsNoBox() {
    XCTAssertNil(GeoBox.around([]))
  }
}
