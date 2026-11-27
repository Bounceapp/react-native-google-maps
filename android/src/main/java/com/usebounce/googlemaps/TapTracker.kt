package com.usebounce.googlemaps

import kotlin.math.hypot

/**
 * Tells a tap as soon as the finger lifts. The SDK holds a tap for about 300 ms, until it knows it
 * isn't the first half of a double tap; a tap on a marker is reported at once instead, and the
 * SDK's own click for it, when it comes, is dropped ([reported], [takeReported]).
 *
 * @param slop How far, in pixels, the finger may move and still tap.
 * @param maxDuration A touch held this long (ms) is a long press, not a tap.
 */
internal class TapTracker(private val slop: Float, private val maxDuration: Long) {
  private var downX = 0f
  private var downY = 0f
  private var downTime = 0L
  private var tapping = false
  private var reported = false

  fun down(x: Float, y: Float, time: Long) {
    downX = x
    downY = y
    downTime = time
    tapping = true
    // The SDK never clicks for the previous tap once another touch begins: either it already has,
    // or the two touches make a double tap.
    reported = false
  }

  fun move(x: Float, y: Float) {
    if (moved(x, y)) tapping = false
  }

  /** A second finger, or the touch was cancelled. */
  fun cancel() {
    tapping = false
  }

  /** Whether the touch that just lifted was a tap: one finger, short, and still where it went down. */
  fun up(x: Float, y: Float, time: Long): Boolean {
    val tap = tapping && !moved(x, y) && time - downTime < maxDuration
    tapping = false
    return tap
  }

  /** The tap that just lifted was reported: drop the SDK's click for it. */
  fun reported() {
    reported = true
  }

  /** Whether the SDK's click is for a tap already reported (and so should be dropped). */
  fun takeReported(): Boolean = reported.also { reported = false }

  private fun moved(x: Float, y: Float) = hypot(x - downX, y - downY) > slop
}
