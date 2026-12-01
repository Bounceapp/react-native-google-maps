import type { ImageSourcePropType } from 'react-native';

import { resolveUriIcon } from './resolveUriIcon';
import type { WireIcon } from './wire';

/** React DOM, without react-native-web: `{ uri }` sources and URL strings. */
export function resolveIcon(
  source: ImageSourcePropType | undefined,
  size: { width: number; height: number } | undefined
): WireIcon | null {
  if (source == null) return null;
  return resolveUriIcon(source, size);
}
