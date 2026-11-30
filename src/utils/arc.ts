import type { LatLng } from '../types';

const SEGMENTS = 48;
/** How far the middle of the arc is from the straight line, as a share of the line's length. */
const BEND = 0.2;

/**
 * A curve from `from` to `to`, bent to the right of the way it goes: a quadratic Bézier whose
 * control point is off the middle of the straight line. Not a road route, just a way to show that
 * two points are linked. Computed with longitude scaled by the cosine of the latitude, so the
 * curve keeps its shape away from the equator. Takes the short way across the antimeridian.
 */
export function arcCoordinates(from: LatLng, to: LatLng): LatLng[] {
  const scale = Math.cos((((from.latitude + to.latitude) / 2) * Math.PI) / 180);
  // Unwrap `to` so the two longitudes are at most 180° apart.
  const dLongitude = to.longitude - from.longitude;
  const toLongitude = from.longitude + dLongitude - 360 * Math.round(dLongitude / 360);
  const x0 = from.longitude * scale;
  const y0 = from.latitude;
  const x1 = toLongitude * scale;
  const y1 = to.latitude;
  // The middle, moved along the line's right-hand normal (dy, -dx).
  const cx = (x0 + x1) / 2 + (y1 - y0) * BEND;
  const cy = (y0 + y1) / 2 - (x1 - x0) * BEND;
  const points: LatLng[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    points.push({
      latitude: a * y0 + b * cy + c * y1,
      longitude: wrapLongitude((a * x0 + b * cx + c * x1) / scale),
    });
  }
  return points;
}

/** The same longitude, within [-180, 180). */
function wrapLongitude(longitude: number): number {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}
