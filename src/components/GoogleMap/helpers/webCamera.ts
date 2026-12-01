/// <reference types="google.maps" />
// The camera on web: Maps JS only moves it instantly and has no padding, so the hook animates and
// pads it with these.
import type { Bounds, Camera, EdgeInsets, LatLng } from '../../../types';
import type { CameraEvent } from '../types';
import { isZeroInsets, unpadCenter } from './fitBounds';
import { unmountedError } from './ready';

/**
 * The JS API only moves the camera instantly, so animate it ourselves: interpolate centre (in
 * world coordinates), zoom, heading and tilt each frame and hand them to moveCamera. Resolves
 * with whether the camera moved at all, early if a later move has replaced it; rejects, like
 * native, if the map unmounts meanwhile.
 */
export function animateCamera(
  map: google.maps.Map,
  target: Partial<Camera>,
  duration: number,
  unmounted: () => boolean,
  replaced: () => boolean
): Promise<boolean> {
  const from = readView(map);
  const to: Required<Camera> = {
    center: target.center ?? from.center,
    zoom: target.zoom ?? from.zoom,
    bearing: target.bearing ?? from.bearing,
    tilt: target.tilt ?? from.tilt,
  };
  if (isSameCamera(from, to)) return Promise.resolve(false);

  const apply = (c: Required<Camera>) =>
    map.moveCamera({ center: toGoogle(c.center), zoom: c.zoom, heading: c.bearing, tilt: c.tilt });

  if (duration <= 0 || typeof requestAnimationFrame === 'undefined') {
    apply(to);
    return Promise.resolve(true);
  }
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const step = (now: number) => {
      if (unmounted()) return reject(unmountedError());
      // The later move has the camera now: stop without touching it.
      if (replaced()) return resolve(true);
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      apply({
        center: {
          latitude: from.center.latitude + (to.center.latitude - from.center.latitude) * e,
          // The short way round, across the antimeridian if need be (Maps JS wraps the result).
          longitude:
            from.center.longitude + shortestTurn(from.center.longitude, to.center.longitude) * e,
        },
        zoom: from.zoom + (to.zoom - from.zoom) * e,
        bearing: from.bearing + shortestTurn(from.bearing, to.bearing) * e,
        tilt: from.tilt + (to.tilt - from.tilt) * e,
      });
      if (t < 1) requestAnimationFrame(step);
      else resolve(true);
    };
    requestAnimationFrame(step);
  });
}

function shortestTurn(from: number, to: number) {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/**
 * Whether a move from `a` to `b` would show nothing, with the tolerances iOS's `isSameCamera`
 * uses. Maps JS ignores a move of about 1e-14° and fires no idle, and padding a target read back
 * from the map leaves about that much float noise, so an exact comparison would wait for an idle
 * that never comes.
 */
function isSameCamera(a: Required<Camera>, b: Required<Camera>): boolean {
  return (
    Math.abs(a.center.latitude - b.center.latitude) < 1e-8 &&
    Math.abs(shortestTurn(a.center.longitude, b.center.longitude)) < 1e-8 &&
    Math.abs(a.zoom - b.zoom) < 1e-4 &&
    Math.abs(shortestTurn(a.bearing, b.bearing)) < 1e-4 &&
    Math.abs(a.tilt - b.tilt) < 1e-4
  );
}

/** The camera as Maps JS has it, centred on the middle of the whole view. */
function readView(map: google.maps.Map): Required<Camera> {
  return {
    center: fromGoogle(map.getCenter()!),
    zoom: map.getZoom() ?? 0,
    bearing: map.getHeading() ?? 0,
    tilt: map.getTilt() ?? 0,
  };
}

/**
 * The camera as native reports it: its target is the point in the middle of the view minus the
 * map's `padding` prop, so passing it back to `animateCamera` doesn't move the map.
 */
export function readCamera(map: google.maps.Map, padding: EdgeInsets): Required<Camera> {
  const view = readView(map);
  if (isZeroInsets(padding)) return view;
  const bearing = shownBearing(map, view.bearing);
  return { ...view, center: unpadCenter(view.center, view.zoom, bearing, padding) };
}

/** A raster map can't rotate: it ignores the heading and stays north-up. */
export function shownBearing(map: google.maps.Map, bearing: number): number {
  return map.getRenderingType() === google.maps.RenderingType.RASTER ? 0 : bearing;
}

export function readBounds(map: google.maps.Map): Bounds | undefined {
  const bounds = map.getBounds();
  if (!bounds) return undefined;
  return {
    northEast: fromGoogle(bounds.getNorthEast()),
    southWest: fromGoogle(bounds.getSouthWest()),
  };
}

// A hidden screen lays the map out at 0×0.
export function hasSize(el: HTMLElement | null): boolean {
  return !!(el?.clientWidth && el.clientHeight);
}

// False for a map in a 0×0 container, whose bounds are a single point.
export function coversArea(map: google.maps.Map): boolean {
  const bounds = readBounds(map);
  if (!bounds) return false;
  const { northEast: ne, southWest: sw } = bounds;
  return ne.latitude !== sw.latitude && ne.longitude !== sw.longitude;
}

export function cameraEvent(
  map: google.maps.Map,
  padding: EdgeInsets,
  gesture: boolean
): CameraEvent | undefined {
  const bounds = readBounds(map);
  if (!bounds || !map.getCenter()) return undefined;
  return { camera: readCamera(map, padding), bounds, gesture };
}

export function toGoogle(c: { latitude: number; longitude: number }): google.maps.LatLngLiteral {
  return { lat: c.latitude, lng: c.longitude };
}

export function fromGoogle(c: google.maps.LatLng): LatLng {
  return { latitude: c.lat(), longitude: c.lng() };
}
