import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Keys come from the environment (see .env.example) so they never land in the repo.
 *
 * Android links react-native-google-maps and react-native-maps side by side. iOS can't: react-native-maps'
 * Google variant depends on the `GoogleMaps` CocoaPod (last published at 10.15) and react-native-google-maps
 * vendors 11.x, so each iOS build is one flavour, chosen with BENCH_IOS_LIB:
 *
 *   react-native-google-maps (default)  react-native-google-maps; react-native-maps stays linked as its Apple Maps default, unused
 *   rn-maps             react-native-maps with Google Maps; react-native-google-maps is left out of the pods
 *
 * The flavours have different bundle ids so both can be installed at once.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const iosLib = process.env.BENCH_IOS_LIB === 'rn-maps' ? 'rn-maps' : 'react-native-google-maps';
  const iosKey = process.env.GOOGLE_MAPS_IOS_API_KEY;
  const bundleIdentifier =
    process.env.BENCH_IOS_BUNDLE_ID ??
    (iosLib === 'rn-maps' ? `${config.ios?.bundleIdentifier}.rnmaps` : config.ios?.bundleIdentifier);
  const iosPlugins: [string, unknown][] =
    iosLib === 'rn-maps'
      ? [
          // Adds `pod 'react-native-maps/Google'`, the Info.plist key and GMSServices init.
          ['react-native-maps', { iosGoogleMapsApiKey: iosKey }],
          ['./plugins/withoutExpoModules', { exclude: ['react-native-google-maps'] }],
        ]
      : [];

  return {
    ...(config as ExpoConfig),
    // `name` stays the same so both flavours share one Xcode project; only the label differs.
    plugins: [
      ...(config.plugins ?? []),
      // The key react-native-google-maps reads (see the plugin for why not `ios.infoPlist` or `ios.config`).
      ['./plugins/withGMSApiKey', { apiKey: iosKey }],
      ...iosPlugins,
    ],
    ios: {
      ...config.ios,
      bundleIdentifier,
      infoPlist: {
        ...config.ios?.infoPlist,
        CFBundleDisplayName: iosLib === 'rn-maps' ? 'bench rn-maps' : 'bench react-native-google-maps',
      },
    },
    android: {
      ...config.android,
      package: process.env.BENCH_ANDROID_PACKAGE ?? config.android?.package,
      config: {
        ...config.android?.config,
        googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY },
      },
    },
  };
};
