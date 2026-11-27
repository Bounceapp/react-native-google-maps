import XCTest
@testable import RNGoogleMaps

final class TapTrackerTests: XCTestCase {
  private func tracker() -> TapTracker { TapTracker(slop: 10, maxDuration: 0.5) }

  func testShortTouchThatStaysPutIsATap() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    tap.move(CGPoint(x: 104, y: 103))
    XCTAssertTrue(tap.up(CGPoint(x: 105, y: 103), time: 0.12))
  }

  func testTouchHeldAsLongAsALongPressIsNotATap() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    XCTAssertFalse(tap.up(CGPoint(x: 100, y: 100), time: 0.5))
  }

  func testTouchThatMovedPastTheSlopIsNotATapEvenIfItComesBack() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    tap.move(CGPoint(x: 100, y: 111))
    tap.move(CGPoint(x: 100, y: 100))
    XCTAssertFalse(tap.up(CGPoint(x: 100, y: 100), time: 0.1))
  }

  func testTouchThatLiftsPastTheSlopIsNotATap() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    XCTAssertFalse(tap.up(CGPoint(x: 108, y: 108), time: 0.1))
  }

  func testSecondFingerOrCancelEndsTheTap() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    tap.cancel()
    XCTAssertFalse(tap.up(CGPoint(x: 100, y: 100), time: 0.1))
  }

  func testUpWithoutDownIsNotATap() {
    var tap = tracker()
    XCTAssertFalse(tap.up(CGPoint(x: 100, y: 100), time: 0.1))
  }

  func testSDKCallbackAfterAReportedTapIsDroppedOnce() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    XCTAssertTrue(tap.up(CGPoint(x: 100, y: 100), time: 0.1))
    tap.markReported()
    XCTAssertTrue(tap.takeReported())
    XCTAssertFalse(tap.takeReported())
  }

  func testSDKCallbackForATapThatWasNotReportedGoesThrough() {
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    XCTAssertTrue(tap.up(CGPoint(x: 100, y: 100), time: 0.1))
    XCTAssertFalse(tap.takeReported())
  }

  func testNewTouchForgetsThePreviousReportedTap() {
    // The SDK never calls back for a tap that a second touch turned into a double tap.
    var tap = tracker()
    tap.down(CGPoint(x: 100, y: 100), time: 0)
    _ = tap.up(CGPoint(x: 100, y: 100), time: 0.1)
    tap.markReported()
    tap.down(CGPoint(x: 100, y: 100), time: 0.2)
    XCTAssertFalse(tap.takeReported())
  }
}
