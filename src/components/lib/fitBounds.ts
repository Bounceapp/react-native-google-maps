import type { EdgeInsets, LatLng } from '../../types';

const TILE_SIZE = 256;
const MAX_LATITUDE = 85.05112878;
const ZERO: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

export type FitInput = {
  coordinates: LatLng[];
  /** Map view size in dp/pt/CSS px. */
  size: { width: number; height: number };
  /** Extra space to keep clear around the coordinates for this call. */
  insets?: EdgeInsets;
  /** The map's `padding` prop. */
  mapPadding?: EdgeInsets;
  /**
   * Native SDKs already centre the camera inside their padding, so only the per-call insets shift
   * the centre. The JS API has no padding, so there both shift it.
   */
  sdkAppliesPadding: boolean;
  minZoom?: number;
  maxZoom?: number;
};

/**
 * The camera that fits `coordinates` inside the map minus padding and insets. The SDKs'
 * own bounds helpers only take one uniform padding value, so we compute it ourselves in Web
 * Mercator, where all three SDKs agree on 256-unit tiles.
 */
export function fitBounds(input: FitInput): { center: LatLng; zoom: number } | null {
  const { coordinates, size, sdkAppliesPadding } = input;
  if (coordinates.length === 0) return null;
  const insets = input.insets ?? ZERO;
  const padding = input.mapPadding ?? ZERO;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of coordinates) {
    const x = worldX(c.longitude);
    const y = worldY(c.latitude);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const width = Math.max(1, size.width - padding.left - padding.right - insets.left - insets.right);
  const height = Math.max(
    1,
    size.height - padding.top - padding.bottom - insets.top - insets.bottom
  );

  const zoomX = Math.log2(width / (TILE_SIZE * (maxX - minX)));
  const zoomY = Math.log2(height / (TILE_SIZE * (maxY - minY)));
  const maxZoom = input.maxZoom ?? 21;
  const minZoom = input.minZoom ?? 0;
  const zoom = clamp(Math.min(zoomX, zoomY), minZoom, maxZoom);

  // The fitted area's centre, relative to where the SDK puts the camera target.
  const offset = sdkAppliesPadding ? insets : sum(insets, padding);
  const dx = (offset.left - offset.right) / 2;
  const dy = (offset.top - offset.bottom) / 2;
  const worldSize = TILE_SIZE * 2 ** zoom;

  return {
    center: {
      latitude: latitude((minY + maxY) / 2 - dy / worldSize),
      longitude: longitude((minX + maxX) / 2 - dx / worldSize),
    },
    zoom,
  };
}

/** 0 at the antimeridian west, 1 at the antimeridian east. */
export function worldX(lng: number): number {
  return (lng + 180) / 360;
}

/** 0 at the northern Mercator limit, 1 at the southern one. */
export function worldY(lat: number): number {
  const sin = Math.sin((clamp(lat, -MAX_LATITUDE, MAX_LATITUDE) * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

function longitude(x: number): number {
  return x * 360 - 180;
}

function latitude(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sum(a: EdgeInsets, b: EdgeInsets): EdgeInsets {
  return {
    top: a.top + b.top,
    right: a.right + b.right,
    bottom: a.bottom + b.bottom,
    left: a.left + b.left,
  };
}
