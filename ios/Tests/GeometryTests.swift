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

  func testMarkerFrameCentredAnchor() {
    let frame = markerFrame(anchorPoint: CGPoint(x: 100, y: 100), size: CGSize(width: 40, height: 40), groundAnchor: CGPoint(x: 0.5, y: 0.5))
    XCTAssertEqual(frame, CGRect(x: 80, y: 80, width: 40, height: 40))
  }

  func testMarkerFrameBottomCentreAnchor() {
    let frame = markerFrame(anchorPoint: CGPoint(x: 100, y: 100), size: CGSize(width: 26, height: 40), groundAnchor: CGPoint(x: 0.5, y: 1))
    XCTAssertEqual(frame, CGRect(x: 87, y: 60, width: 26, height: 40))
  }
}
