// swift-tools-version: 5.9
// Unit tests for the SDK-free parts of the iOS implementation. Run with `swift test` in ios/.
// The library itself ships through CocoaPods (RNGoogleMaps.podspec); this package is test-only.
import PackageDescription

let package = Package(
  name: "RNGoogleMapsCore",
  platforms: [.macOS(.v13)],
  targets: [
    // GoogleMaps/ holds the SDK the podspec downloads; its .lproj folders would otherwise count
    // as localized resources of this package.
    .target(
      name: "RNGoogleMaps", path: ".", exclude: ["GoogleMaps", "scripts"],
      sources: ["FeatureLayer.swift", "Geometry.swift"]),
    .testTarget(name: "RNGoogleMapsTests", dependencies: ["RNGoogleMaps"], path: "Tests"),
  ]
)
