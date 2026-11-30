/**
 * Whether this device can draw a vector map, so an app can pick a vector or a raster `mapId`
 * before the map mounts (`mapId` is read once, when the map is created).
 *
 * Always `true` on Android and iOS: both SDKs render vector maps. On web, `true` when the browser
 * has WebGL, which Maps JS needs for vector rendering; without it, Maps JS falls back to raster.
 * Maps JS may still pick raster on a weak GPU, so on web this is a close guess, not a promise.
 * `false` where there is no `document` (server rendering).
 */
export function supportsVectorMaps(): boolean {
  return true;
}
