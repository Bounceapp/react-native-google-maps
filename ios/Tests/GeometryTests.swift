import CoreLocation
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

  // The same cases as padCenter in src/__tests__/fitBounds.test.ts.

  private func bottom128(zoom: Double, bearing: Double) -> CLLocationCoordinate2D {
    padCenter(CLLocationCoordinate2D(latitude: 0, longitude: 0), zoom: zoom, bearing: bearing, insets: (0, 0, 128, 0))
  }

  func testCoveringTheBottomMovesTheTargetSouth() {
    let target = bottom128(zoom: 0, bearing: 0)
    XCTAssertEqual(target.latitude, -66.51, accuracy: 0.01)
    XCTAssertEqual(target.longitude, 0, accuracy: 0.01)
  }

  func testTheShiftIsSmallerAtAHigherZoom() {
    XCTAssertEqual(bottom128(zoom: 1, bearing: 0).latitude, -40.98, accuracy: 0.01)
    XCTAssertEqual(bottom128(zoom: 2, bearing: 0).latitude, -21.94, accuracy: 0.01)
  }

  func testTheShiftFollowsTheScreenSoABearingOf90MovesTheTargetWest() {
    let target = bottom128(zoom: 0, bearing: 90)
    XCTAssertEqual(target.latitude, 0, accuracy: 0.01)
    XCTAssertEqual(target.longitude, -90, accuracy: 0.01)
  }

  func testTheSameInsetOnEveryEdgeLeavesTheCentreAlone() {
    let center = CLLocationCoordinate2D(latitude: 38.72, longitude: -9.14)
    let target = padCenter(center, zoom: 12, bearing: 30, insets: (40, 40, 40, 40))
    XCTAssertEqual(target.latitude, 38.72, accuracy: 1e-9)
    XCTAssertEqual(target.longitude, -9.14, accuracy: 1e-9)
  }

  func testAShiftPastAPoleStopsAtTheMercatorLimit() {
    let center = CLLocationCoordinate2D(latitude: 80, longitude: 0)
    let target = padCenter(center, zoom: 0, bearing: 0, insets: (256, 0, 0, 0))
    XCTAssertEqual(target.latitude, 85.0511, accuracy: 1e-4)
    XCTAssertEqual(target.longitude, 0, accuracy: 1e-4)
  }

  func testAShiftAcrossTheAntimeridianWrapsTheLongitude() {
    let center = CLLocationCoordinate2D(latitude: 0, longitude: 179)
    let target = padCenter(center, zoom: 0, bearing: 0, insets: (0, 128, 0, 0))
    XCTAssertEqual(target.latitude, 0, accuracy: 1e-4)
    XCTAssertEqual(target.longitude, -91, accuracy: 1e-4)
  }

  func testDashLengthsFollowTheZoomOnAShortLine() {
    // 8 + 8 pt at 2 m/pt is a 32 m cycle: 31 of them on 1 km.
    XCTAssertEqual(dashLengths([8, 8], metresPerPoint: 2, pathLength: 1_000), [16, 16])
  }

  func testDashLengthsStretchToCapTheSpansOnALongLine() {
    // 1.6 m cycles would be 1,000,000 spans on 800 km; 10,000 spans of 80 m instead.
    XCTAssertEqual(dashLengths([8, 8], metresPerPoint: 0.1, pathLength: 800_000), [80, 80])
  }

  func testTheCapCountsEveryEntryOfTheLongerPatterns() {
    // 4 spans per 10 m cycle: 1,000 cycles on 10 km is 4,000 spans, under the cap.
    XCTAssertEqual(dashLengths([4, 1, 4, 1], metresPerPoint: 1, pathLength: 10_000), [4, 1, 4, 1])
    // 40 spans per 100 m cycle: 1,000 cycles on 100 km is 40,000 spans, 4 times the cap.
    let long = dashLengths(Array(repeating: 5, count: 40), metresPerPoint: 0.5, pathLength: 100_000)
    XCTAssertEqual(long, Array(repeating: 10, count: 40))
  }

  func testStretchedDashesKeepTheirRatio() {
    // 8 m cycles would be 20,000 spans on 80 km; 10,000 spans, still 3 parts dash to 1 gap.
    XCTAssertEqual(dashLengths([6, 2], metresPerPoint: 1, pathLength: 80_000), [12, 4])
  }

  func testDashLengthsOnAZeroLengthLine() {
    XCTAssertEqual(dashLengths([8, 8], metresPerPoint: 1, pathLength: 0), [8, 8])
  }
}
