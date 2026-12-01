import type { ImageSourcePropType } from 'react-native';
// @ts-expect-error untyped internal module; the registry Metro uses for require()d images on web
import { getAssetByID } from 'react-native-web/dist/modules/AssetRegistry';

import { resolveUriIcon } from './resolveUriIcon';
import type { WireIcon } from './wire';

type RegisteredAsset = {
  httpServerLocation: string;
  name: string;
  type: string;
  width?: number;
  height?: number;
  scales: number[];
};

/** react-native-web: `require()`d assets come from the registry Metro fills, the rest as on React DOM. */
export function resolveIcon(
  source: ImageSourcePropType | undefined,
  size: { width: number; height: number } | undefined
): WireIcon | null {
  if (source == null) return null;

  if (typeof source === 'number') {
    const asset: RegisteredAsset | undefined = getAssetByID(source);
    if (!asset) return null;
    const scale = pickScale(asset.scales);
    const suffix = scale === 1 ? '' : `@${scale}x`;
    return {
      uri: `${asset.httpServerLocation}/${asset.name}${suffix}.${asset.type}`,
      width: size?.width ?? asset.width ?? 0,
      height: size?.height ?? asset.height ?? 0,
      scale,
    };
  }

  return resolveUriIcon(source, size);
}

function pickScale(scales: number[]): number {
  const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  return scales.find((s) => s >= ratio) ?? scales[scales.length - 1] ?? 1;
}
