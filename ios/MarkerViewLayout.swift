import Foundation

/// A node of a marker's iconView as layout sees it. Pure, so it is unit tested without UIKit.
struct LayoutNode: Equatable {
  enum Kind: Equatable { case view, text, image }

  var kind: Kind
  var childCount = 0
  /// -1: as large as the content. Images always give both.
  var width: Double = -1
  var height: Double = -1
  var isRow = false
  var gap: Double = 0
  var paddingTop: Double = 0
  var paddingRight: Double = 0
  var paddingBottom: Double = 0
  var paddingLeft: Double = 0
  var borderWidth: Double = 0
}

struct LayoutFrame: Equatable {
  var x: Double
  var y: Double
  var width: Double
  var height: Double
}

/// Frames for a flat pre-order node list, root first, in the root's coordinates. A view lays its
/// children out in a line and centres them on both axes; its size is `width` / `height` or its
/// content plus padding and border (border-box, as React Native). `measureText` gives a text
/// node's size by its index.
func layoutMarkerView(_ nodes: [LayoutNode], measureText: (Int) -> (width: Double, height: Double)) -> [LayoutFrame] {
  guard !nodes.isEmpty else { return [] }
  var sizes = [(width: Double, height: Double)](repeating: (0, 0), count: nodes.count)
  var children = [[Int]](repeating: [], count: nodes.count)

  // Sizes bottom-up; returns the index after the subtree.
  func measure(_ index: Int) -> Int {
    let node = nodes[index]
    var next = index + 1
    switch node.kind {
    case .text:
      sizes[index] = measureText(index)
    case .image:
      sizes[index] = (max(node.width, 0), max(node.height, 0))
    case .view:
      var main = 0.0
      var cross = 0.0
      for _ in 0..<node.childCount where next < nodes.count {
        children[index].append(next)
        let child = next
        next = measure(child)
        main += node.isRow ? sizes[child].width : sizes[child].height
        cross = max(cross, node.isRow ? sizes[child].height : sizes[child].width)
      }
      main += node.gap * Double(max(children[index].count - 1, 0))
      let contentWidth = node.isRow ? main : cross
      let contentHeight = node.isRow ? cross : main
      let insetX = node.paddingLeft + node.paddingRight + node.borderWidth * 2
      let insetY = node.paddingTop + node.paddingBottom + node.borderWidth * 2
      sizes[index] = (
        node.width >= 0 ? node.width : contentWidth + insetX,
        node.height >= 0 ? node.height : contentHeight + insetY
      )
    }
    return next
  }
  _ = measure(0)

  var frames = [LayoutFrame](repeating: LayoutFrame(x: 0, y: 0, width: 0, height: 0), count: nodes.count)
  func place(_ index: Int, x: Double, y: Double) {
    let node = nodes[index]
    frames[index] = LayoutFrame(x: x, y: y, width: sizes[index].width, height: sizes[index].height)
    let kids = children[index]
    guard !kids.isEmpty else { return }
    let innerX = x + node.borderWidth + node.paddingLeft
    let innerY = y + node.borderWidth + node.paddingTop
    let innerWidth = sizes[index].width - node.borderWidth * 2 - node.paddingLeft - node.paddingRight
    let innerHeight = sizes[index].height - node.borderWidth * 2 - node.paddingTop - node.paddingBottom
    let main = kids.reduce(0) { $0 + (node.isRow ? sizes[$1].width : sizes[$1].height) }
      + node.gap * Double(kids.count - 1)
    var cursor = (node.isRow ? innerWidth : innerHeight) / 2 - main / 2
    for child in kids {
      let size = sizes[child]
      if node.isRow {
        place(child, x: innerX + cursor, y: innerY + (innerHeight - size.height) / 2)
        cursor += size.width + node.gap
      } else {
        place(child, x: innerX + (innerWidth - size.width) / 2, y: innerY + cursor)
        cursor += size.height + node.gap
      }
    }
  }
  place(0, x: 0, y: 0)
  return frames
}

/// Where a marker sits while it pops in, for a live view that animates it: the box that holds
/// it both at rest and at the start (at `scale`, centred on the anchor), and the anchor as a
/// fraction of that box. `width` × `height` is the marker at rest, `anchor` a fraction of it.
func popContainer(width: Double, height: Double, anchorX: Double, anchorY: Double, scale: Double)
  -> (frame: LayoutFrame, anchorX: Double, anchorY: Double)
{
  let pointX = anchorX * width
  let pointY = anchorY * height
  let startWidth = width * scale
  let startHeight = height * scale
  let minX = min(0, pointX - startWidth / 2)
  let minY = min(0, pointY - startHeight / 2)
  let maxX = max(width, pointX + startWidth / 2)
  let maxY = max(height, pointY + startHeight / 2)
  let frame = LayoutFrame(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
  return (frame, (pointX - minX) / frame.width, (pointY - minY) / frame.height)
}
