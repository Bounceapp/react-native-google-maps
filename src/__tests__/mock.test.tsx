import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';

import type { GoogleMapRef } from '../components/GoogleMap/types';
import * as api from '../index';
import { GoogleMap } from '../mock/mock';
import * as mock from '../mock/mock';

const CAMERA = { center: { latitude: 38.72, longitude: -9.14 }, zoom: 12 };

describe('mock of the package', () => {
  it('exports every value the package exports', () => {
    expect(Object.keys(mock).sort()).toEqual(Object.keys(api).sort());
  });

  it('keeps the real helpers', () => {
    expect(mock.decodePolyline).toBe(api.decodePolyline);
    expect(mock.arcCoordinates).toBe(api.arcCoordinates);
  });

  it('can be imported when the native view cannot be created', () => {
    jest.isolateModules(() => {
      jest.doMock('expo', () => {
        throw new Error('the mock must not load the native view');
      });
      try {
        expect(() => require('../mock/mock')).not.toThrow();
      } finally {
        jest.dontMock('expo');
      }
    });
  });
});

describe('mock GoogleMap', () => {
  it('calls onMarkerPress with the id when a marker found by its accessibilityLabel is pressed', async () => {
    const onMarkerPress = jest.fn();
    const markers = [
      { id: 'a', coordinate: CAMERA.center, accessibilityLabel: 'Store A' },
      { id: 'b', coordinate: CAMERA.center, accessibilityLabel: 'Store B' },
    ];
    await render(
      <GoogleMap initialCamera={CAMERA} markers={markers} onMarkerPress={onMarkerPress} />
    );
    await fireEvent.press(screen.getByLabelText('Store B'));
    expect(onMarkerPress).toHaveBeenCalledTimes(1);
    expect(onMarkerPress).toHaveBeenCalledWith({ id: 'b' });
  });

  it('finds a marker with no accessibilityLabel by its id', async () => {
    const onMarkerPress = jest.fn();
    const markers = [{ id: 'store-7', coordinate: CAMERA.center }];
    await render(
      <GoogleMap initialCamera={CAMERA} markers={markers} onMarkerPress={onMarkerPress} />
    );
    await fireEvent.press(screen.getByTestId('store-7'));
    expect(onMarkerPress).toHaveBeenCalledWith({ id: 'store-7' });
  });

  it('does not call onMarkerPress for a marker with tappable: false', async () => {
    const onMarkerPress = jest.fn();
    const markers = [{ id: 'a', coordinate: CAMERA.center, tappable: false }];
    await render(
      <GoogleMap initialCamera={CAMERA} markers={markers} onMarkerPress={onMarkerPress} />
    );
    await fireEvent.press(screen.getByTestId('a'));
    expect(onMarkerPress).not.toHaveBeenCalled();
  });

  it('calls onMapReady only when the test fires mapReady on the map', async () => {
    const onMapReady = jest.fn();
    await render(<GoogleMap initialCamera={CAMERA} onMapReady={onMapReady} />);
    expect(onMapReady).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId('google-map'), 'mapReady');
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('passes the event a test fires to onCameraIdle', async () => {
    const onCameraIdle = jest.fn();
    await render(<GoogleMap initialCamera={CAMERA} onCameraIdle={onCameraIdle} />);
    const event = {
      camera: { ...CAMERA, bearing: 0, tilt: 0 },
      bounds: { northEast: CAMERA.center, southWest: CAMERA.center },
      gesture: true,
    };
    await fireEvent(screen.getByTestId('google-map'), 'cameraIdle', event);
    expect(onCameraIdle).toHaveBeenCalledWith(event);
  });

  it('uses the given testID', async () => {
    await render(<GoogleMap initialCamera={CAMERA} testID="my-map" />);
    expect(screen.getByTestId('my-map')).toBeTruthy();
  });

  it('getCamera returns the initial camera with bearing and tilt 0, then applies animateCamera', async () => {
    const ref = createRef<GoogleMapRef>();
    await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
    expect(await ref.current!.getCamera()).toEqual({ ...CAMERA, bearing: 0, tilt: 0 });
    await act(async () => {
      await ref.current!.animateCamera({ zoom: 15 });
    });
    expect(await ref.current!.getCamera()).toEqual({ ...CAMERA, zoom: 15, bearing: 0, tilt: 0 });
  });

  it('keeps the camera when initialCamera changes, like the real map', async () => {
    const ref = createRef<GoogleMapRef>();
    const { rerender } = await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
    await rerender(<GoogleMap ref={ref} initialCamera={{ ...CAMERA, zoom: 3 }} />);
    expect(await ref.current!.getCamera()).toEqual({ ...CAMERA, bearing: 0, tilt: 0 });
  });

  it('getCamera returns a copy, so mutating it does not change the next result', async () => {
    const ref = createRef<GoogleMapRef>();
    await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
    const first = await ref.current!.getCamera();
    first.zoom = 1;
    first.center.latitude = 0;
    expect(await ref.current!.getCamera()).toEqual({ ...CAMERA, bearing: 0, tilt: 0 });
  });

  it('getBounds returns the camera center as both corners', async () => {
    const ref = createRef<GoogleMapRef>();
    await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
    expect(await ref.current!.getBounds()).toEqual({
      northEast: CAMERA.center,
      southWest: CAMERA.center,
    });
  });

  it('fitBounds resolves and leaves the camera unchanged', async () => {
    const ref = createRef<GoogleMapRef>();
    await render(<GoogleMap ref={ref} initialCamera={CAMERA} />);
    await ref.current!.fitBounds([{ latitude: 0, longitude: 0 }]);
    expect(await ref.current!.getCamera()).toEqual({ ...CAMERA, bearing: 0, tilt: 0 });
  });
});
