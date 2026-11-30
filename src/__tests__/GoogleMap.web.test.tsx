import { act, createRef } from 'react';
import { create } from 'react-test-renderer';

import { GoogleMap } from '../GoogleMap.web';
import type { GoogleMapProps, GoogleMapRef } from '../types';

// The loader hands back whatever `google.maps.Map` is at call time, so each test installs a fake.
jest.mock('@googlemaps/js-api-loader', () => ({
  setOptions: jest.fn(),
  importLibrary: jest.fn(async () => ({ Map: (globalThis as any).google.maps.Map })),
}));

type Listener = () => void;
const latLng = (lat: number, lng: number) => ({ lat: () => lat, lng: () => lng });

/** Enough of google.maps.Map to drive the camera and its events. */
class FakeMap {
  static instances: FakeMap[] = [];
  camera: { center: { lat: number; lng: number }; zoom: number; heading: number; tilt: number };
  private listeners = new Map<string, Set<Listener>>();
  options: any;

  constructor(_element: unknown, options: any) {
    this.options = options;
    this.camera = {
      center: options.center,
      zoom: options.zoom,
      heading: options.heading,
      tilt: options.tilt,
    };
    FakeMap.instances.push(this);
  }

  addListener(name: string, fn: Listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(fn);
    return { remove: () => this.listeners.get(name)?.delete(fn) };
  }

  fire(name: string) {
    [...(this.listeners.get(name) ?? [])].forEach((fn) => fn());
  }

  /** Like the real API: only a change makes the map move, and `idle` follows asynchronously. */
  moveCamera(options: any) {
    const next = {
      center: options.center,
      zoom: options.zoom,
      heading: options.heading,
      tilt: options.tilt,
    };
    if (JSON.stringify(next) === JSON.stringify(this.camera)) return;
    this.camera = next;
    this.fire('bounds_changed');
    setTimeout(() => this.fire('idle'), 0);
  }

  /** A user pan. */
  drag() {
    this.camera.center = { lat: this.camera.center.lat + 1, lng: this.camera.center.lng };
    this.fire('bounds_changed');
    this.fire('idle');
  }

  getCenter() {
    return latLng(this.camera.center.lat, this.camera.center.lng);
  }
  getZoom() {
    return this.camera.zoom;
  }
  getHeading() {
    return this.camera.heading;
  }
  getTilt() {
    return this.camera.tilt;
  }
  getBounds() {
    return { getNorthEast: () => latLng(1, 1), getSouthWest: () => latLng(0, 0) };
  }
  setOptions() {}
}

class FakeMarker {
  static instances: FakeMarker[] = [];
  listeners = new Map<string, () => void>();
  position: any;
  gmpClickable: any;
  zIndex: any;
  content: any;
  map: any;
  constructor(options: any = {}) {
    this.map = options.map;
    FakeMarker.instances.push(this);
  }
  addEventListener(name: string, fn: () => void) {
    this.listeners.set(name, fn);
  }
}

