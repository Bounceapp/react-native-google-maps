import { act, render } from '@testing-library/react-native';
import { createRef, StrictMode } from 'react';

import { GoogleMap } from '../components/GoogleMap/GoogleMap';
import type { GoogleMapRef } from '../components/GoogleMap/types';
import type { MarkerData } from '../types';

// A stand-in for the native view: records the calls JS makes and lets tests fire native events.
const mockNative = {
  props: {} as Record<string, any>,
  applyMarkers: jest.fn(async (_diff: unknown) => {}),
  applyPolylines: jest.fn(async (_diff: unknown) => {}),
  applyPolygons: jest.fn(async (_diff: unknown) => {}),
  applyCircles: jest.fn(async (_diff: unknown) => {}),
  animateCamera: jest.fn(async (_camera: unknown, _duration: number, _padding: unknown) => {}),
  getCamera: jest.fn(async () => ({
    center: { latitude: 1, longitude: 2 },
    zoom: 3,
    bearing: 0,
    tilt: 0,
  })),
  getBounds: jest.fn(async () => ({})),
};

jest.mock('expo', () => {
  const { View } = jest.requireActual('react-native');
  const { forwardRef, useImperativeHandle } = jest.requireActual('react');
  return {
    requireNativeView: () =>
      forwardRef((props: Record<string, any>, ref) => {
        mockNative.props = props;
        useImperativeHandle(ref, () => mockNative);
        return <View {...props} />;
      }),
  };
});

const CAMERA = { center: { latitude: 38.72, longitude: -9.14 }, zoom: 12 };
const marker = (id: string, latitude = 1): MarkerData => ({
  id,
  coordinate: { latitude, longitude: 2 },
});

const BOTTOM_128 = { top: 0, right: 0, bottom: 128, left: 0 };

async function fire(name: string, nativeEvent: unknown = {}) {
  await act(async () => mockNative.props[name]?.({ nativeEvent }));
}

beforeEach(() => jest.clearAllMocks());

