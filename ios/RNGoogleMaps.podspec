require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# Google publishes the Maps SDK for iOS only through Swift Package Manager since 11.0 (CocoaPods
# stopped at 10.15). The package is a single prebuilt xcframework plus a resources bundle, so the
# podspec vendors those two files itself; scripts/fetch-googlemaps.sh downloads them into
# ios/GoogleMaps/ at `pod install`. Bump the version and checksum together, from
# https://github.com/googlemaps/ios-maps-sdk/blob/main/Package.swift.
google_maps_version = '11.2.0'
google_maps_sha256 = '3678d0581cfbdf4dc84546bc55b11defb21ba517656a0fb1cd845d68d01ea4f3'

# An app holds one Maps SDK. One that links another library on the `GoogleMaps` CocoaPod
# (react-native-maps does) sets that pod's version through the config plugin (app.plugin.js),
# which writes it to Podfile.properties.json, and we depend on the same pod instead of vendoring.
podfile_properties = JSON.parse(File.read(File.join(Pod::Config.instance.installation_root, 'Podfile.properties.json'))) rescue {}
google_maps_pod_version = podfile_properties['rnGoogleMaps.googleMapsPodVersion']

Pod::Spec.new do |s|
  s.name           = 'RNGoogleMaps'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author']
  s.homepage       = package['homepage']
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: 'https://github.com/Bounceapp/react-native-google-maps.git', tag: "v#{s.version}" }
  s.static_framework = true
  # Swift 6 language mode: complete data-race checking at compile time. Keep it there.
  s.swift_version  = '6.0'

  s.dependency 'ExpoModulesCore'

  if google_maps_pod_version
    s.dependency 'GoogleMaps', google_maps_pod_version
  else
    s.prepare_command = "sh scripts/fetch-googlemaps.sh #{google_maps_version} #{google_maps_sha256}"
    s.vendored_frameworks = 'GoogleMaps/GoogleMaps.xcframework'
    s.resource_bundles = { 'GoogleMapsResources' => ['GoogleMaps/GoogleMaps.bundle'] }
    s.preserve_paths = 'GoogleMaps/**', 'scripts/**'
    # What the SDK's own Package.swift links.
    s.libraries  = 'c++', 'z'
    s.frameworks = 'Accelerate', 'Contacts', 'CoreData', 'CoreGraphics', 'CoreImage', 'CoreLocation',
                   'CoreTelephony', 'CoreText', 'GLKit', 'ImageIO', 'Metal', 'OpenGLES', 'QuartzCore',
                   'Security', 'SystemConfiguration', 'UIKit', 'MetricKit'
  end

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "*.{h,m,mm,swift}"
  s.exclude_files = "Package.swift", "Tests/**"
end
