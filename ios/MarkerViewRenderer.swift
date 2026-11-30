import UIKit

/// Draws a marker's iconView into one image with Core Graphics: no UIViews, so nothing is laid out
/// or kept alive per marker. `images` holds each image node's loaded image by node index.
@MainActor
enum MarkerViewRenderer {
  static func render(_ nodes: [MarkerViewNodeRecord], images: [Int: UIImage], displayScale: CGFloat) -> UIImage? {
    let fonts = nodes.map { $0.type == .text ? font($0) : nil }
    let strings = nodes.indices.map { i in fonts[i].map { attributedText(nodes[i], font: $0) } }
    let frames = layoutMarkerView(nodes.map(layoutNode)) { i in
      let lineHeight = nodes[i].lineHeight >= 0 ? nodes[i].lineHeight : Double(fonts[i]!.lineHeight)
      return (Double(strings[i]!.size().width.rounded(.up)), lineHeight)
    }
    guard let root = frames.first, root.width > 0, root.height > 0 else { return nil }

    let format = UIGraphicsImageRendererFormat()
    format.scale = displayScale
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: root.width, height: root.height), format: format)
    return renderer.image { context in
      let cg = context.cgContext
      for (i, node) in nodes.enumerated() {
        let rect = CGRect(x: frames[i].x, y: frames[i].y, width: frames[i].width, height: frames[i].height)
        switch node.type {
        case .view: drawBox(node, in: rect, cg)
        case .text: drawText(strings[i]!, font: fonts[i]!, in: rect)
        case .image: images[i].map { drawImage($0, tint: node.color, in: rect, cg) }
        }
      }
    }
  }

  private static func layoutNode(_ node: MarkerViewNodeRecord) -> LayoutNode {
    let kind: LayoutNode.Kind = switch node.type {
    case .view: .view
    case .text: .text
    case .image: .image
    }
    return LayoutNode(
      kind: kind, childCount: node.childCount, width: node.width, height: node.height,
      isRow: node.flexDirection == .row, gap: node.gap, paddingTop: node.paddingTop,
      paddingRight: node.paddingRight, paddingBottom: node.paddingBottom, paddingLeft: node.paddingLeft,
      borderWidth: node.borderWidth)
  }

  private static func drawBox(_ node: MarkerViewNodeRecord, in rect: CGRect, _ cg: CGContext) {
    let radius = min(node.borderRadius, min(rect.width, rect.height) / 2)
    if node.backgroundColor != 0 {
      cg.saveGState()
      if node.shadowOpacity > 0 {
        // React Native's shadowRadius is the blur's standard deviation; Core Graphics' blur is twice that.
        let shadow = color(node.shadowColor)
        cg.setShadow(
          offset: CGSize(width: node.shadowOffsetX, height: node.shadowOffsetY),
          blur: node.shadowRadius * 2,
          color: shadow.withAlphaComponent(shadow.cgColor.alpha * node.shadowOpacity).cgColor)
      }
      color(node.backgroundColor).setFill()
      UIBezierPath(roundedRect: rect, cornerRadius: radius).fill()
      cg.restoreGState()
    }
    if node.borderWidth > 0 {
      let inset = node.borderWidth / 2
      let path = UIBezierPath(roundedRect: rect.insetBy(dx: inset, dy: inset), cornerRadius: max(radius - inset, 0))
      path.lineWidth = node.borderWidth
      color(node.borderColor).setStroke()
      path.stroke()
    }
  }

  private static func drawText(_ text: NSAttributedString, font: UIFont, in rect: CGRect) {
    // Centred in its line box, as React Native centres a line in a taller lineHeight.
    text.draw(at: CGPoint(x: rect.minX, y: rect.minY + (rect.height - font.lineHeight) / 2))
  }

  private static func drawImage(_ image: UIImage, tint: Double, in rect: CGRect, _ cg: CGContext) {
    guard tint != 0 else { return image.draw(in: rect) }
    // The tint keeps the image's alpha: draw it, then paint over only where it is opaque.
    cg.saveGState()
    cg.beginTransparencyLayer(auxiliaryInfo: nil)
    image.draw(in: rect)
    cg.setBlendMode(.sourceIn)
    color(tint).setFill()
    cg.fill(rect)
    cg.endTransparencyLayer()
    cg.restoreGState()
  }

  private static func font(_ node: MarkerViewNodeRecord) -> UIFont {
    let size = CGFloat(node.fontSize)
    let weight = Int(node.fontWeight)
    guard weight != 0 else {
      return node.fontFamily.flatMap { UIFont(name: $0, size: size) } ?? .systemFont(ofSize: size)
    }
    guard let family = node.fontFamily, let named = UIFont(name: family, size: size) else {
      return .systemFont(ofSize: size, weight: uiWeight(weight))
    }
    let descriptor = named.fontDescriptor.addingAttributes([
      .traits: [UIFontDescriptor.TraitKey.weight: uiWeight(weight)],
    ])
    return UIFont(descriptor: descriptor, size: size)
  }

  private static func uiWeight(_ weight: Int) -> UIFont.Weight {
    switch weight {
    case ..<150: .ultraLight
    case ..<250: .thin
    case ..<350: .light
    case ..<450: .regular
    case ..<550: .medium
    case ..<650: .semibold
    case ..<750: .bold
    case ..<850: .heavy
    default: .black
    }
  }

  private static func attributedText(_ node: MarkerViewNodeRecord, font: UIFont) -> NSAttributedString {
    NSAttributedString(string: node.text, attributes: [
      .font: font,
      .foregroundColor: color(node.color),
      .kern: node.letterSpacing,
    ])
  }

  private static func color(_ argb: Double) -> UIColor { uiColor(fromARGB: argb) }
}

/// ARGB from JS, as produced by `processColor`.
func uiColor(fromARGB value: Double) -> UIColor {
  let argb = UInt32(truncatingIfNeeded: Int64(value))
  return UIColor(
    red: CGFloat((argb >> 16) & 0xff) / 255,
    green: CGFloat((argb >> 8) & 0xff) / 255,
    blue: CGFloat(argb & 0xff) / 255,
    alpha: CGFloat((argb >> 24) & 0xff) / 255)
}
