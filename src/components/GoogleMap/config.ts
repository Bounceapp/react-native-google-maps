import type { GoogleMapProps } from './types';

/**
 * The props the web map defaults in JS. The native views default the rest of their props
 * themselves (in Kotlin and Swift), and a marker's or shape's fields default in `helpers/wire.ts`.
 * Read as `prop ?? defaultProps.prop`: a spread would let a prop passed as `undefined` through.
 */
export const defaultProps = {
  mapType: 'normal',
  gestureHandling: 'greedy',
  zoomControlsEnabled: false,
} as const satisfies Partial<GoogleMapProps>;

/** The element Maps JS draws into, over the whole of the map's own element. */
export const mapElementStyle = { position: 'absolute', inset: 0 } as const;
