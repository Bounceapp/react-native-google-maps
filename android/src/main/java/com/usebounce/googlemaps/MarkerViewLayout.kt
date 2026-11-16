package com.usebounce.googlemaps

import kotlin.math.max

/** A node of a marker's iconView as layout sees it. Pure, so it is unit tested without Android. */
internal data class LayoutNode(
  val kind: Kind,
  val childCount: Int = 0,
  /** -1: as large as the content. Images always give both. */
  val width: Double = -1.0,
  val height: Double = -1.0,
  val isRow: Boolean = false,
  val gap: Double = 0.0,
  val paddingTop: Double = 0.0,
  val paddingRight: Double = 0.0,
  val paddingBottom: Double = 0.0,
  val paddingLeft: Double = 0.0,
  val borderWidth: Double = 0.0,
) {
  enum class Kind { VIEW, TEXT, IMAGE }
}

internal data class LayoutFrame(val x: Double, val y: Double, val width: Double, val height: Double)

/**
 * Frames for a flat pre-order node list, root first, in the root's coordinates. A view lays its
 * children out in a line and centres them on both axes; its size is `width` / `height` or its
 * content plus padding and border (border-box, as React Native). [measureText] gives a text
 * node's size by its index. Mirrors ios/MarkerViewLayout.swift.
 */
internal fun layoutMarkerView(nodes: List<LayoutNode>, measureText: (Int) -> Pair<Double, Double>): List<LayoutFrame> {
  if (nodes.isEmpty()) return emptyList()
  val widths = DoubleArray(nodes.size)
  val heights = DoubleArray(nodes.size)
  val children = List(nodes.size) { mutableListOf<Int>() }

  // Sizes bottom-up; returns the index after the subtree.
  fun measure(index: Int): Int {
    val node = nodes[index]
    var next = index + 1
    when (node.kind) {
      LayoutNode.Kind.TEXT -> measureText(index).let { (w, h) -> widths[index] = w; heights[index] = h }
      LayoutNode.Kind.IMAGE -> { widths[index] = max(node.width, 0.0); heights[index] = max(node.height, 0.0) }
      LayoutNode.Kind.VIEW -> {
        var main = 0.0
        var cross = 0.0
        repeat(node.childCount) {
          if (next >= nodes.size) return@repeat
          val child = next
          children[index].add(child)
          next = measure(child)
          main += if (node.isRow) widths[child] else heights[child]
          cross = max(cross, if (node.isRow) heights[child] else widths[child])
        }
        main += node.gap * max(children[index].size - 1, 0)
        val contentWidth = if (node.isRow) main else cross
        val contentHeight = if (node.isRow) cross else main
        widths[index] = if (node.width >= 0) node.width else contentWidth + node.paddingLeft + node.paddingRight + node.borderWidth * 2
        heights[index] = if (node.height >= 0) node.height else contentHeight + node.paddingTop + node.paddingBottom + node.borderWidth * 2
      }
    }
    return next
  }
  measure(0)

  val frames = arrayOfNulls<LayoutFrame>(nodes.size)
  fun place(index: Int, x: Double, y: Double) {
    val node = nodes[index]
    frames[index] = LayoutFrame(x, y, widths[index], heights[index])
    val kids = children[index]
    if (kids.isEmpty()) return
    val innerX = x + node.borderWidth + node.paddingLeft
    val innerY = y + node.borderWidth + node.paddingTop
    val innerWidth = widths[index] - node.borderWidth * 2 - node.paddingLeft - node.paddingRight
    val innerHeight = heights[index] - node.borderWidth * 2 - node.paddingTop - node.paddingBottom
    val main = kids.sumOf { if (node.isRow) widths[it] else heights[it] } + node.gap * (kids.size - 1)
    var cursor = (if (node.isRow) innerWidth else innerHeight) / 2 - main / 2
    for (child in kids) {
      if (node.isRow) {
        place(child, innerX + cursor, innerY + (innerHeight - heights[child]) / 2)
        cursor += widths[child] + node.gap
      } else {
        place(child, innerX + (innerWidth - widths[child]) / 2, innerY + cursor)
        cursor += heights[child] + node.gap
      }
    }
  }
  place(0, 0.0, 0.0)
  return frames.map { it ?: LayoutFrame(0.0, 0.0, 0.0, 0.0) }
}
