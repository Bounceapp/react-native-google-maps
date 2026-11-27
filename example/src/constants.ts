import { Platform } from 'react-native';

/** Web only; native apps read their keys from the manifest / Info.plist. */
export const WEB_MAP = {
  apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_API_KEY,
  mapId: Platform.OS === 'web' ? process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_MAP_ID : undefined,
};

/** Puts the middle of an icon on its coordinate. */
export const CENTER_ANCHOR = { x: 0.5, y: 0.5 };
