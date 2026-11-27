package com.usebounce.googlemaps

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TapTrackerTest {
  private fun tracker() = TapTracker(slop = 10f, maxDuration = 500)

  @Test fun `a short touch that stays put is a tap`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    tap.move(104f, 103f)
    assertTrue(tap.up(105f, 103f, time = 120))
  }

  @Test fun `a touch held as long as a long press is not a tap`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    assertFalse(tap.up(100f, 100f, time = 500))
  }

  @Test fun `a touch that moved past the slop is not a tap, even if it comes back`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    tap.move(100f, 111f)
    tap.move(100f, 100f)
    assertFalse(tap.up(100f, 100f, time = 100))
  }

  @Test fun `a touch that lifts past the slop is not a tap`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    assertFalse(tap.up(108f, 108f, time = 100))
  }

  @Test fun `a second finger or a cancel ends the tap`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    tap.cancel()
    assertFalse(tap.up(100f, 100f, time = 100))
  }

  @Test fun `an up without a down is not a tap`() {
    assertFalse(tracker().up(100f, 100f, time = 100))
  }

  @Test fun `the SDK click after a reported tap is dropped, once`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    assertTrue(tap.up(100f, 100f, time = 100))
    tap.reported()
    assertTrue(tap.takeReported())
    assertFalse(tap.takeReported())
  }

  @Test fun `an SDK click for a tap that was not reported goes through`() {
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    assertTrue(tap.up(100f, 100f, time = 100))
    assertFalse(tap.takeReported())
  }

  @Test fun `a new touch forgets the previous reported tap`() {
    // The SDK never clicks for a tap that a second touch turned into a double tap.
    val tap = tracker()
    tap.down(100f, 100f, time = 0)
    tap.up(100f, 100f, time = 100)
    tap.reported()
    tap.down(100f, 100f, time = 200)
    assertFalse(tap.takeReported())
  }
}
