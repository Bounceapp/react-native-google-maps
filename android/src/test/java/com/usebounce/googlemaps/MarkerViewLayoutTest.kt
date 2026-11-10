package com.usebounce.googlemaps

import org.junit.Assert.assertEquals
import org.junit.Test

class MarkerViewLayoutTest {
  // A distance pill: a 16 dp icon and a 40×21 label, in a row with 8/4 padding and a 4 gap.
  private val pill = listOf(
    LayoutNode(LayoutNode.Kind.VIEW, childCount = 2, isRow = true, gap = 4.0, paddingTop = 4.0, paddingRight = 8.0, paddingBottom = 4.0, paddingLeft = 8.0),
    LayoutNode(LayoutNode.Kind.IMAGE, width = 16.0, height = 16.0),
    LayoutNode(LayoutNode.Kind.TEXT),
  )
  private val label = { _: Int -> 40.0 to 21.0 }

  @Test fun `a row sizes to its content and centres the cross axis`() {
    assertEquals(
      listOf(LayoutFrame(0.0, 0.0, 76.0, 29.0), LayoutFrame(8.0, 6.5, 16.0, 16.0), LayoutFrame(28.0, 4.0, 40.0, 21.0)),
      layoutMarkerView(pill, label),
    )
  }

  @Test fun `padding around a nested view offsets it`() {
    val wrapped = listOf(
      LayoutNode(LayoutNode.Kind.VIEW, childCount = 1, paddingTop = 12.0, paddingRight = 12.0, paddingBottom = 21.0, paddingLeft = 12.0),
    ) + pill
    val frames = layoutMarkerView(wrapped, label)
    assertEquals(LayoutFrame(0.0, 0.0, 100.0, 62.0), frames[0])
    assertEquals(LayoutFrame(12.0, 12.0, 76.0, 29.0), frames[1])
    assertEquals(LayoutFrame(40.0, 16.0, 40.0, 21.0), frames[3])
  }

  @Test fun `a fixed size centres its content inside the border`() {
    // A meeting point: a 36 dp ring with a 3 dp border around a 12 dp dot.
    val frames = layoutMarkerView(
      listOf(
        LayoutNode(LayoutNode.Kind.VIEW, childCount = 1, width = 36.0, height = 36.0, borderWidth = 3.0),
        LayoutNode(LayoutNode.Kind.VIEW, width = 12.0, height = 12.0),
      ),
      label,
    )
    assertEquals(LayoutFrame(12.0, 12.0, 12.0, 12.0), frames[1])
  }

  @Test fun `a column stacks with gaps and centres horizontally`() {
    val frames = layoutMarkerView(
      listOf(
        LayoutNode(LayoutNode.Kind.VIEW, childCount = 2, gap = 2.0),
        LayoutNode(LayoutNode.Kind.IMAGE, width = 10.0, height = 10.0),
        LayoutNode(LayoutNode.Kind.IMAGE, width = 20.0, height = 5.0),
      ),
      label,
    )
    assertEquals(
      listOf(LayoutFrame(0.0, 0.0, 20.0, 17.0), LayoutFrame(5.0, 0.0, 10.0, 10.0), LayoutFrame(0.0, 12.0, 20.0, 5.0)),
      frames,
    )
  }

  @Test fun `an empty view is its padding and border`() {
    val frames = layoutMarkerView(listOf(LayoutNode(LayoutNode.Kind.VIEW, paddingTop = 2.0, paddingLeft = 3.0, borderWidth = 1.0)), label)
    assertEquals(listOf(LayoutFrame(0.0, 0.0, 5.0, 4.0)), frames)
  }
}
