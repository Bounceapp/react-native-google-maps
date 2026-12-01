import type { ImageSourcePropType } from 'react-native';

import type { WireIcon } from './wire';

/**
 * A `{ uri }` source (or the first of an array), or a URL string, which is what web bundlers other
 * than Metro give for an imported image. Null for a `require()`d asset number, which only a
 * bundler's asset registry can resolve.
 */
export function resolveUriIcon(
  source: ImageSourcePropType,
  size: { width: number; height: number } | undefined
): WireIcon | null {
  const first = Array.isArray(source) ? source[0] : source;
  const intrinsic = typeof first === 'object' ? first : undefined;
  const uri = typeof first === 'string' ? first : intrinsic?.uri;
  if (!uri) return null;
  return {
    uri,
    width: size?.width ?? intrinsic?.width ?? 0,
    height: size?.height ?? intrinsic?.height ?? 0,
    scale: intrinsic?.scale ?? 1,
  };
}
