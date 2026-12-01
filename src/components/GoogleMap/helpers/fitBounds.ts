import type { EdgeInsets, LatLng } from '../../../types';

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
};

/** Maps JS clamps any zoom to 0–22. */
const WEB_MAX_ZOOM = 22;

/**
 * The zoom that fits `coordinates` inside the map minus padding and insets, and the centre of
 * their bounds. The SDKs' own bounds helpers only take one uniform padding value, so we compute it
 * ourselves in Web Mercator, where all three SDKs agree on 256-unit tiles. The centre is not
 * shifted, nor the zoom clamped: the caller moves with the insets as padding, which clamps the
 * zoom to the map's limits and zoom props, then shifts the centre at that zoom.
 */
export function fitBounds(input: FitInput): { center: LatLng; zoom: number } | null {
  const { coordinates, size } = input;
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
  // A single point fits at any zoom (log2 of infinity): cap it at the highest any SDK shows.
  const zoom = Math.min(zoomX, zoomY, WEB_MAX_ZOOM);
  return {
    center: { latitude: latitude((minY + maxY) / 2), longitude: longitude((minX + maxX) / 2) },
    zoom,
  };
}

/**
 * `zoom` as Maps JS will show it: within the map's `minZoom`/`maxZoom` props and its own 0–22.
 * Padding maths must use this zoom, not the requested one, or the shift is the wrong size.
 */
export function clampWebZoom(zoom: number, minZoom = 0, maxZoom = WEB_MAX_ZOOM): number {
  return clamp(zoom, Math.max(minZoom, 0), Math.min(maxZoom, WEB_MAX_ZOOM));
}

export function toInsets(padding: number | EdgeInsets | undefined): EdgeInsets {
  if (typeof padding === 'number')
    return { top: padding, right: padding, bottom: padding, left: padding };
  return padding ?? ZERO;
}

/**
 * The camera target that puts `center` in the middle of the area left once `insets` are taken off
 * each edge of the view, for a camera at `zoom` and `bearing`. Exact for an untilted map. Web only:
 * native does the same in `padCenter` (CameraPadding.kt, Geometry.swift).
 */
export function padCenter(
  center: LatLng,
  zoom: number,
  bearing: number,
  insets: EdgeInsets
): LatLng {
  const x = worldX(center.longitude);
  const y = worldY(center.latitude);
  const sx = (insets.left - insets.right) / 2;
  const sy = (insets.top - insets.bottom) / 2;
  const theta = (bearing * Math.PI) / 180;
  const wx = sx * Math.cos(theta) - sy * Math.sin(theta);
  const wy = sx * Math.sin(theta) + sy * Math.cos(theta);
  const worldSize = TILE_SIZE * 2 ** zoom;
  return {
    latitude: latitude(y - wy / worldSize),
    longitude: longitude(x - wx / worldSize),
  };
}

/** The inverse of `padCenter`: the point in the middle of the padded area of a view centred on `center`. */
export function unpadCenter(
  center: LatLng,
  zoom: number,
  bearing: number,
  insets: EdgeInsets
): LatLng {
  const { top, right, bottom, left } = insets;
  return padCenter(center, zoom, bearing, {
    top: -top,
    right: -right,
    bottom: -bottom,
    left: -left,
  });
}

export function isZeroInsets(insets: EdgeInsets): boolean {
  return !insets.top && !insets.right && !insets.bottom && !insets.left;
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

/** Wrapped to [-180, 180), as Android's `LatLng` does: a shift can cross the antimeridian. */
function longitude(x: number): number {
  return ((((x * 360) % 360) + 360) % 360) - 180;
}

/** Within the Mercator limits, which no SDK shows past: a shift can go beyond a pole. */
function latitude(y: number): number {
  const degrees = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
  return clamp(degrees, -MAX_LATITUDE, MAX_LATITUDE);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function addInsets(a: EdgeInsets, b: EdgeInsets): EdgeInsets {
  return {
    top: a.top + b.top,
    right: a.right + b.right,
    bottom: a.bottom + b.bottom,
    left: a.left + b.left,
  };
}
