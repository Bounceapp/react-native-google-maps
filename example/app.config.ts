import type { ConfigContext, ExpoConfig } from 'expo/config';

// Keys come from the environment (see .env.example) so they never land in the repo.
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  ios: {
    ...config.ios,
    // Restricted keys only work under the bundle id / package they were issued for.
    bundleIdentifier: process.env.EXAMPLE_IOS_BUNDLE_ID ?? config.ios?.bundleIdentifier,
    config: { ...config.ios?.config, googleMapsApiKey: process.env.GOOGLE_MAPS_IOS_API_KEY },
  },
  android: {
    ...config.android,
    package: process.env.EXAMPLE_ANDROID_PACKAGE ?? config.android?.package,
    config: {
      ...config.android?.config,
      googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY },
    },
  },
  extra: {
    ...config.extra,
    googleMapsWebApiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY,
  },
});
