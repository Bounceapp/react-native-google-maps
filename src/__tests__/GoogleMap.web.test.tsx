import { act, createRef } from 'react';
import { create } from 'react-test-renderer';

import { GoogleMap } from '../components/GoogleMap/GoogleMap.web';
import type { GoogleMapProps, GoogleMapRef } from '../components/GoogleMap/types';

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

  constructor(
    private readonly element: {
      clientWidth: number;
      clientHeight: number;
      style?: { display?: string };
    },
    options: any
  ) {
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

  listenerCount(name: string) {
    return this.listeners.get(name)?.size ?? 0;
  }

  fire(name: string) {
    [...(this.listeners.get(name) ?? [])].forEach((fn) => fn());
  }

  /**
   * Like the real API: only a change makes the map move, and `idle` follows asynchronously. Maps
   * JS ignores a change of about 1e-14 (checked in Chrome) and moves for 1e-13.
   */
  moveCamera(options: any) {
    const next = {
      center: options.center,
      zoom: options.zoom,
      heading: options.heading,
      tilt: options.tilt,
    };
    const now = this.camera;
    const tiny = (a: number, b: number) => Math.abs(a - b) < 5e-14;
    if (
      tiny(next.center.lat, now.center.lat) &&
      tiny(next.center.lng, now.center.lng) &&
      tiny(next.zoom, now.zoom) &&
      tiny(next.heading, now.heading) &&
      tiny(next.tilt, now.tilt)
    )
      return;
    this.camera = next;
    this.fire('bounds_changed');
    setTimeout(() => this.fire('idle'), 0);
  }

  setCenter(center: { lat: number; lng: number }) {
    this.moveCamera({ ...this.camera, center });
  }

  /** A user's scroll-wheel zoom: unlike a drag, no dragstart. */
  scrollZoom() {
    this.camera.zoom += 1;
    this.fire('bounds_changed');
    this.fire('idle');
  }

  /** A user pan, in Maps JS's event order. */
  drag() {
    this.fire('dragstart');
    this.camera.center = { lat: this.camera.center.lat + 1, lng: this.camera.center.lng };
    this.fire('bounds_changed');
    this.fire('dragend');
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
  /** Vector with a mapId, as the real API reports once a vector map has loaded. */
  renderingType: string | undefined;
  getRenderingType() {
    return this.renderingType ?? (this.options.mapId ? 'VECTOR' : 'RASTER');
  }
  /** As Maps JS does once it knows the type, e.g. a mapId map falling back to raster. */
  setRenderingType(type: string) {
    this.renderingType = type;
    this.fire('renderingtype_changed');
  }
  /** Set while Maps JS still has the bounds of a 0×0 container that has just got its size. */
  staleBounds = false;

  /** Like the real API: a point in a 0×0 container; display: none keeps the last bounds. */
  getBounds() {
    const { clientWidth, clientHeight, style } = this.element;
    const span =
      !this.staleBounds && ((clientWidth && clientHeight) || style?.display === 'none') ? 1 : 0;
    return { getNorthEast: () => latLng(span, span), getSouthWest: () => latLng(0, 0) };
  }
  setOptions() {}
}

class FakeMarker {
  static instances: FakeMarker[] = [];
  constructor() {
    FakeMarker.instances.push(this);
  }
  addEventListener() {}
  replaceChildren() {}
  firstElementChild = null;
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
      marker: { AdvancedMarkerElement: FakeMarker, PinElement: class {} },
      ControlPosition: { TOP_LEFT: 1, TOP_RIGHT: 3, LEFT_BOTTOM: 6, RIGHT_BOTTOM: 9 },
      RenderingType: { RASTER: 'RASTER', VECTOR: 'VECTOR' },
      event: {
        addListenerOnce: (map: FakeMap, name: string, fn: Listener) => {
          const listener = map.addListener(name, () => {
            listener.remove();
            fn();
          });
          return listener;
        },
      },
    },
  };
});

const CAMERA = { center: { latitude: 38.72, longitude: -9.14 }, zoom: 12 };
const BOTTOM_64 = { top: 0, right: 0, bottom: 64, left: 0 };
const BOTTOM_128 = { top: 0, right: 0, bottom: 128, left: 0 };

