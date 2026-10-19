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
  }

  func cached(_ icon: IconRecord) -> UIImage? {
    cache.object(forKey: icon.key as NSString)
  }

  /// Calls `completion` on the main thread with the image, or nil if it can't be loaded.
  func load(_ icon: IconRecord, completion: @escaping (UIImage?) -> Void) {
    let key = icon.key
    if let image = cache.object(forKey: key as NSString) { return completion(image) }
    if waiting[key] != nil { waiting[key]!.append(completion); return }
    waiting[key] = [completion]

    let uri = icon.uri
    let width = icon.width
    let height = icon.height
    let scale = icon.scale
    let screenScale = UIScreen.main.scale

    Task.detached(priority: .userInitiated) {
      let image = (try? await Self.fetch(uri)).flatMap {
        Self.render($0, width: width, height: height, sourceScale: scale, screenScale: screenScale)
      }
      await MainActor.run {
        if let image { self.cache.setObject(image, forKey: key as NSString) }
        self.waiting.removeValue(forKey: key)?.forEach { $0(image) }
      }
    }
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

  private nonisolated static func render(
    _ data: Data, width: Double, height: Double, sourceScale: Double, screenScale: CGFloat
  ) -> UIImage? {
    guard let source = UIImage(data: data, scale: max(sourceScale, 1)) else { return nil }
    let size = iconPointSize(
      imageSize: source.size, width: width, height: height)
    if size == source.size && source.scale == screenScale { return source }
    let format = UIGraphicsImageRendererFormat()
    format.scale = screenScale
    return UIGraphicsImageRenderer(size: size, format: format).image { _ in
      source.draw(in: CGRect(origin: .zero, size: size))
    }
  }
}
