import type { LatLng } from '@bounceapp/react-native-google-maps';

export type Store = { id: string; name: string; coordinate: LatLng };

export const LISBON: LatLng = { latitude: 38.7223, longitude: -9.1393 };

/** North of every store (they stay within ±0.04° of LISBON), so taps there only hit shapes. */
export const AREA: { outline: LatLng[]; hole: LatLng[] } = {
  outline: [
    { latitude: 38.775, longitude: -9.19 },
    { latitude: 38.775, longitude: -9.12 },
    { latitude: 38.81, longitude: -9.12 },
    { latitude: 38.81, longitude: -9.19 },
  ],
  hole: [
    { latitude: 38.785, longitude: -9.17 },
    { latitude: 38.8, longitude: -9.17 },
    { latitude: 38.8, longitude: -9.14 },
    { latitude: 38.785, longitude: -9.14 },
  ],
};

export const RADIUS = { center: { latitude: 38.79, longitude: -9.095 }, metres: 1200 };

/** Deterministic pseudo-random stores around Lisbon, so E2E runs see the same map every time. */
export function makeStores(count: number, seed = 1): Store[] {
  let state = seed;
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
  return Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    name: `Store ${i}`,
    coordinate: {
      latitude: LISBON.latitude + (random() - 0.5) * 0.08,
      longitude: LISBON.longitude + (random() - 0.5) * 0.12,
    },
  }));
}
