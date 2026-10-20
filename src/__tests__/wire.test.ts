import { toWireCircle, toWireMarker, toWirePolygon, toWirePolyline } from '../internal/wire';

jest.mock('react-native', () => ({
  Image: {
    resolveAssetSource: jest.fn((source: unknown) =>
      typeof source === 'number'
        ? { uri: `asset_${source}`, width: 24, height: 32, scale: 2 }
        : (source as { uri: string })
    ),
  },
  processColor: (color: string) =>
    ({ '#ff0000': 0xffff0000, 'rgba(0,0,255,0.5)': 0x800000ff })[color] ?? null,
}));

const resolveAssetSource = jest.requireMock('react-native').Image.resolveAssetSource as jest.Mock;
const marker = (icon: unknown, iconSize?: { width: number; height: number }) =>
  toWireMarker({
    id: 'a',
    coordinate: { latitude: 0, longitude: 0 },
    icon: icon as never,
    iconSize,
  });

describe('toWireMarker', () => {
  it('resolves each (asset, size) once, however many markers share it', () => {
    resolveAssetSource.mockClear();
    for (let i = 0; i < 300; i++) marker(101);
    expect(resolveAssetSource).toHaveBeenCalledTimes(1);
    marker(101, { width: 40, height: 40 });
    marker(101, { width: 40, height: 40 });
    expect(resolveAssetSource).toHaveBeenCalledTimes(2);
    expect(marker(101).icon).toEqual({ uri: 'asset_101', width: 24, height: 32, scale: 2 });
  });

  it('caches { uri } sources by identity', () => {
    resolveAssetSource.mockClear();
    const source = { uri: 'https://x/same.png' };
    marker(source);
    marker(source);
    marker({ uri: 'https://x/same.png' });
    expect(resolveAssetSource).toHaveBeenCalledTimes(2);
  });

  it('fills defaults', () => {
    expect(toWireMarker({ id: 'a', coordinate: { latitude: 1, longitude: 2 } })).toEqual({
      id: 'a',
      latitude: 1,
      longitude: 2,
      icon: null,
      anchorX: 0.5,
      anchorY: 1,
      zIndex: 0,
      opacity: 1,
      rotation: 0,
      flat: false,
      tappable: true,
      accessibilityLabel: null,
      collisionBehavior: null,
    });
  });

  it('resolves require()d icons with their intrinsic size', () => {
    const wire = toWireMarker({ id: 'a', coordinate: { latitude: 0, longitude: 0 }, icon: 7 });
    expect(wire.icon).toEqual({ uri: 'asset_7', width: 24, height: 32, scale: 2 });
  });

  it('lets iconSize override the intrinsic size', () => {
    const wire = toWireMarker({
      id: 'a',
      coordinate: { latitude: 0, longitude: 0 },
      icon: 7,
      iconSize: { width: 40, height: 40 },
    });
    expect(wire.icon).toMatchObject({ width: 40, height: 40 });
  });

  it('accepts uri sources', () => {
    const wire = toWireMarker({
      id: 'a',
      coordinate: { latitude: 0, longitude: 0 },
      icon: { uri: 'https://x/y.png' },
    });
    expect(wire.icon).toEqual({ uri: 'https://x/y.png', width: 0, height: 0, scale: 1 });
  });

  it('maps every option', () => {
    const wire = toWireMarker({
      id: 'a',
      coordinate: { latitude: 0, longitude: 0 },
      anchor: { x: 0.2, y: 0.3 },
      zIndex: 5,
      opacity: 0.5,
      rotation: 90,
      flat: true,
      tappable: false,
      accessibilityLabel: 'Store',
      collisionBehavior: 'requiredAndHidesOptional',
    });
    expect(wire).toMatchObject({
      anchorX: 0.2,
      anchorY: 0.3,
      zIndex: 5,
      opacity: 0.5,
      rotation: 90,
      flat: true,
      tappable: false,
      accessibilityLabel: 'Store',
      collisionBehavior: 'requiredAndHidesOptional',
    });
  });
});

describe('toWirePolyline', () => {
  it('flattens coordinates and processes the colour', () => {
    expect(
      toWirePolyline({
        id: 'p',
        coordinates: [
          { latitude: 1, longitude: 2 },
          { latitude: 3, longitude: 4 },
        ],
        color: '#ff0000',
        width: 6,
        dashPattern: [4, 2],
      })
    ).toEqual({
      id: 'p',
      coordinates: [1, 2, 3, 4],
      color: 0xffff0000,
      width: 6,
      dashPattern: [4, 2],
      geodesic: false,
      zIndex: 0,
    });
  });

  it('defaults to an opaque black line', () => {
    expect(toWirePolyline({ id: 'p', coordinates: [] })).toMatchObject({
      color: 0xff000000,
      width: 4,
      dashPattern: [],
    });
  });
  it("falls back to the default for a colour it can't convert, and warns in development", () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(toWirePolyline({ id: 'p', coordinates: [], color: 'reed' }).color).toBe(0xff000000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('the colour "reed"'));
    warn.mockClear();
    toWirePolyline({ id: 'p', coordinates: [] });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('toWirePolygon', () => {
  const square = [
    { latitude: 0, longitude: 0 },
    { latitude: 0, longitude: 1 },
    { latitude: 1, longitude: 1 },
  ];

  it('flattens the outline and each hole', () => {
    expect(
      toWirePolygon({
        id: 'area',
        coordinates: square,
        holes: [square.slice(0, 2)],
        fillColor: 'rgba(0,0,255,0.5)',
        strokeColor: '#ff0000',
        strokeWidth: 2,
        geodesic: true,
        zIndex: 3,
      })
    ).toEqual({
      id: 'area',
      coordinates: [0, 0, 0, 1, 1, 1],
      holes: [[0, 0, 0, 1]],
      fillColor: 0x800000ff,
      strokeColor: 0xffff0000,
      strokeWidth: 2,
      geodesic: true,
      zIndex: 3,
    });
  });

  it('defaults to an unfilled thin black outline', () => {
    expect(toWirePolygon({ id: 'area', coordinates: square })).toMatchObject({
      holes: [],
      fillColor: 0,
      strokeColor: 0xff000000,
      strokeWidth: 1,
      geodesic: false,
      zIndex: 0,
    });
  });
});

describe('toWireCircle', () => {
  it('flattens the centre and fills defaults', () => {
    expect(toWireCircle({ id: 'c', center: { latitude: 1, longitude: 2 }, radius: 500 })).toEqual({
      id: 'c',
      latitude: 1,
      longitude: 2,
      radius: 500,
      fillColor: 0,
      strokeColor: 0xff000000,
      strokeWidth: 1,
      zIndex: 0,
    });
  });

  it('processes colours', () => {
    expect(
      toWireCircle({
        id: 'c',
        center: { latitude: 1, longitude: 2 },
        radius: 500,
        fillColor: 'rgba(0,0,255,0.5)',
        strokeColor: '#ff0000',
      })
    ).toMatchObject({ fillColor: 0x800000ff, strokeColor: 0xffff0000 });
  });
});
