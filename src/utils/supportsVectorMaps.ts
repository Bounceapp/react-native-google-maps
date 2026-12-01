/**
 * Whether this device can draw a vector map, so an app can pick a vector or a raster `mapId`
 * before the map mounts (`mapId` is read once, when the map is created).
 *
 * Always `true` on Android and iOS: both SDKs render vector maps. On web, `true` when the browser
 * passes the check Maps JS makes before drawing one: WebGL 2 without a major performance caveat, on
 * a GPU not on its blocklist (software renderers such as SwiftShader and llvmpipe, VMware's virtual
 * GPU). Otherwise, including with only WebGL 1, Maps JS falls back to raster. A few rare GPUs Maps
 * JS also blocks are left out, so on web this is a close guess, not a promise. `false` where there
 * is no `document` (server rendering): picking a `mapId` with it is fine, since the map is created
 * in the browser, but don't render the result as content, or hydration won't match. Read it in an
 * effect for that.
 */
export function supportsVectorMaps(): boolean {
  return true;
}
