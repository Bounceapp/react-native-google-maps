#!/bin/sh
# Fetches the Google Maps SDK for iOS that RNGoogleMaps.podspec vendors.
#
# Google stopped publishing the SDK to CocoaPods at 10.15; from 11.0 the only distribution is the
# xcframework behind their Swift package, plus a resources bundle kept in that package's git repo.
# This downloads the same two artifacts into ios/GoogleMaps/ (gitignored). It is idempotent: a
# VERSION file that matches skips everything, so `pod install` stays fast and works offline once
# the files are there.
#
# Usage: fetch-googlemaps.sh <version> <sha256 of the xcframework zip>
set -eu

VERSION="$1"
SHA256="$2"
DIR="$(cd "$(dirname "$0")/.." && pwd)/GoogleMaps"

if [ "$(cat "$DIR/VERSION" 2>/dev/null)" = "$VERSION" ]; then
  exit 0
fi

mkdir -p "$DIR"
ZIP="$DIR/GoogleMaps-$VERSION.zip"
TAR="$DIR/GoogleMaps-$VERSION-resources.tar.gz"
TMP="$DIR/tmp"
rm -rf "$TMP" "$DIR/GoogleMaps.xcframework" "$DIR/GoogleMaps.bundle" "$DIR/VERSION"
mkdir -p "$TMP"

verify() { echo "$SHA256  $1" | shasum -a 256 -c --status 2>/dev/null; }

if ! verify "$ZIP"; then
  echo "react-native-google-maps: downloading Google Maps SDK for iOS $VERSION"
  curl -fL --retry 3 -o "$ZIP" "https://dl.google.com/geosdk/swiftpm/$VERSION/GoogleMaps_3p.xcframework.zip"
  if ! verify "$ZIP"; then
    echo "react-native-google-maps: checksum mismatch for $ZIP; update RNGoogleMaps.podspec if Google re-released $VERSION" >&2
    rm -f "$ZIP"
    exit 1
  fi
fi
unzip -q -o "$ZIP" -d "$TMP"
XCFRAMEWORK="$(find "$TMP" -maxdepth 3 -name GoogleMaps.xcframework | head -n 1)"
[ -n "$XCFRAMEWORK" ] || { echo "react-native-google-maps: no GoogleMaps.xcframework in $ZIP" >&2; exit 1; }
mv "$XCFRAMEWORK" "$DIR/GoogleMaps.xcframework"

# CocoaPods links static xcframework slices with -l<name>, which only finds lib<name>.a, but
# Google ships each slice as GoogleMaps.a. Rename them and point the manifest at the new name.
for slice in "$DIR/GoogleMaps.xcframework"/*/GoogleMaps.a; do
  mv "$slice" "$(dirname "$slice")/libGoogleMaps.a"
done
PLIST="$DIR/GoogleMaps.xcframework/Info.plist"
count="$(plutil -extract AvailableLibraries raw -o - "$PLIST")"
i=0
while [ "$i" -lt "$count" ]; do
  plutil -replace "AvailableLibraries.$i.LibraryPath" -string libGoogleMaps.a "$PLIST"
  i=$((i + 1))
done

# The resources bundle (strings, images, privacy manifest) is not in the zip. The Swift package
# copies it from the repo, so take it from the same tag. Only the tag pins it: GitHub doesn't
# promise byte-stable tarballs, so there is no checksum to check.
BUNDLE="$(find "$TMP" -maxdepth 4 -name GoogleMaps.bundle | head -n 1)"
if [ -z "$BUNDLE" ]; then
  if [ ! -s "$TAR" ]; then
    echo "react-native-google-maps: downloading Google Maps SDK for iOS $VERSION resources"
    curl -fL --retry 3 -o "$TAR" "https://github.com/googlemaps/ios-maps-sdk/archive/refs/tags/$VERSION.tar.gz"
  fi
  tar -xzf "$TAR" -C "$TMP" --strip-components 4 "ios-maps-sdk-$VERSION/Maps/Resources/GoogleMapsResources/GoogleMaps.bundle"
  BUNDLE="$TMP/GoogleMaps.bundle"
fi
mv "$BUNDLE" "$DIR/GoogleMaps.bundle"

rm -rf "$TMP"
echo "$VERSION" > "$DIR/VERSION"
