import type { LatLng } from '@bounceapp/react-native-google-maps';

export type Store = { id: string; coordinate: LatLng };

export const LISBON: LatLng = { latitude: 38.7223, longitude: -9.1393 };

/** Deterministic pseudo-random stores around Lisbon, so every run sees the same map. */
export function makeStores(count: number, seed = 1): Store[] {
  let state = seed;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  return Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    coordinate: {
      latitude: LISBON.latitude + (random() - 0.5) * 0.08,
      longitude: LISBON.longitude + (random() - 0.5) * 0.12,
    },
  }));
}
