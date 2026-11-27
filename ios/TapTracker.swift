// Free of UIKit and the Maps SDK so it can be unit tested with SwiftPM.
import CoreGraphics
import Foundation

/// Tells a tap as soon as the finger lifts. The SDK holds a tap for about 300 ms, until it knows
/// it isn't the first half of a double tap; a tap on a marker is reported at once instead, and
/// the SDK's own tap callback for it, when it comes, is dropped (`markReported`, `takeReported`).
struct TapTracker {
  /// How far, in points, the finger may move and still tap.
  let slop: CGFloat
  /// A touch held this long (seconds) is a long press, not a tap.
  let maxDuration: TimeInterval

  private var downPoint = CGPoint.zero
  private var downTime: TimeInterval = 0
  private var tapping = false
  private var reported = false

  init(slop: CGFloat, maxDuration: TimeInterval) {
    self.slop = slop
    self.maxDuration = maxDuration
  }

  mutating func down(_ point: CGPoint, time: TimeInterval) {
    downPoint = point
    downTime = time
    tapping = true
    // The SDK never calls back for the previous tap once another touch begins: either it already
    // has, or the two touches make a double tap.
    reported = false
  }

  mutating func move(_ point: CGPoint) {
    if moved(point) { tapping = false }
  }

  /// A second finger, or the touch was cancelled.
  mutating func cancel() {
    tapping = false
  }

  /// Whether the touch that just lifted was a tap: one finger, short, and still where it went down.
  mutating func up(_ point: CGPoint, time: TimeInterval) -> Bool {
    let tap = tapping && !moved(point) && time - downTime < maxDuration
    tapping = false
    return tap
  }

  /// The tap that just lifted was reported: drop the SDK's callback for it.
  mutating func markReported() {
    reported = true
  }

  /// Whether the SDK's tap callback is for a tap already reported (and so should be dropped).
  mutating func takeReported() -> Bool {
    defer { reported = false }
    return reported
  }

  private func moved(_ point: CGPoint) -> Bool {
    hypot(point.x - downPoint.x, point.y - downPoint.y) > slop
  }
}
