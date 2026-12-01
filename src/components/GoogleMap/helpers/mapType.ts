import type { MapType } from '../../../types';
import { isDev } from './dev';

const MAP_TYPES: readonly string[] = [
  'normal',
  'satellite',
  'hybrid',
  'terrain',
] satisfies MapType[];

/**
 * An unknown map type leaves the map as it was: Android logs a conversion error to logcat, iOS
 * drops it without a word (Expo swallows prop errors there), web shows a road map. So say it in
 * development, where it gets seen.
 */
export function warnIfUnknownMapType(mapType: string | undefined) {
  if (isDev() && mapType != null && !MAP_TYPES.includes(mapType)) {
    console.warn(
      `react-native-google-maps: unknown mapType ${JSON.stringify(mapType)}; use one of ${MAP_TYPES.join(', ')}.`
    );
  }
}
