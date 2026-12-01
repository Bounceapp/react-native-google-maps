// The React DOM mock (mock/GoogleMap.react.tsx), as Vitest or Jest without a React Native preset
// resolve it. The `react` Jest project fails if React Native loads.
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { GoogleMapProps, GoogleMapRef } from '../components/GoogleMap/types';
import * as api from '../index';
import * as mock from '../mock/mock';

const CAMERA = { center: { latitude: 38.72, longitude: -9.14 }, zoom: 12 };

let root: Root;
let host: HTMLElement;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function mount(props: Partial<GoogleMapProps> & { ref?: React.Ref<GoogleMapRef> } = {}) {
  await act(async () => {
    root.render(createElement(mock.GoogleMap, { initialCamera: CAMERA, ...props }));
  });
  return host.querySelector<HTMLElement>('[data-testid="google-map"]') ?? host.firstElementChild!;
}

describe('React DOM mock of the package', () => {
  it('exports every value the package exports, with the real helpers', () => {
    expect(Object.keys(mock).sort()).toEqual(Object.keys(api).sort());
    expect(mock.decodePolyline).toBe(api.decodePolyline);
    expect(mock.arcCoordinates).toBe(api.arcCoordinates);
  });

  it('says vector maps are supported without touching jsdom, which has no WebGL', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(mock.supportsVectorMaps()).toBe(true);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('renders a div with a button per marker; a click calls onMarkerPress', async () => {
    const onMarkerPress = jest.fn();
    await mount({
      style: [{ height: 200 }],
      onMarkerPress,
      markers: [
        { id: 'a', coordinate: CAMERA.center, accessibilityLabel: 'Store A' },
        { id: 'b', coordinate: CAMERA.center },
        { id: 'c', coordinate: CAMERA.center, tappable: false },
      ],
    });
    const map = host.querySelector<HTMLElement>('[data-testid="google-map"]')!;
    expect(map.style.height).toBe('200px');

    await act(async () => host.querySelector<HTMLElement>('[aria-label="Store A"]')!.click());
    await act(async () => host.querySelector<HTMLElement>('[data-testid="b"]')!.click());
    const untappable = host.querySelector<HTMLButtonElement>('[data-testid="c"]')!;
    expect(untappable.disabled).toBe(true);
    await act(async () => untappable.click());
    expect(onMarkerPress.mock.calls).toEqual([[{ id: 'a' }], [{ id: 'b' }]]);
  });

  it('calls the map events a test fires as DOM events, with their detail', async () => {
    const onMapReady = jest.fn();
    const onCameraIdle = jest.fn();
    const map = await mount({
      testID: 'map',
      className: 'map',
      dataSet: { fooBar: 1 },
      onMapReady,
    });
    expect(map.dataset.testid).toBe('map');
    expect(map.dataset.fooBar).toBe('1');
    expect(map.className).toBe('map');

    const event = { camera: { ...CAMERA, bearing: 0, tilt: 0 }, bounds: {}, gesture: true };
    await act(async () => {
      map.dispatchEvent(new CustomEvent('mapReady'));
    });
    // A handler given after mount is the one called.
    await mount({ testID: 'map', onMapReady, onCameraIdle });
    await act(async () => {
      map.dispatchEvent(new CustomEvent('cameraIdle', { detail: event }));
    });
    expect(onMapReady).toHaveBeenCalledTimes(1);
    expect(onCameraIdle).toHaveBeenCalledWith(event);
  });

  it('has the fake camera on its ref', async () => {
    const ref = createRef<GoogleMapRef>();
    await mount({ ref });
    await ref.current!.animateCamera({ zoom: 15 });
    await expect(ref.current!.getCamera()).resolves.toEqual({
      ...CAMERA,
      zoom: 15,
      bearing: 0,
      tilt: 0,
    });
  });
});
