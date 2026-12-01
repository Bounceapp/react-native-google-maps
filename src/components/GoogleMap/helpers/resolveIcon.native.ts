import { Image, type ImageSourcePropType } from 'react-native';

import type { WireIcon } from './wire';

export function resolveIcon(
  source: ImageSourcePropType | undefined,
  size: { width: number; height: number } | undefined
): WireIcon | null {
  if (source == null) return null;
  const resolved = Image.resolveAssetSource(source);
  if (!resolved?.uri) return null;
  return {
    uri: resolved.uri,
    width: size?.width ?? resolved.width ?? 0,
    height: size?.height ?? resolved.height ?? 0,
    scale: resolved.scale ?? 1,
  };
}
