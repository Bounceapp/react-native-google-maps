import ImageIO
import UIKit

/// Loads marker icons once per (uri, size) for the whole process and shares the resulting
/// image between markers and maps.
@MainActor
final class IconLoader {
  static let shared = IconLoader()

  private let cache = NSCache<NSString, UIImage>()
  private var waiting: [String: [(UIImage?) -> Void]] = [:]

  private init() {
    cache.countLimit = 64
    // Costs are bitmap bytes, so a few large icons can't hold more than this between them.
    cache.totalCostLimit = 32 * 1024 * 1024
  }

  func cached(_ icon: IconRecord) -> UIImage? {
    cache.object(forKey: icon.key as NSString)
  }

  /// Calls `completion` on the main thread with the image, rendered for `displayScale`, or nil
  /// if it can't be loaded.
  func load(_ icon: IconRecord, displayScale: CGFloat, completion: @escaping (UIImage?) -> Void) {
    let key = icon.key
    if let image = cache.object(forKey: key as NSString) { return completion(image) }
    if waiting[key] != nil { waiting[key]!.append(completion); return }
    waiting[key] = [completion]

    let uri = icon.uri
    let width = icon.width
    let height = icon.height
    let scale = icon.scale

    Task.detached(priority: .userInitiated) {
      let image = (try? await Self.fetch(uri)).flatMap {
        Self.render($0, width: width, height: height, sourceScale: scale, displayScale: displayScale)
      }
      await MainActor.run {
        if let image { self.store(image, key: key) }
        self.waiting.removeValue(forKey: key)?.forEach { $0(image) }
      }
    }
  }

  /// The iconView with this `key` (`MarkerRecord.lookKey`): cached, or drawn now if its images
  /// are. Drawing is cheap; loading images is what has to wait.
  func readyView(_ nodes: [MarkerViewNodeRecord], key: String, displayScale: CGFloat) -> UIImage? {
    if let image = cache.object(forKey: key as NSString) { return image }
    var images: [Int: UIImage] = [:]
    for (index, node) in nodes.enumerated() where node.type == .image {
      guard let icon = node.image, let image = cached(icon) else { return nil }
      images[index] = image
    }
    guard let image = MarkerViewRenderer.render(nodes, images: images, displayScale: displayScale) else { return nil }
    store(image, key: key)
    return image
  }

  /// Loads the view's images, then draws it. nil, like an icon, if any image can't be loaded.
  func loadView(_ nodes: [MarkerViewNodeRecord], key: String, displayScale: CGFloat, completion: @escaping (UIImage?) -> Void) {
    if let image = cache.object(forKey: key as NSString) { return completion(image) }
    if waiting[key] != nil { waiting[key]!.append(completion); return }
    waiting[key] = [completion]

    let finish = { (image: UIImage?) in
      if let image { self.store(image, key: key) }
      self.waiting.removeValue(forKey: key)?.forEach { $0(image) }
    }
    let imageNodes = nodes.indices.filter { nodes[$0].type == .image }
    // An image whose source JS couldn't resolve fails the view, as an unresolvable icon would.
    let icons = imageNodes.compactMap { i in nodes[i].image.map { (i, $0) } }
    guard icons.count == imageNodes.count else { return finish(nil) }

    var images: [Int: UIImage] = [:]
    var remaining = icons.count
    var failed = false
    let draw = { finish(failed ? nil : MarkerViewRenderer.render(nodes, images: images, displayScale: displayScale)) }
    guard remaining > 0 else { return draw() }
    for (index, icon) in icons {
      load(icon, displayScale: displayScale) { image in
        if let image { images[index] = image } else { failed = true }
        remaining -= 1
        if remaining == 0 { draw() }
      }
    }
  }

  /// Costs are bitmap bytes (see init).
  private func store(_ image: UIImage, key: String) {
    let bytes = image.cgImage.map { $0.bytesPerRow * $0.height } ?? 0
    cache.setObject(image, forKey: key as NSString, cost: bytes)
  }

  private nonisolated static func fetch(_ uri: String) async throws -> Data? {
    if uri.hasPrefix("data:"), let comma = uri.firstIndex(of: ",") {
      return Data(base64Encoded: String(uri[uri.index(after: comma)...]))
    }
    guard let url = uri.hasPrefix("/") ? URL(fileURLWithPath: uri) : URL(string: uri) else { return nil }
    if url.isFileURL { return try Data(contentsOf: url) }
    let (data, _) = try await URLSession.shared.data(from: url)
    return data
  }

  /// Decodes straight to the icon's size: ImageIO subsamples while it decodes, so a large source
  /// never costs its full bitmap (`UIImage(data:)` would decode all of it, then scale).
  private nonisolated static func render(
    _ data: Data, width: Double, height: Double, sourceScale: Double, displayScale: CGFloat
  ) -> UIImage? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let pixelWidth = properties[kCGImagePropertyPixelWidth] as? Double,
      let pixelHeight = properties[kCGImagePropertyPixelHeight] as? Double
    else { return nil }
    // The properties are the stored pixels; an EXIF rotation of 90° swaps the sides on screen.
    let rotated = (properties[kCGImagePropertyOrientation] as? UInt32 ?? 1) >= 5
    let sourceScale = max(sourceScale, 1)
    let size = iconPointSize(
      imageSize: CGSize(width: (rotated ? pixelHeight : pixelWidth) / sourceScale, height: (rotated ? pixelWidth : pixelHeight) / sourceScale),
      width: width, height: height)
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: Int((max(size.width, size.height) * displayScale).rounded(.up)),
    ]
    guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
    let image = UIImage(cgImage: cgImage, scale: displayScale, orientation: .up)
    // The thumbnail keeps the aspect ratio and never grows: a requested size that differs is
    // drawn to exactly, as Android and web do.
    if abs(image.size.width - size.width) < 0.5, abs(image.size.height - size.height) < 0.5 { return image }
    let format = UIGraphicsImageRendererFormat()
    format.scale = displayScale
    return UIGraphicsImageRenderer(size: size, format: format).image { _ in
      image.draw(in: CGRect(origin: .zero, size: size))
    }
  }
}
