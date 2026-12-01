import {
  clampWebZoom,
  fitBounds,
  padCenter,
  unpadCenter,
  worldX,
  worldY,
} from '../components/GoogleMap/helpers/fitBounds';

const LISBON = [
  { latitude: 38.7369, longitude: -9.1427 }, // Saldanha
  { latitude: 38.7077, longitude: -9.1365 }, // Baixa
  { latitude: 38.6979, longitude: -9.2063 }, // Belém
];
const SIZE = { width: 400, height: 800 };

/** Screen position (dp from the view's top-left) of a coordinate for a given camera. */
function project(
  point: { latitude: number; longitude: number },
  camera: { center: typeof point; zoom: number }
) {
  const worldSize = 256 * 2 ** camera.zoom;
  return {
    x: SIZE.width / 2 + (worldX(point.longitude) - worldX(camera.center.longitude)) * worldSize,
    y: SIZE.height / 2 + (worldY(point.latitude) - worldY(camera.center.latitude)) * worldSize,
  };
}

describe('fitBounds', () => {
  it('returns null without coordinates', () => {
    expect(fitBounds({ coordinates: [], size: SIZE })).toBeNull();
  });

  it('fits every coordinate inside the view and touches one edge', () => {
    const camera = fitBounds({ coordinates: LISBON, size: SIZE })!;
    const points = LISBON.map((c) => project(c, camera));
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(-1e-6);
      expect(p.x).toBeLessThanOrEqual(SIZE.width + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(-1e-6);
      expect(p.y).toBeLessThanOrEqual(SIZE.height + 1e-6);
    }
    const xs = points.map((p) => p.x);
    // Lisbon's spread is wider than tall, so the width is the binding constraint.
    expect(Math.min(...xs)).toBeCloseTo(0, 3);
    expect(Math.max(...xs)).toBeCloseTo(SIZE.width, 3);
  });

  it('keeps asymmetric insets clear once the move shifts the centre by them', () => {
    const insets = { top: 100, right: 20, bottom: 300, left: 60 };
    const fit = fitBounds({ coordinates: LISBON, size: SIZE, insets })!;
    const camera = { ...fit, center: padCenter(fit.center, fit.zoom, 0, insets) };
    for (const c of LISBON) {
      const p = project(c, camera);
      expect(p.x).toBeGreaterThanOrEqual(insets.left - 1e-6);
      expect(p.x).toBeLessThanOrEqual(SIZE.width - insets.right + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(insets.top - 1e-6);
      expect(p.y).toBeLessThanOrEqual(SIZE.height - insets.bottom + 1e-6);
    }
  });

  it('shrinks the fitted area by the map padding and returns the unshifted centre', () => {
    // Lisbon's spread is wider than tall, so a side padding is what changes the zoom.
    const mapPadding = { top: 0, right: 0, bottom: 0, left: 100 };
    const padded = fitBounds({ coordinates: LISBON, size: SIZE, mapPadding })!;
    const plain = fitBounds({ coordinates: LISBON, size: SIZE })!;
    expect(padded.zoom).toBeLessThan(plain.zoom);
    expect(padded.center).toEqual(plain.center);
  });

  it('caps a single coordinate at zoom 22, and leaves the rest to the move', () => {
    const camera = fitBounds({ coordinates: [LISBON[0]], size: SIZE })!;
    expect(camera.zoom).toBe(22);
    expect(camera.center.latitude).toBeCloseTo(LISBON[0].latitude, 8);
    expect(camera.center.longitude).toBeCloseTo(LISBON[0].longitude, 8);
  });

  it("leaves a zoom below every map's floor to the move", () => {
    const world = [
      { latitude: 60, longitude: -170 },
      { latitude: -60, longitude: 170 },
    ];
    expect(fitBounds({ coordinates: world, size: SIZE })!.zoom).toBeLessThan(1);
  });

  it('survives a view smaller than its insets', () => {
    const camera = fitBounds({
      coordinates: LISBON,
      size: { width: 10, height: 10 },
      insets: { top: 50, right: 50, bottom: 50, left: 50 },
    });
    expect(Number.isFinite(camera!.zoom)).toBe(true);
  });
});

describe('clampWebZoom', () => {
  it('keeps the zoom within the minZoom/maxZoom props', () => {
    expect(clampWebZoom(19, 4, 18)).toBe(18);
    expect(clampWebZoom(3, 4, 18)).toBe(4);
    expect(clampWebZoom(10, 4, 18)).toBe(10);
  });

  it("falls back to the SDK's range without props", () => {
    expect(clampWebZoom(25)).toBe(22);
    expect(clampWebZoom(22)).toBe(22);
    expect(clampWebZoom(-1)).toBe(0);
  });

  it("doesn't go past the SDK's range, whatever the props say", () => {
    expect(clampWebZoom(-1, -5, 25)).toBe(0);
    expect(clampWebZoom(25, 0, 25)).toBe(22);
  });
});

describe('padCenter', () => {
  const origin = { latitude: 0, longitude: 0 };
  const bottom128 = { top: 0, right: 0, bottom: 128, left: 0 };

  it('moves the target south when the bottom is covered', () => {
    const target = padCenter(origin, 0, 0, bottom128);
    expect(target.latitude).toBeCloseTo(-66.51, 2);
    expect(target.longitude).toBeCloseTo(0, 2);
  });

  it('shifts less at a higher zoom', () => {
    const target = padCenter(origin, 1, 0, bottom128);
    expect(target.latitude).toBeCloseTo(-40.98, 2);
    expect(target.longitude).toBeCloseTo(0, 2);
  });

  it('shifts along the screen axes, so a bearing of 90 moves the target west', () => {
    const target = padCenter(origin, 0, 90, bottom128);
    expect(target.latitude).toBeCloseTo(0, 2);
    expect(target.longitude).toBeCloseTo(-90, 2);
  });

  it('leaves the centre alone when every edge has the same inset', () => {
    const target = padCenter({ latitude: 38.72, longitude: -9.14 }, 12, 30, {
      top: 40,
      right: 40,
      bottom: 40,
      left: 40,
    });
    expect(target.latitude).toBeCloseTo(38.72, 2);
    expect(target.longitude).toBeCloseTo(-9.14, 2);
  });

  it('stops at the Mercator limit when the shift goes past a pole', () => {
    const target = padCenter({ latitude: 80, longitude: 0 }, 0, 0, {
      top: 256,
      right: 0,
      bottom: 0,
      left: 0,
    });
    expect(target.latitude).toBeCloseTo(85.0511, 4);
    expect(target.longitude).toBeCloseTo(0, 4);
  });

  it('wraps the longitude when the shift crosses the antimeridian', () => {
    const target = padCenter({ latitude: 0, longitude: 179 }, 0, 0, {
      top: 0,
      right: 128,
      bottom: 0,
      left: 0,
    });
    expect(target.latitude).toBeCloseTo(0, 4);
    expect(target.longitude).toBeCloseTo(-91, 4);
  });
});

describe('unpadCenter', () => {
  // A small seeded generator (mulberry32), so a failure can be replayed.
  function random(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('undoes padCenter wherever the shift stays inside the Mercator limits', () => {
    const next = random(42);
    const between = (min: number, max: number) => min + next() * (max - min);
    let checked = 0;
    for (let i = 0; i < 1000; i++) {
      const center = { latitude: between(-80, 80), longitude: between(-180, 180) };
      const zoom = between(0, 21);
      const bearing = between(0, 360);
      const insets = {
        top: between(0, 300),
        right: between(0, 300),
        bottom: between(0, 300),
        left: between(0, 300),
      };
      const padded = padCenter(center, zoom, bearing, insets);
      // Clamped at a pole: the shift is lost, so there is nothing to undo.
      if (Math.abs(padded.latitude) >= 85.05) continue;
      const back = unpadCenter(padded, zoom, bearing, insets);
      expect(Math.abs(back.latitude - center.latitude)).toBeLessThan(1e-7);
      // The same meridian, whichever side of the antimeridian it is written on.
      const dLng = Math.abs(back.longitude - center.longitude) % 360;
      expect(Math.min(dLng, 360 - dLng)).toBeLessThan(1e-7);
      checked++;
    }
    expect(checked).toBeGreaterThan(500);
  });
});
