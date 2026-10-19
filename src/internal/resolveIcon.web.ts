import type { ImageSourcePropType } from 'react-native';
// @ts-expect-error untyped internal module; the registry Metro and webpack use for require()d images on web
import { getAssetByID } from 'react-native-web/dist/modules/AssetRegistry';

import type { WireIcon } from './wire';

type RegisteredAsset = {
  httpServerLocation: string;
  name: string;
  type: string;
  width?: number;
  height?: number;
  scales: number[];
};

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

  const first = Array.isArray(source) ? source[0] : source;
  const uri = typeof first === 'string' ? first : first?.uri;
  if (!uri) return null;
  const intrinsic = typeof first === 'object' ? first : undefined;
  return {
    uri,
    width: size?.width ?? intrinsic?.width ?? 0,
    height: size?.height ?? intrinsic?.height ?? 0,
    scale: intrinsic?.scale ?? 1,
  };
}

function pickScale(scales: number[]): number {
  const ratio = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  return scales.find((s) => s >= ratio) ?? scales[scales.length - 1] ?? 1;
}