/** jsdom has no ResizeObserver. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  constructor(private readonly callback: (entries: unknown[]) => void) {
    FakeResizeObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  static resize() {
    FakeResizeObserver.instances.forEach((o) => o.callback([]));
  }
}

beforeEach(() => {
  FakeMap.instances = [];
  FakeMarker.instances = [];
  FakeResizeObserver.instances = [];
  (globalThis as any).ResizeObserver = FakeResizeObserver;
  (globalThis as any).google = {
    maps: {
      Map: FakeMap,
      marker: { AdvancedMarkerElement: FakeMarker },
      ControlPosition: { TOP_LEFT: 1, TOP_RIGHT: 3, LEFT_BOTTOM: 6, RIGHT_BOTTOM: 9 },
      event: {
        addListenerOnce: (map: FakeMap, name: string, fn: Listener) => {
          const listener = map.addListener(name, () => {
            listener.remove();
            fn();
          });
        },
      },
    },
  };
});

const CAMERA = { center: { latitude: 38.72, longitude: -9.14 }, zoom: 12 };

/** Lets pending promises and the fake's idle timers run. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

async function mount(extra: Partial<GoogleMapProps> = {}, node: object = {}) {
  const ref = createRef<GoogleMapRef>();
  const onCameraIdle = jest.fn();
  const onMapReady = jest.fn();
  const element = (more: Partial<GoogleMapProps> = {}) => (
    <GoogleMap
      ref={ref}
      initialCamera={CAMERA}
      onMapReady={onMapReady}
      onCameraIdle={onCameraIdle}
      {...extra}
      {...more}
    />
  );
  let renderer!: ReturnType<typeof create>;
  await act(async () => {
    renderer = create(element(), { createNodeMock: () => node });
  });
  await settle();
  const map = FakeMap.instances[0];
  // The map's first idle: projection exists, the component reports ready.
  await act(async () => map.fire('idle'));
  onCameraIdle.mockClear();
  return {
    ref,
    map,
    renderer,
    onCameraIdle,
    onMapReady,
    update: (more: Partial<GoogleMapProps>) => act(() => renderer.update(element(more))),
    unmount: () => act(() => renderer.unmount()),
  };
}

describe('GoogleMap (web)', () => {
  it('reports ready after the first idle', async () => {
    const { onMapReady } = await mount();
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('places the zoom controls', async () => {
    const { map } = await mount({ zoomControlsEnabled: true, zoomControlsPosition: 'topRight' });
    expect(map.options).toMatchObject({ zoomControl: true, zoomControlOptions: { position: 3 } });
  });

  it('accepts buildingsEnabled and compassEnabled without passing them to Maps JS', async () => {
    const { map } = await mount({ buildingsEnabled: false, compassEnabled: false });
    expect(map.options).not.toHaveProperty('buildingsEnabled');
    expect(map.options).not.toHaveProperty('compassEnabled');
  });

  it('rejects ref commands once unmounted', async () => {
    const { ref, unmount } = await mount();
    const handle = ref.current!;
    await unmount();
    await expect(handle.getCamera()).rejects.toThrow('unmounted');
  });

  it('rejects an animation still running when the map unmounts, like native', async () => {
    // jsdom has no requestAnimationFrame; step frames by hand.
    const frames: FrameRequestCallback[] = [];
    const original = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (cb) => frames.push(cb);
    try {
      const { ref, map, unmount } = await mount();
      const animation = ref.current!.animateCamera({ zoom: 16 }, { duration: 1000 });
      animation.catch(() => {});
      await settle(); // up to the first frame request
      const zoom = map.getZoom();
      await unmount();
      frames.shift()!(performance.now());
      await expect(animation).rejects.toMatchObject({ code: 'ERR_MAP_UNMOUNTED' });
      // The unmounted map isn't moved any further.
      expect(map.getZoom()).toBe(zoom);
    } finally {
      globalThis.requestAnimationFrame = original;
    }
  });

  it('fits bounds to the size the container has now, not the one it had while hidden', async () => {
    // RN-web lays a hidden screen out at 0×0 and may report the real size only after the fit.
    const container = { clientWidth: 0, clientHeight: 0 };
    const { ref, map } = await mount({}, container);
    container.clientWidth = 256;
    container.clientHeight = 256;

    // 90° of longitude is a quarter of the world: 256 px wide at zoom 2.
    await act(async () =>
      ref.current!.fitBounds(
        [
          { latitude: 0, longitude: -45 },
          { latitude: 0, longitude: 45 },
        ],
        { animated: false }
      )
    );
    await settle();
    expect(map.getZoom()).toBeCloseTo(2);
  });

  it('keeps the last real size when a hidden screen reports a 0×0 layout', async () => {
    const container = { clientWidth: 256, clientHeight: 256 };
    const { ref, map, renderer } = await mount({}, container);

    // The screen is hidden: RN-web lays it out at 0×0 and the container has no size either.
    const [view] = renderer.root.findAll((node) => typeof node.props.onLayout === 'function');
    await act(async () =>
      view!.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 0, height: 0 } } })
    );
    container.clientWidth = 0;
    container.clientHeight = 0;

    await act(async () =>
      ref.current!.fitBounds(
        [
          { latitude: 0, longitude: -45 },
          { latitude: 0, longitude: 45 },
        ],
        { animated: false }
      )
    );
    await settle();
    expect(map.getZoom()).toBeCloseTo(2);
  });

  it('draws markers added while the screen is in the background once it is back', async () => {
    const a = { id: 'a', coordinate: { latitude: 38.7, longitude: -9.1 } };
    const b = { id: 'b', coordinate: { latitude: 38.8, longitude: -9.2 } };
    const container = { clientWidth: 256, clientHeight: 256 };
    const { update } = await mount({ mapId: 'map', markers: [a] }, container);
    expect(FakeMarker.instances).toHaveLength(1);

    container.clientWidth = 0;
    container.clientHeight = 0;
    await act(async () => FakeResizeObserver.resize());
    await update({ markers: [a, b] });
    expect(FakeMarker.instances).toHaveLength(1);

    container.clientWidth = 256;
    container.clientHeight = 256;
    await act(async () => FakeResizeObserver.resize());
    expect(FakeMarker.instances).toHaveLength(2);
  });

  it('waits for the container to have a height before drawing markers', async () => {
    const container = { clientWidth: 256, clientHeight: 0 };
    const markers = [{ id: 'a', coordinate: { latitude: 38.7, longitude: -9.1 } }];
    await mount({ mapId: 'map', markers }, container);
    expect(FakeMarker.instances).toHaveLength(0);

    container.clientHeight = 256;
    await act(async () => FakeResizeObserver.resize());
    expect(FakeMarker.instances).toHaveLength(1);
  });

  describe('userLocation', () => {
    const here = { latitude: 38.7, longitude: -9.1 };
    const visible = { clientWidth: 256, clientHeight: 256 };

    it('draws a non-clickable dot at the position when showsUserLocation is on', async () => {
      await mount({ mapId: 'map', showsUserLocation: true, userLocation: here }, visible);
      expect(FakeMarker.instances).toHaveLength(1);
      const dot = FakeMarker.instances[0];
      expect(dot.position).toEqual({ lat: 38.7, lng: -9.1 });
      expect(dot.gmpClickable).toBe(false);
      expect(dot.zIndex).toBe(0);
      expect(dot.map).not.toBeNull();
      const style = dot.content.style;
      expect(style.width).toBe('16px');
      expect(style.height).toBe('16px');
      expect(style.backgroundColor).toBe('rgb(66, 133, 244)');
      expect(style.border).toBe('2px solid white');
      expect(style.boxShadow).toBe('0 1px 4px rgba(0,0,0,0.3)');
      expect(style.transform).toBe('translateY(8px)');
    });

    it('draws nothing without showsUserLocation or without a position', async () => {
      await mount({ mapId: 'map', userLocation: here }, visible);
      expect(FakeMarker.instances).toHaveLength(0);
      await mount({ mapId: 'map', showsUserLocation: true }, visible);
      expect(FakeMarker.instances).toHaveLength(0);
    });

    it('moves the same marker when the position changes', async () => {
      const { update } = await mount(
        { mapId: 'map', showsUserLocation: true, userLocation: here },
        visible
      );
      await update({ userLocation: { latitude: 40, longitude: -8 } });
      expect(FakeMarker.instances).toHaveLength(1);
      expect(FakeMarker.instances[0].position).toEqual({ lat: 40, lng: -8 });
      expect(FakeMarker.instances[0].map).not.toBeNull();
    });

    it('removes the dot when showsUserLocation turns off, and draws it again when it is back', async () => {
      const { update } = await mount(
        { mapId: 'map', showsUserLocation: true, userLocation: here },
        visible
      );
      await update({ showsUserLocation: false });
      expect(FakeMarker.instances[0].map).toBeNull();
      await update({ showsUserLocation: true });
      expect(FakeMarker.instances).toHaveLength(2);
      expect(FakeMarker.instances[1].map).not.toBeNull();
    });

    it('removes the dot when userLocation is cleared', async () => {
      const { update } = await mount(
        { mapId: 'map', showsUserLocation: true, userLocation: here },
        visible
      );
      await update({ userLocation: undefined });
      expect(FakeMarker.instances[0].map).toBeNull();
    });

    it('removes the dot on unmount', async () => {
      const { unmount } = await mount(
        { mapId: 'map', showsUserLocation: true, userLocation: here },
        visible
      );
      await unmount();
      expect(FakeMarker.instances[0].map).toBeNull();
    });

    it('is drawn once the hidden container is shown', async () => {
      const container = { clientWidth: 0, clientHeight: 0 };
      await mount({ mapId: 'map', showsUserLocation: true, userLocation: here }, container);
      expect(FakeMarker.instances).toHaveLength(0);
      container.clientWidth = 256;
      container.clientHeight = 256;
      await act(async () => FakeResizeObserver.resize());
      expect(FakeMarker.instances).toHaveLength(1);
    });

    it('leaves the consumer markers alone, even one whose id looks like the dot', async () => {
      const onMarkerPress = jest.fn();
      const markers = [
        { id: 'user-location', coordinate: { latitude: 10, longitude: 20 } },
        { id: 'a', coordinate: { latitude: 11, longitude: 21 } },
      ];
      const { update } = await mount(
        { mapId: 'map', markers, onMarkerPress, showsUserLocation: true, userLocation: here },
        visible
      );
      expect(FakeMarker.instances).toHaveLength(3);
      const [first, second] = FakeMarker.instances.filter((m) => m.gmpClickable !== false);
      expect(first.position).toEqual({ lat: 10, lng: 20 });
      await act(async () => first.listeners.get('gmp-click')!());
      await act(async () => second.listeners.get('gmp-click')!());
      expect(onMarkerPress.mock.calls).toEqual([[{ id: 'user-location' }], [{ id: 'a' }]]);

      await update({ showsUserLocation: false });
      expect(first.map).not.toBeNull();
      expect(second.map).not.toBeNull();
    });
  });

  it('mounts where ResizeObserver does not exist, as under jsdom', async () => {
    delete (globalThis as any).ResizeObserver;
    const { onMapReady } = await mount();
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('tells programmatic moves and gestures apart', async () => {
    const { ref, map, onCameraIdle } = await mount();

    await act(async () => ref.current!.animateCamera({ zoom: 14 }, { duration: 0 }));
    await settle();
    expect(onCameraIdle).toHaveBeenLastCalledWith(
      expect.objectContaining({ gesture: false, camera: expect.objectContaining({ zoom: 14 }) })
    );

    await act(async () => map.drag());
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('a move to the current camera does not make the next gesture look programmatic', async () => {
    const { ref, map, onCameraIdle } = await mount();

    await act(async () => ref.current!.animateCamera({ zoom: CAMERA.zoom }, { duration: 0 }));
    await settle();
    expect(onCameraIdle).not.toHaveBeenCalled();

    await act(async () => map.drag());
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });
});
