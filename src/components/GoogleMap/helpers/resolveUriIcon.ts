import type { ImageSourcePropType, ImageURISource } from 'react-native';

import type { WireIcon } from './wire';

/**
 * A `{ uri }` source (or the first of an array), a URL string, which is what most web bundlers
 * other than Metro give for an imported image, or Next.js's `{ src, width, height }`. Null for a
 * `require()`d asset number, which only a bundler's asset registry can resolve.
 */
export function resolveUriIcon(
  source: ImageSourcePropType,
  size: { width: number; height: number } | undefined
): WireIcon | null {
  const first = Array.isArray(source) ? source[0] : source;
  // Next.js's StaticImageData type-checks as an ImageURISource: its width and height overlap.
  const intrinsic =
    typeof first === 'object' ? (first as ImageURISource & { src?: unknown }) : undefined;
  const src = typeof intrinsic?.src === 'string' ? intrinsic.src : undefined;
  const uri = typeof first === 'string' ? first : (intrinsic?.uri ?? src);
  if (!uri) return null;
  return {
    uri,
    width: size?.width ?? intrinsic?.width ?? 0,
    height: size?.height ?? intrinsic?.height ?? 0,
    scale: intrinsic?.scale ?? 1,
  };
}
