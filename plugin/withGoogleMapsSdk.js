const { withGradleProperties, withPodfileProperties } = require('expo/config-plugins');

// Keys the native build files read: android/build.gradle reads the Gradle property,
// ios/RNGoogleMaps.podspec reads Podfile.properties.json. Keep the names in sync with them.
const GRADLE_KEY = 'rnGoogleMaps.playServicesMapsVersion';
const PODFILE_KEY = 'rnGoogleMaps.googleMapsPodVersion';

/**
 * Picks the Google Maps SDK version, for an app that links another library on the same SDK (an
 * app holds one copy of it). Without options the library keeps its defaults: play-services-maps
 * 20.1.0 on Android and the vendored GoogleMaps 11.2.0 xcframework on iOS.
 *
 * - `android.playServicesMapsVersion`: the `com.google.android.gms:play-services-maps` version.
 * - `ios.googleMapsPodVersion`: depend on the `GoogleMaps` CocoaPod at this version (Google
 *   published it up to 10.15) instead of vendoring the SDK.
 *
 * Unset options remove the key, so dropping an option and re-running prebuild restores the default.
 */
const withGoogleMapsSdk = (config, options = {}) => {
  // A misspelled or flat option would otherwise keep the default SDKs, and the app would link two.
  checkKeys('', options, ['android', 'ios']);
  checkKeys('android.', options.android ?? {}, ['playServicesMapsVersion']);
  checkKeys('ios.', options.ios ?? {}, ['googleMapsPodVersion']);
  const android = options.android?.playServicesMapsVersion;
  const ios = options.ios?.googleMapsPodVersion;
  validate('android.playServicesMapsVersion', android);
  validate('ios.googleMapsPodVersion', ios);

  config = withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter(
      (item) => !(item.type === 'property' && item.key === GRADLE_KEY)
    );
    if (android) c.modResults.push({ type: 'property', key: GRADLE_KEY, value: android });
    return c;
  });
  return withPodfileProperties(config, (c) => {
    delete c.modResults[PODFILE_KEY];
    if (ios) c.modResults[PODFILE_KEY] = ios;
    return c;
  });
};

function checkKeys(prefix, object, known) {
  const unknown = Object.keys(object).filter((key) => !known.includes(key));
  if (unknown.length > 0) {
    throw new Error(
      `@bounceapp/react-native-google-maps: unknown option ${unknown.map((key) => prefix + key).join(', ')}; expected ${known.map((key) => prefix + key).join(', ')}`
    );
  }
}

function validate(name, value) {
  if (value !== undefined && (typeof value !== 'string' || !/^\d+(\.\d+)*$/.test(value))) {
    throw new Error(
      `@bounceapp/react-native-google-maps: ${name} must be a version string such as "19.1.0", got ${JSON.stringify(value)}`
    );
  }
}

module.exports = withGoogleMapsSdk;
module.exports.GRADLE_KEY = GRADLE_KEY;
module.exports.PODFILE_KEY = PODFILE_KEY;