/** Lets pending promises and the fake's idle timers run. */
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

async function mount(
  extra: Partial<GoogleMapProps> = {},
  node: object = { clientWidth: 256, clientHeight: 256 }
) {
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
  it('renders dataSet as data-* attributes on the View', async () => {
    const { renderer } = await mount({ dataSet: { fooBar: 'baz', count: 2 }, className: 'map' });
    const [view] = renderer.root.findAll((node) => node.props['data-foo-bar'] !== undefined);
    expect(view!.props).toMatchObject({ 'data-foo-bar': 'baz', 'data-count': 2 });
    // react-native-web's View takes no className: only its own atomic classes are on the div.
    const classes = renderer.root
      .findAll((node) => typeof node.type === 'string')
      .flatMap((node) => String(node.props.className ?? '').split(' '));
    expect(classes).not.toContain('map');
  });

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

  it('animates across the antimeridian the short way round', async () => {
    const frames: FrameRequestCallback[] = [];
    const original = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (cb) => frames.push(cb);
    try {
      const { ref, map } = await mount({
        initialCamera: { center: { latitude: 0, longitude: 179.5 }, zoom: 8 },
      });
      const animation = ref.current!.animateCamera(
        { center: { latitude: 0, longitude: -179.5 } },
        { duration: 1000 }
      );
      await settle(); // up to the first frame request
      frames.shift()!(performance.now() + 500);
      // Halfway, at the antimeridian, not over Greenwich.
      expect(Math.abs(map.getCenter().lng())).toBeCloseTo(180, 0);
      frames.shift()!(performance.now() + 2000);
      await animation;
    } finally {
      globalThis.requestAnimationFrame = original;
    }
  });

  it('stops a running animation when a later command moves the camera, like native', async () => {
    const frames: FrameRequestCallback[] = [];
    const original = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (cb) => frames.push(cb);
    try {
      const { ref, map } = await mount();
      const first = ref.current!.animateCamera({ zoom: 16 }, { duration: 1000 });
      await settle(); // up to the first frame request
      await act(async () => ref.current!.animateCamera({ zoom: 4 }, { duration: 0 }));
      // Run every frame the first animation asks for, well past its end.
      const end = performance.now() + 2000;
      while (frames.length) frames.shift()!(end);
      // It resolves where the later command left the camera, without moving it any further.
      await expect(first).resolves.toBeUndefined();
      expect(map.getZoom()).toBe(4);
    } finally {
      globalThis.requestAnimationFrame = original;
    }
  });

  it('stops a running animation when the user drags, like Android', async () => {
    const frames: FrameRequestCallback[] = [];
    const original = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (cb) => frames.push(cb);
    try {
      const { ref, map, onCameraIdle } = await mount();
      const move = ref.current!.animateCamera({ zoom: 16 }, { duration: 1000 });
      await settle(); // up to the first frame request
      await act(async () => map.drag());
      const dragged = { ...map.camera };
      const end = performance.now() + 2000;
      while (frames.length) frames.shift()!(end);
      // It settles where the drag left the camera, and the move ends as the user's.
      await expect(move).resolves.toBeUndefined();
      expect(map.camera).toEqual(dragged);
      expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
    } finally {
      globalThis.requestAnimationFrame = original;
    }
  });

  it('ends at an animateCamera asked for right after a fitBounds, like native', async () => {
    const { ref, map } = await mount();
    await act(async () => {
      const fit = ref.current!.fitBounds(
        [
          { latitude: 0, longitude: -45 },
          { latitude: 0, longitude: 45 },
        ],
        { animated: false }
      );
      const move = ref.current!.animateCamera({ zoom: 5 }, { duration: 0 });
      await Promise.all([fit, move]);
    });
    expect(map.getZoom()).toBe(5);
  });

  it('fits bounds to the size the container has now, not the one last measured', async () => {
    // RN-web may report the new size only after the fit.
    const container = { clientWidth: 128, clientHeight: 128 };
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

  it('fits bounds asked for before the map is ready to the size the container has by then', async () => {
    const container = { clientWidth: 0, clientHeight: 0 };
    const ref = createRef<GoogleMapRef>();
    await act(async () => {
      create(<GoogleMap ref={ref} initialCamera={CAMERA} />, { createNodeMock: () => container });
    });
    await settle();
    const map = FakeMap.instances[0]!;
    let fit!: Promise<void>;
    await act(async () => {
      fit = ref.current!.fitBounds(
        [
          { latitude: 0, longitude: -45 },
          { latitude: 0, longitude: 45 },
        ],
        { animated: false }
      );
    });
    container.clientWidth = 256;
    container.clientHeight = 256;
    await act(async () => map.fire('idle'));
    await act(async () => fit);
    await settle();
    // 90° of longitude is a quarter of the world: 256 px wide at zoom 2.
    expect(map.getZoom()).toBeCloseTo(2);
  });

  it('waits for the container to have a size before it reports ready, as native does', async () => {
    // Maps JS fires idle in a container with no size, unless it is display: none.
    const container = { clientWidth: 0, clientHeight: 0 };
    const { ref, map, onMapReady } = await mount({}, container);
    expect(onMapReady).not.toHaveBeenCalled();
    let fit!: Promise<void>;
    await act(async () => {
      fit = ref.current!.fitBounds(
        [
          { latitude: 0, longitude: -45 },
          { latitude: 0, longitude: 45 },
        ],
        { animated: false }
      );
    });

    // Maps JS fires another idle once the container has a size.
    container.clientWidth = 256;
    container.clientHeight = 256;
    await act(async () => map.fire('idle'));
    await act(async () => fit);
    await settle();
    expect(onMapReady).toHaveBeenCalledTimes(1);
    // 90° of longitude is a quarter of the world: 256 px wide at zoom 2.
    expect(map.getZoom()).toBeCloseTo(2);
  });

  it('reports ready when a screen hidden just before the first idle is shown again', async () => {
    // Maps JS fires that idle with no container size, and no idle when the screen is shown.
    const container = { clientWidth: 256, clientHeight: 256, style: { display: '' } };
    const onMapReady = jest.fn();
    const ref = createRef<GoogleMapRef>();
    await act(async () => {
      create(<GoogleMap ref={ref} initialCamera={CAMERA} onMapReady={onMapReady} />, {
        createNodeMock: () => container,
      });
    });
    await settle();
    const map = FakeMap.instances[0]!;
    Object.assign(container, { clientWidth: 0, clientHeight: 0, style: { display: 'none' } });
    await act(async () => map.fire('idle'));
    expect(onMapReady).not.toHaveBeenCalled();
    const camera = ref.current!.getCamera();

    Object.assign(container, { clientWidth: 256, clientHeight: 256, style: { display: '' } });
    await act(async () => FakeResizeObserver.resize());
    expect(onMapReady).toHaveBeenCalledTimes(1);
    await expect(camera).resolves.toMatchObject({ zoom: CAMERA.zoom });
  });

  it('waits for bounds that cover an area before it reports ready', async () => {
    // An idle can come just as a 0×0 container gets its size, before Maps JS has new bounds.
    const container = { clientWidth: 0, clientHeight: 0 };
    const { map, onMapReady } = await mount({}, container);
    Object.assign(container, { clientWidth: 256, clientHeight: 256 });
    map.staleBounds = true;
    await act(async () => map.fire('idle'));
    expect(onMapReady).not.toHaveBeenCalled();

    map.staleBounds = false;
    await act(async () => map.fire('idle'));
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('keeps one idle listener for programmatic moves made while laid out at 0×0', async () => {
    const container = { clientWidth: 256, clientHeight: 256 };
    const { ref, map, unmount } = await mount({}, container);
    const listeners = map.listenerCount('idle');

    Object.assign(container, { clientWidth: 0, clientHeight: 0 });
    for (const zoom of [13, 14, 15]) {
      await act(async () => ref.current!.animateCamera({ zoom }, { duration: 0 }));
      await settle(); // the move's idle, at 0×0
    }
    expect(map.listenerCount('idle')).toBe(listeners + 1);

    await unmount();
    expect(map.listenerCount('idle')).toBe(0);
  });

  it('reports no camera events while the container has no size', async () => {
    // A map mounted or kept in a hidden screen still gets bounds_changed and idle at 0×0.
    const container = { clientWidth: 0, clientHeight: 0 };
    const onCameraMoveStart = jest.fn();
    const { map, onCameraIdle, onMapReady } = await mount({ onCameraMoveStart }, container);
    await act(async () => {
      map.fire('bounds_changed');
      map.fire('idle');
    });
    expect(onCameraMoveStart).not.toHaveBeenCalled();
    expect(onCameraIdle).not.toHaveBeenCalled();

    container.clientWidth = 256;
    container.clientHeight = 256;
    await act(async () => {
      map.fire('bounds_changed');
      map.fire('idle');
    });
    expect(onCameraMoveStart).toHaveBeenCalledTimes(1);
    expect(onCameraIdle).toHaveBeenCalledTimes(1);
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('reports the end of a move made as the screen is hidden with display: none', async () => {
    // Maps JS fires that move's idle with no container size but real bounds, and nothing on show.
    const container = { clientWidth: 256, clientHeight: 256, style: { display: '' } };
    const onCameraMoveStart = jest.fn();
    const { map, onCameraIdle } = await mount({ onCameraMoveStart }, container);
    await act(async () => map.fire('bounds_changed'));
    expect(onCameraMoveStart).toHaveBeenCalledTimes(1);

    Object.assign(container, { clientWidth: 0, clientHeight: 0, style: { display: 'none' } });
    await act(async () => map.fire('idle'));
    expect(onCameraIdle).toHaveBeenCalledTimes(1);

    Object.assign(container, { clientWidth: 256, clientHeight: 256, style: { display: '' } });
    await act(async () => map.drag());
    expect(onCameraMoveStart).toHaveBeenCalledTimes(2);
    expect(onCameraIdle).toHaveBeenCalledTimes(2);
  });

  it('reports the end of a move made as the screen is laid out at 0×0 once it is back', async () => {
    // Maps JS fires that move's idle with bounds that cover nothing, then again on show.
    const container = { clientWidth: 256, clientHeight: 256 };
    const onCameraMoveStart = jest.fn();
    const { map, onCameraIdle } = await mount({ onCameraMoveStart }, container);
    await act(async () => map.fire('bounds_changed'));

    Object.assign(container, { clientWidth: 0, clientHeight: 0 });
    await act(async () => {
      map.fire('bounds_changed');
      map.fire('idle');
    });
    expect(onCameraIdle).not.toHaveBeenCalled();

    Object.assign(container, { clientWidth: 256, clientHeight: 256 });
    await act(async () => {
      map.fire('bounds_changed');
      map.fire('idle');
    });
    expect(onCameraMoveStart).toHaveBeenCalledTimes(1);
    expect(onCameraIdle).toHaveBeenCalledTimes(1);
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

  it('mounts where ResizeObserver does not exist, as under jsdom', async () => {
    delete (globalThis as any).ResizeObserver;
    const { onMapReady } = await mount();
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('runs where __DEV__ is not defined, as outside Expo (Next.js…)', async () => {
    // Loads the API, so the next map's apiKey is a second one.
    await (await mount()).unmount();
    FakeMap.instances = [];
    const polylines: object[] = [];
    (globalThis as any).google.maps.Polyline = class {
      constructor(readonly options: object) {
        polylines.push(this);
      }
      setMap() {}
      setOptions() {}
    };
    const dev = (globalThis as any).__DEV__;
    delete (globalThis as any).__DEV__;
    try {
      // Each prop reaches a development-only warning: a second apiKey, an unknown mapType,
      // markers without a mapId, a duplicate id, and a colour Maps JS can't use.
      const coordinate = { latitude: 38.7, longitude: -9.1 };
      const { onMapReady } = await mount({
        apiKey: 'another key',
        mapType: 'unknown' as any,
        markers: [
          { id: 'a', coordinate },
          { id: 'a', coordinate },
        ],
        polylines: [{ id: 'p', coordinates: [coordinate, coordinate], strokeColor: 'nope' }],
      });
      expect(onMapReady).toHaveBeenCalledTimes(1);
      expect(polylines).toHaveLength(1);
    } finally {
      (globalThis as any).__DEV__ = dev;
    }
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

  it('reports a programmatic move whose idle comes while the screen is laid out at 0×0 as programmatic', async () => {
    // Maps JS fires that move's idle with bounds that cover nothing, then again once it has a size.
    const container = { clientWidth: 256, clientHeight: 256 };
    const onCameraMoveStart = jest.fn();
    const { ref, map, onCameraIdle } = await mount({ onCameraMoveStart }, container);
    await act(async () => ref.current!.animateCamera({ zoom: 14 }, { duration: 0 }));
    expect(onCameraMoveStart).toHaveBeenLastCalledWith({ gesture: false });

    Object.assign(container, { clientWidth: 0, clientHeight: 0 });
    await settle(); // the move's idle, at 0×0
    expect(onCameraIdle).not.toHaveBeenCalled();

    Object.assign(container, { clientWidth: 256, clientHeight: 256 });
    await act(async () => {
      map.fire('bounds_changed');
      map.fire('idle');
    });
    expect(onCameraIdle).toHaveBeenCalledTimes(1);
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: false }));

    await act(async () => map.drag());
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('does not report a container resize as a gesture', async () => {
    const container = { clientWidth: 256, clientHeight: 256 };
    const onCameraMoveStart = jest.fn();
    const { map, onCameraIdle } = await mount({ onCameraMoveStart }, container);

    container.clientWidth = 512;
    await act(async () => {
      map.fire('bounds_changed');
      map.fire('idle');
    });
    expect(onCameraMoveStart).toHaveBeenLastCalledWith({ gesture: false });
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: false }));

    await act(async () => map.drag());
    expect(onCameraMoveStart).toHaveBeenLastCalledWith({ gesture: true });
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('reports a drag that starts before a resize has settled as a gesture', async () => {
    const container = { clientWidth: 256, clientHeight: 256 };
    const { map, onCameraIdle } = await mount({}, container);

    container.clientHeight = 200;
    await act(async () => map.fire('bounds_changed'));
    await act(async () => map.drag());
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('reports a drag as a gesture once a screen hidden before its first idle is shown', async () => {
    const container = { clientWidth: 0, clientHeight: 0, style: { display: 'none' } };
    const onCameraMoveStart = jest.fn();
    const { map, onCameraIdle, onMapReady } = await mount({ onCameraMoveStart }, container);
    Object.assign(container, { clientWidth: 256, clientHeight: 256, style: { display: '' } });
    await act(async () => FakeResizeObserver.resize());
    expect(onMapReady).toHaveBeenCalled();

    await act(async () => map.drag());
    expect(onCameraMoveStart).toHaveBeenLastCalledWith({ gesture: true });
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('reports a drag interrupted by a programmatic move as programmatic', async () => {
    const onCameraMoveStart = jest.fn();
    const { ref, map, onCameraIdle } = await mount({ onCameraMoveStart });

    await act(async () => map.fire('bounds_changed'));
    expect(onCameraMoveStart).toHaveBeenLastCalledWith({ gesture: true });

    await act(async () => ref.current!.animateCamera({ zoom: 14 }, { duration: 0 }));
    await settle();
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: false }));
  });

  it('a move to the current camera does not make the next gesture look programmatic', async () => {
    const { ref, map, onCameraIdle } = await mount();

    await act(async () => ref.current!.animateCamera({ zoom: CAMERA.zoom }, { duration: 0 }));
    await settle();
    expect(onCameraIdle).not.toHaveBeenCalled();

    await act(async () => map.drag());
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('adds the map padding prop to the padding of an animateCamera that has one', async () => {
    const { ref, map } = await mount({ padding: BOTTOM_64 });
    await act(async () =>
      ref.current!.animateCamera(
        { center: { latitude: 0, longitude: 0 }, zoom: 0 },
        { duration: 0, padding: BOTTOM_64 }
      )
    );
    expect(map.camera.center.lat).toBeCloseTo(-66.51, 2);
    expect(map.camera.center.lng).toBeCloseTo(0, 2);
  });

  it('shifts an animateCamera without padding by the map padding prop, like native', async () => {
    const { ref, map } = await mount({ padding: BOTTOM_64 });
    await act(async () =>
      ref.current!.animateCamera(
        { center: { latitude: 0, longitude: 0 }, zoom: 0 },
        { duration: 0 }
      )
    );
    expect(map.camera.center.lat).toBeCloseTo(-40.98, 2);
    expect(map.camera.center.lng).toBeCloseTo(0, 2);
  });

  it("keeps the target when a map with padding moves without a centre, as native's padding does", async () => {
    const { ref, map } = await mount({ padding: BOTTOM_128 });
    await act(async () => ref.current!.animateCamera({ zoom: 13 }, { duration: 0 }));
    await act(async () => ref.current!.animateCamera({ zoom: 14 }, { duration: 0 }));
    expect(map.camera.zoom).toBe(14);
    const { center } = await ref.current!.getCamera();
    expect(center.latitude).toBeCloseTo(CAMERA.center.latitude, 6);
    expect(center.longitude).toBeCloseTo(CAMERA.center.longitude, 6);
  });

  it('puts the initial camera in the middle of the view minus the padding prop', async () => {
    const { ref, map } = await mount({ padding: BOTTOM_128 });
    expect(map.options.center.lat).toBeLessThan(CAMERA.center.latitude);
    const { center } = await ref.current!.getCamera();
    expect(center.latitude).toBeCloseTo(CAMERA.center.latitude, 6);
    expect(center.longitude).toBeCloseTo(CAMERA.center.longitude, 6);
  });

  it("reports the padded target, so feeding the camera back in doesn't move a map with padding", async () => {
    const { ref, map, onCameraIdle } = await mount({ padding: BOTTOM_128 });
    const target = { latitude: 10, longitude: 20 };
    await act(async () => ref.current!.animateCamera({ center: target, zoom: 4 }, { duration: 0 }));
    await settle();
    const { camera } = onCameraIdle.mock.lastCall[0];
    expect(camera.center.latitude).toBeCloseTo(target.latitude, 6);
    expect(camera.center.longitude).toBeCloseTo(target.longitude, 6);

    const shown = { ...map.camera.center };
    for (let i = 0; i < 3; i++) {
      const { center } = await ref.current!.getCamera();
      await act(async () => ref.current!.animateCamera({ center }, { duration: 0 }));
    }
    expect(map.camera.center.lat).toBeCloseTo(shown.lat, 6);
    expect(map.camera.center.lng).toBeCloseTo(shown.lng, 6);
  });

  it('reports the next gesture as one after the camera is fed back into a map with padding', async () => {
    // Re-padding CAMERA's target at zoom 12 is 2 ulps off in latitude, a move Maps JS ignores
    // there (checked in Chrome), so no idle would follow it.
    const onCameraMoveStart = jest.fn();
    const { ref, map, onCameraIdle } = await mount({ padding: BOTTOM_128, onCameraMoveStart });
    const camera = await ref.current!.getCamera();
    await act(async () => ref.current!.animateCamera(camera, { duration: 0 }));
    await settle();

    await act(async () => map.scrollZoom());
    expect(onCameraMoveStart).toHaveBeenLastCalledWith({ gesture: true });
    expect(onCameraIdle).toHaveBeenLastCalledWith(expect.objectContaining({ gesture: true }));
  });

  it('keeps a fitBounds without padding within maxZoom', async () => {
    const { ref, map } = await mount({ maxZoom: 16 });
    await act(async () =>
      ref.current!.fitBounds([{ latitude: 10, longitude: 20 }], { animated: false })
    );
    expect(map.camera.zoom).toBe(16);
  });

  it('keeps a fitBounds without padding within minZoom', async () => {
    const { ref, map } = await mount({ minZoom: 3 });
    const world = [
      { latitude: -60, longitude: -170 },
      { latitude: 60, longitude: 170 },
    ];
    await act(async () => ref.current!.fitBounds(world, { animated: false }));
    expect(map.camera.zoom).toBe(3);
  });

  it("keeps the current centre when animateCamera has padding but no centre, so calls don't drift", async () => {
    const { ref, map } = await mount();
    const padding = BOTTOM_128;
    await act(async () => ref.current!.animateCamera({ zoom: 13 }, { duration: 0, padding }));
    await act(async () => ref.current!.animateCamera({ zoom: 14 }, { duration: 0, padding }));
    expect(map.camera.center.lat).toBeCloseTo(CAMERA.center.latitude, 6);
    expect(map.camera.center.lng).toBeCloseTo(CAMERA.center.longitude, 6);
    expect(map.camera.zoom).toBe(14);
  });

  it('keeps zoom 22, which Maps JS shows, in a padded animateCamera', async () => {
    const { ref, map } = await mount();
    await act(async () =>
      ref.current!.animateCamera(
        { center: { latitude: 0, longitude: 0 }, zoom: 22 },
        { duration: 0, padding: BOTTOM_128 }
      )
    );
    expect(map.camera.zoom).toBe(22);
  });

  it("shifts a raster map's centre north-up, as it ignores the bearing", async () => {
    const { ref, map } = await mount();
    await act(async () =>
      ref.current!.animateCamera(
        { center: { latitude: 0, longitude: 0 }, zoom: 0, bearing: 90 },
        { duration: 0, padding: BOTTOM_128 }
      )
    );
    expect(map.camera.center.lat).toBeCloseTo(-66.51, 2);
    expect(map.camera.center.lng).toBeCloseTo(0, 2);
  });

  it('turns the shift with the bearing on a vector map', async () => {
    const { ref, map } = await mount({ mapId: 'vector' });
    await act(async () =>
      ref.current!.animateCamera(
        { center: { latitude: 0, longitude: 0 }, zoom: 0, bearing: 90 },
        { duration: 0, padding: BOTTOM_128 }
      )
    );
    expect(map.camera.center.lat).toBeCloseTo(0, 2);
    expect(map.camera.center.lng).toBeCloseTo(-90, 2);
  });

  it('shifts the initial camera of a mapId map that falls back to raster north-up', async () => {
    const initialCamera = { ...CAMERA, bearing: 90 };
    const { ref, map } = await mount({ mapId: 'vector', initialCamera, padding: BOTTOM_128 });
    // Shifted with the bearing while the type is unknown.
    expect(map.options.center.lat).toBeCloseTo(CAMERA.center.latitude, 6);
    await act(async () => map.setRenderingType('RASTER'));
    expect(map.camera.center.lat).toBeLessThan(CAMERA.center.latitude);
    expect(map.camera.center.lng).toBeCloseTo(CAMERA.center.longitude, 6);
    const { center } = await ref.current!.getCamera();
    expect(center.latitude).toBeCloseTo(CAMERA.center.latitude, 6);
    expect(center.longitude).toBeCloseTo(CAMERA.center.longitude, 6);
  });

  it("doesn't move a map with a mapId that falls back to raster after the user moved it", async () => {
    const initialCamera = { ...CAMERA, bearing: 90 };
    const { map } = await mount({ mapId: 'vector', initialCamera, padding: BOTTOM_128 });
    map.drag();
    const dragged = { ...map.camera.center };
    await act(async () => map.setRenderingType('RASTER'));
    expect(map.camera.center).toEqual(dragged);
  });

  it('shifts the centre at the zoom the map will show, within maxZoom', async () => {
    const { ref, map } = await mount({ maxZoom: 1 });
    await act(async () =>
      ref.current!.animateCamera(
        { center: { latitude: 0, longitude: 0 }, zoom: 3 },
        { duration: 0, padding: BOTTOM_128 }
      )
    );
    expect(map.camera.zoom).toBe(1);
    expect(map.camera.center.lat).toBeCloseTo(-40.98, 2);
  });
});
