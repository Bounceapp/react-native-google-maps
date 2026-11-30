import { fitBounds, worldX, worldY } from '../components/lib/fitBounds';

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
    expect(fitBounds({ coordinates: [], size: SIZE, sdkAppliesPadding: true })).toBeNull();
  });

  it('fits every coordinate inside the view and touches one edge', () => {
    const camera = fitBounds({ coordinates: LISBON, size: SIZE, sdkAppliesPadding: true })!;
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

  it('keeps asymmetric insets clear', () => {
    const insets = { top: 100, right: 20, bottom: 300, left: 60 };
    const camera = fitBounds({ coordinates: LISBON, size: SIZE, insets, sdkAppliesPadding: true })!;
    for (const c of LISBON) {
      const p = project(c, camera);
      expect(p.x).toBeGreaterThanOrEqual(insets.left - 1e-6);
      expect(p.x).toBeLessThanOrEqual(SIZE.width - insets.right + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(insets.top - 1e-6);
      expect(p.y).toBeLessThanOrEqual(SIZE.height - insets.bottom + 1e-6);
    }
  });

  it('shrinks the fitted area by the map padding but leaves centring to the SDK', () => {
    const mapPadding = { top: 0, right: 0, bottom: 200, left: 0 };
    const withSdk = fitBounds({
      coordinates: LISBON,
      size: SIZE,
      mapPadding,
      sdkAppliesPadding: true,
    })!;
    const plain = fitBounds({ coordinates: LISBON, size: SIZE, sdkAppliesPadding: true })!;
    expect(withSdk.zoom).toBeLessThanOrEqual(plain.zoom);
    expect(withSdk.center.latitude).toBeCloseTo(plain.center.latitude, 10);
  });

  it('shifts the centre for padding when the SDK does not apply it (web)', () => {
    const mapPadding = { top: 0, right: 0, bottom: 200, left: 0 };
    const web = fitBounds({
      coordinates: LISBON,
      size: SIZE,
      mapPadding,
      sdkAppliesPadding: false,
    })!;
    const native = fitBounds({
      coordinates: LISBON,
      size: SIZE,
      mapPadding,
      sdkAppliesPadding: true,
    })!;
    // Bottom padding pushes the content up, so the camera centre has to move south.
    expect(web.center.latitude).toBeLessThan(native.center.latitude);
  });

  it('clamps a single coordinate to maxZoom', () => {
    const camera = fitBounds({
      coordinates: [LISBON[0]],
      size: SIZE,
      sdkAppliesPadding: true,
      maxZoom: 17,
    })!;
    expect(camera.zoom).toBe(17);
    expect(camera.center.latitude).toBeCloseTo(LISBON[0].latitude, 8);
    expect(camera.center.longitude).toBeCloseTo(LISBON[0].longitude, 8);
  });

  it('respects minZoom', () => {
    const world = [
      { latitude: 60, longitude: -170 },
      { latitude: -60, longitude: 170 },
    ];
    expect(
      fitBounds({ coordinates: world, size: SIZE, sdkAppliesPadding: true, minZoom: 3 })!.zoom
    ).toBe(3);
  });

  it('survives a view smaller than its insets', () => {
    const camera = fitBounds({
      coordinates: LISBON,
      size: { width: 10, height: 10 },
      insets: { top: 50, right: 50, bottom: 50, left: 50 },
      sdkAppliesPadding: true,
    });
    expect(Number.isFinite(camera!.zoom)).toBe(true);
  });
});