describe('GoogleMap (native)', () => {
  it('sends neither className nor dataSet to the native view', async () => {
    await render(
      <GoogleMap initialCamera={CAMERA} className="map" dataSet={{ fooBar: 'baz' }} testID="m" />
    );
    expect(mockNative.props.testID).toBe('m');
    expect(mockNative.props).not.toHaveProperty('className');
    expect(mockNative.props).not.toHaveProperty('dataSet');
  });

  it('sends nothing until the native map reports ready', async () => {
    await render(<GoogleMap initialCamera={CAMERA} markers={[marker('a')]} />);
    expect(mockNative.applyMarkers).not.toHaveBeenCalled();

    await fire('onMapReady');
    expect(mockNative.applyMarkers).toHaveBeenCalledTimes(1);
    expect(mockNative.applyMarkers.mock.calls[0][0]).toMatchObject({
      upserts: [{ id: 'a' }],
      removes: [],
    });
  });

  it('flushes the latest markers on ready, not the first render’s', async () => {
    const { rerender } = await render(<GoogleMap initialCamera={CAMERA} markers={[marker('a')]} />);
    await rerender(<GoogleMap initialCamera={CAMERA} markers={[marker('b')]} />);
    await fire('onMapReady');
    expect(mockNative.applyMarkers).toHaveBeenCalledTimes(1);
    expect(mockNative.applyMarkers.mock.calls[0][0]).toMatchObject({
      upserts: [{ id: 'b' }],
      removes: [],
    });
  });

  it('sends only what changed after ready', async () => {
    const { rerender } = await render(
      <GoogleMap initialCamera={CAMERA} markers={[marker('a'), marker('b')]} />
    );
    await fire('onMapReady');
    mockNative.applyMarkers.mockClear();

    await rerender(<GoogleMap initialCamera={CAMERA} markers={[marker('a'), marker('b', 5)]} />);
    expect(mockNative.applyMarkers).toHaveBeenCalledTimes(1);
    expect(mockNative.applyMarkers.mock.calls[0][0]).toMatchObject({
      upserts: [{ id: 'b', latitude: 5 }],
      removes: [],
    });

    await rerender(<GoogleMap initialCamera={CAMERA} markers={[marker('a'), marker('b', 5)]} />);
    expect(mockNative.applyMarkers).toHaveBeenCalledTimes(1);

    await rerender(<GoogleMap initialCamera={CAMERA} markers={[marker('b', 5)]} />);
    expect(mockNative.applyMarkers.mock.calls[1][0]).toEqual({ upserts: [], removes: ['a'] });
  });

  it('re-sends everything after native rejects a diff, removals included', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = await render(
      <GoogleMap initialCamera={CAMERA} markers={[marker('a'), marker('b'), marker('c')]} />
    );
    await fire('onMapReady');
    mockNative.applyMarkers.mockClear();

    // E.g. untyped JS put a string where a number goes: Expo rejects the whole batch.
    mockNative.applyMarkers.mockRejectedValueOnce(new Error('Cannot convert'));
    await act(async () => {
      await rerender(<GoogleMap initialCamera={CAMERA} markers={[marker('a', 5), marker('b')]} />);
    });
    expect(warn).toHaveBeenCalledWith('react-native-google-maps:', expect.any(Error));

    await rerender(<GoogleMap initialCamera={CAMERA} markers={[marker('a', 6), marker('b')]} />);
    expect(mockNative.applyMarkers).toHaveBeenCalledTimes(2);
    expect(mockNative.applyMarkers.mock.calls[1][0]).toMatchObject({
      upserts: [
        { id: 'a', latitude: 6 },
        { id: 'b', latitude: 1 },
      ],
      removes: ['c'],
    });
    warn.mockRestore();
  });

  it('diffs polygons and circles like markers', async () => {
    const area = (fillColor: string) => ({
      id: 'area',
      coordinates: [
        { latitude: 0, longitude: 0 },
        { latitude: 0, longitude: 1 },
        { latitude: 1, longitude: 1 },
      ],
      fillColor,
    });
    const circle = { id: 'c', center: { latitude: 1, longitude: 2 }, radius: 500 };
    const { rerender } = await render(
      <GoogleMap initialCamera={CAMERA} polygons={[area('red')]} circles={[circle]} />
    );
    expect(mockNative.applyPolygons).not.toHaveBeenCalled();

    await fire('onMapReady');
    expect(mockNative.applyPolygons.mock.calls[0][0]).toMatchObject({
      upserts: [{ id: 'area', coordinates: [0, 0, 0, 1, 1, 1] }],
    });
    expect(mockNative.applyCircles.mock.calls[0][0]).toMatchObject({
      upserts: [{ id: 'c', radius: 500 }],
    });

    await rerender(
      <GoogleMap initialCamera={CAMERA} polygons={[area('red')]} circles={[{ ...circle }]} />
    );
    expect(mockNative.applyPolygons).toHaveBeenCalledTimes(1);
    expect(mockNative.applyCircles).toHaveBeenCalledTimes(1);

    await rerender(<GoogleMap initialCamera={CAMERA} polygons={[area('blue')]} />);
    expect(mockNative.applyPolygons).toHaveBeenCalledTimes(2);
    expect(mockNative.applyCircles.mock.calls[1][0]).toEqual({ upserts: [], removes: ['c'] });
  });

  it('passes mapType through', async () => {
    await render(<GoogleMap initialCamera={CAMERA} mapType="satellite" />);
    expect(mockNative.props.mapType).toBe('satellite');
  });

  it('passes buildingsEnabled and compassEnabled through, before ready and on change', async () => {
    const { rerender } = await render(
      <GoogleMap initialCamera={CAMERA} buildingsEnabled={false} compassEnabled={false} />
    );
    expect(mockNative.props).toMatchObject({ buildingsEnabled: false, compassEnabled: false });

    await fire('onMapReady');
    await rerender(<GoogleMap initialCamera={CAMERA} buildingsEnabled compassEnabled />);
    expect(mockNative.props).toMatchObject({ buildingsEnabled: true, compassEnabled: true });
  });

  it('warns in development about an unknown mapType', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = await render(<GoogleMap initialCamera={CAMERA} mapType="satellite" />);
    expect(warn).not.toHaveBeenCalled();
    await rerender(<GoogleMap initialCamera={CAMERA} mapType={'satelite' as never} />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown mapType "satelite"'));
    warn.mockRestore();
  });

  it('still becomes ready when strict mode re-runs the effects', async () => {
    const ref = createRef<GoogleMapRef>();
    await render(
      <StrictMode>
        <GoogleMap ref={ref} initialCamera={CAMERA} markers={[marker('a')]} />
      </StrictMode>
    );
    const pending = ref.current!.getCamera();
    await fire('onMapReady');
    expect(mockNative.applyMarkers).toHaveBeenCalledTimes(1);
    await expect(pending).resolves.toMatchObject({ zoom: 3 });
  });

  it('calls the user’s onMapReady after flushing', async () => {
    const onMapReady = jest.fn(() => {
      expect(mockNative.applyMarkers).toHaveBeenCalled();
    });
    await render(
      <GoogleMap initialCamera={CAMERA} markers={[marker('a')]} onMapReady={onMapReady} />
    );
    await fire('onMapReady');
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('unwraps native events', async () => {
    const onMarkerPress = jest.fn();
    const onPress = jest.fn();
    const onCameraIdle = jest.fn();
    await render(
      <GoogleMap
        initialCamera={CAMERA}
        onMarkerPress={onMarkerPress}
        onPress={onPress}
        onCameraIdle={onCameraIdle}
      />
    );
    await fire('onMarkerPress', { id: 'a' });
    await fire('onMapPress', { coordinate: { latitude: 1, longitude: 2 } });
    await fire('onCameraIdle', { gesture: true });
    expect(onMarkerPress).toHaveBeenCalledWith({ id: 'a' });
    expect(onPress).toHaveBeenCalledWith({ coordinate: { latitude: 1, longitude: 2 } });
    expect(onCameraIdle).toHaveBeenCalledWith({ gesture: true });
  });

  it('serialises mapStyle once per change', async () => {
    const style = [{ featureType: 'poi', stylers: [{ visibility: 'off' }] }];
    const { rerender } = await render(<GoogleMap initialCamera={CAMERA} mapStyle={style} />);
    expect(mockNative.props.mapStyle).toBe(JSON.stringify(style));
    const first = mockNative.props.mapStyle;
    await rerender(<GoogleMap initialCamera={CAMERA} mapStyle={style} />);
    expect(mockNative.props.mapStyle).toBe(first);
  });

  it('does not forward web-only props', async () => {
    await render(
      <GoogleMap initialCamera={CAMERA} apiKey="k" language="pt" gestureHandling="cooperative" />
    );
    expect(mockNative.props).not.toHaveProperty('apiKey');
    expect(mockNative.props).not.toHaveProperty('language');
    expect(mockNative.props).not.toHaveProperty('gestureHandling');
  });

  describe('ref', () => {
    it('waits for the map before running commands', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      const pending = ref.current!.animateCamera({ zoom: 14 }, { duration: 200 });
      await Promise.resolve();
      expect(mockNative.animateCamera).not.toHaveBeenCalled();

      await fire('onMapReady');
      await act(async () => pending);
      expect(mockNative.animateCamera).toHaveBeenCalledWith({ zoom: 14 }, 200, null);
    });

    it('rejects commands still waiting when the map unmounts, and any made afterwards', async () => {
      const ref = createRef<GoogleMapRef>();
      const { unmount } = await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      const handle = ref.current!;
      // Attach the handler first, as a consumer's `await` would be.
      // oxlint-disable-next-line jest/valid-expect -- awaited after the unmount
      const pending = expect(handle.getCamera()).rejects.toThrow('unmounted');
      await unmount();
      await pending;
      await expect(handle.getBounds()).rejects.toThrow('unmounted');
      expect(mockNative.getCamera).not.toHaveBeenCalled();
    });

    it('fits bounds from the size onMapReady carries, before any onLayout', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      await fire('onMapReady', { width: 400, height: 800 });
      await act(async () =>
        ref.current!.fitBounds(
          [
            { latitude: 38.7, longitude: -9.2 },
            { latitude: 38.74, longitude: -9.1 },
          ],
          { animated: false }
        )
      );
      const [camera] = mockNative.animateCamera.mock.calls[0] as [any, number];
      expect(camera.zoom).toBeGreaterThan(11);
      expect(camera.zoom).toBeLessThan(14);
    });

    it('fits bounds asked for before the map is ready to the size it is laid out at', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      let fit!: Promise<void>;
      await act(async () => {
        fit = ref.current!.fitBounds(
          [
            { latitude: 38.7, longitude: -9.2 },
            { latitude: 38.74, longitude: -9.1 },
          ],
          { animated: false }
        );
      });
      await fire('onMapReady', { width: 400, height: 800 });
      await act(async () => fit);
      // 0.1° of longitude across 400 pt: log2(400 / (256 × 0.1 / 360)) ≈ 12.5.
      const [camera] = mockNative.animateCamera.mock.calls[0] as [any, number];
      expect(camera.zoom).toBeCloseTo(12.5, 0);
    });

    it('keeps the last real size when a hidden screen reports a 0×0 layout', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      await fire('onMapReady', { width: 400, height: 800 });
      await act(async () =>
        mockNative.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 0, height: 0 } } })
      );
      await act(async () =>
        ref.current!.fitBounds(
          [
            { latitude: 38.7, longitude: -9.2 },
            { latitude: 38.74, longitude: -9.1 },
          ],
          { animated: false }
        )
      );
      // 0.1° of longitude across 400 pt: log2(400 / (256 × 0.1 / 360)) ≈ 12.5.
      const [camera] = mockNative.animateCamera.mock.calls[0] as [any, number];
      expect(camera.zoom).toBeCloseTo(12.5, 0);
    });

    it('uses the SDK default animation when no duration is given', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      await fire('onMapReady');
      await act(async () => ref.current!.animateCamera({ zoom: 14 }));
      expect(mockNative.animateCamera).toHaveBeenCalledWith({ zoom: 14 }, -1, null);
    });

    it('passes the padding to native, which shifts the centre', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      await fire('onMapReady');
      const center = { latitude: 1, longitude: 2 };
      await act(async () => ref.current!.animateCamera({ center }, { padding: BOTTOM_128 }));
      await act(async () => ref.current!.animateCamera({ center, zoom: 4 }, { padding: 10 }));
      expect(mockNative.animateCamera.mock.calls).toEqual([
        [{ center }, -1, BOTTOM_128],
        [{ center, zoom: 4 }, -1, { top: 10, right: 10, bottom: 10, left: 10 }],
      ]);
      // Native reads the camera itself, as the move starts.
      expect(mockNative.getCamera).not.toHaveBeenCalled();
    });

    it("drops the padding without a centre, so calls don't drift", async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      await fire('onMapReady');
      await act(async () => ref.current!.animateCamera({ zoom: 4 }, { padding: BOTTOM_128 }));
      expect(mockNative.animateCamera).toHaveBeenCalledWith({ zoom: 4 }, -1, null);
    });

    it('sends moves to native in the order they were made', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
      let moves!: Promise<void>[];
      await act(async () => {
        moves = [
          ref.current!.animateCamera(
            { center: { latitude: 1, longitude: 2 } },
            { padding: BOTTOM_128 }
          ),
          ref.current!.fitBounds([{ latitude: 38.7, longitude: -9.2 }]),
          ref.current!.animateCamera({ zoom: 5 }),
        ];
      });
      await fire('onMapReady', { width: 400, height: 800 });
      await act(async () => Promise.all(moves));
      const calls = mockNative.animateCamera.mock.calls as [any, number, unknown][];
      expect(calls.map(([camera]) => camera.zoom)).toEqual([undefined, 22, 5]);
    });

    it('fits bounds from the measured size and padding', async () => {
      const ref = createRef<GoogleMapRef>();
      await render(
        <GoogleMap
          ref={ref}
          initialCamera={CAMERA}
          padding={{ top: 0, right: 0, bottom: 100, left: 0 }}
        />
      );
      await act(async () =>
        mockNative.props.onLayout({
          nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } },
        })
      );
      await fire('onMapReady');

      await act(async () =>
        ref.current!.fitBounds(
          [
            { latitude: 38.7, longitude: -9.2 },
            { latitude: 38.74, longitude: -9.1 },
          ],
          { padding: 20, animated: false }
        )
      );
      const [camera, duration, insets] = mockNative.animateCamera.mock.calls[0] as [
        any,
        number,
        unknown,
      ];
      expect(duration).toBe(0);
      // The SDK centres inside the map's padding, and native shifts by the insets.
      expect(insets).toEqual({ top: 20, right: 20, bottom: 20, left: 20 });
      expect(camera.center.latitude).toBeCloseTo(38.72, 2);
      expect(camera.center.longitude).toBeCloseTo(-9.15, 2);
      expect(camera.zoom).toBeGreaterThan(11);
      expect(camera.zoom).toBeLessThan(14);
      expect(camera).toMatchObject({ bearing: 0, tilt: 0 });
    });

    it('still calls the user’s onLayout', async () => {
      const onLayout = jest.fn();
      await render(<GoogleMap initialCamera={CAMERA} onLayout={onLayout} />);
      const event = { nativeEvent: { layout: { x: 0, y: 0, width: 1, height: 1 } } };
      await act(async () => mockNative.props.onLayout(event));
      expect(onLayout).toHaveBeenCalledWith(event);
    });
  });
});
