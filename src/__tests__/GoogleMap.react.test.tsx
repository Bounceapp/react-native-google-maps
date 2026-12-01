// The React DOM map (GoogleMap.react.tsx), resolved as Next.js or Vite would: the `react` Jest
// project maps react-native and react-native-web to a module that throws. The map's logic is
// shared with react-native-web and tested in GoogleMap.web.test.tsx; this checks what differs.
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { GoogleMap } from '../components/GoogleMap/GoogleMap';
import { dataAttributes } from '../components/GoogleMap/helpers/dataAttributes';
import { isDev } from '../components/GoogleMap/helpers/dev';
import { flattenStyle } from '../components/GoogleMap/helpers/flattenStyle';
import { processColor } from '../components/GoogleMap/helpers/processColor';
import { resolveIcon } from '../components/GoogleMap/helpers/resolveIcon';
import type { GoogleMapProps, GoogleMapRef } from '../components/GoogleMap/types';

jest.mock('@googlemaps/js-api-loader', () => ({
  setOptions: jest.fn(),
  importLibrary: jest.fn(async () => ({ Map: (globalThis as any).google.maps.Map })),
}));

type Listener = () => void;
const latLng = (lat: number, lng: number) => ({ lat: () => lat, lng: () => lng });

/** Enough of google.maps.Map to become ready and read the camera. */
class FakeMap {
  static instances: FakeMap[] = [];
  private listeners = new Map<string, Set<Listener>>();
  constructor(
    readonly element: HTMLElement,
    readonly options: any
  ) {
    FakeMap.instances.push(this);
    setTimeout(() => this.fire('idle'), 0);
  }
  addListener(name: string, fn: Listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name)!.add(fn);
    return { remove: () => this.listeners.get(name)?.delete(fn) };
  }
  fire(name: string) {
    [...(this.listeners.get(name) ?? [])].forEach((fn) => fn());
  }
  getBounds() {
    return { getNorthEast: () => latLng(1, 1), getSouthWest: () => latLng(0, 0) };
  }
  getCenter() {
    return latLng(this.options.center.lat, this.options.center.lng);
  }
  getZoom() {
    return this.options.zoom;
  }
  getHeading() {
    return 0;
  }
  getTilt() {
    return 0;
  }
  getRenderingType() {
    return 'RASTER';
  }
  setOptions() {}
}

const polygons: { options: any }[] = [];

let root: Root;
let host: HTMLElement;

/** jsdom has no canvas; a browser's normalises any colour it can draw, and ignores the rest. */
const CANVAS_COLOURS: Record<string, string> = { blue: '#0000ff', 'hsl(0, 100%, 50%)': '#ff0000' };

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    let fillStyle = '#000000';
    return {
      get fillStyle() {
        return fillStyle;
      },
      set fillStyle(value: string) {
        if (value === '#000') fillStyle = '#000000';
        else if (value === '#fff') fillStyle = '#ffffff';
        else if (CANVAS_COLOURS[value]) fillStyle = CANVAS_COLOURS[value]!;
      },
    };
  }) as any);
  // jsdom lays nothing out; the map waits for a size.
  jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(256);
  jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(256);
});

beforeEach(() => {
  FakeMap.instances = [];
  polygons.length = 0;
  (globalThis as any).google = {
    maps: {
      Map: FakeMap,
      Polygon: class {
        constructor(readonly options: object) {
          polygons.push(this);
        }
        setMap() {}
        setOptions() {}
      },
      RenderingType: { RASTER: 'RASTER', VECTOR: 'VECTOR' },
      event: { addListenerOnce: () => ({ remove() {} }) },
    },
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const CAMERA = { center: { latitude: 38.72, longitude: -9.14 }, zoom: 12 };

async function mount(extra: Partial<GoogleMapProps> = {}) {
  const ref = createRef<GoogleMapRef>();
  const onMapReady = jest.fn();
  await act(async () => {
    root.render(<GoogleMap ref={ref} initialCamera={CAMERA} onMapReady={onMapReady} {...extra} />);
  });
  // The fake's first idle, a tick after the map is created.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return { ref, onMapReady };
}

describe('GoogleMap (React DOM)', () => {
  it('draws the map in a div that fills a div carrying style and testID', async () => {
    const { onMapReady } = await mount({
      testID: 'map',
      className: 'map large',
      dataSet: { fooBar: 'baz', count: 2, active: true },
      style: [{ height: 300 }, false, [{ width: '50%' }]],
    });

    const outer = host.firstElementChild as HTMLElement;
    expect(outer.dataset.testid).toBe('map');
    expect(outer.className).toBe('map large');
    expect({ ...outer.dataset }).toEqual({
      testid: 'map',
      fooBar: 'baz',
      count: '2',
      active: 'true',
    });
    expect(outer.style.height).toBe('300px');
    expect(outer.style.width).toBe('50%');
    expect(FakeMap.instances).toHaveLength(1);
    expect(FakeMap.instances[0]!.element).toBe(outer.firstElementChild);
    expect(onMapReady).toHaveBeenCalledTimes(1);
  });

  it('answers the ref once ready', async () => {
    const { ref } = await mount();
    const camera = await ref.current!.getCamera();
    expect(camera).toMatchObject({ zoom: 12, bearing: 0, tilt: 0 });
    expect(camera.center.latitude).toBeCloseTo(CAMERA.center.latitude, 9);
    expect(camera.center.longitude).toBeCloseTo(CAMERA.center.longitude, 9);
  });

  it('reads shape colours without react-native', async () => {
    await mount({
      polygons: [
        {
          id: 'p',
          coordinates: [
            { latitude: 0, longitude: 0 },
            { latitude: 1, longitude: 0 },
            { latitude: 0, longitude: 1 },
          ],
          fillColor: 'rgba(255, 0, 0, 0.5)',
          strokeColor: 'blue',
        },
      ],
    });
    expect(polygons).toHaveLength(1);
    expect(polygons[0]!.options).toMatchObject({
      fillColor: '#ff0000',
      fillOpacity: expect.closeTo(0.5, 2),
      strokeColor: '#0000ff',
      strokeOpacity: 1,
    });
  });
});

describe('processColor (web)', () => {
  it.each([
    ['#f00', 0xffff0000],
    ['#F00A', 0xaaff0000],
    ['#00ff00', 0xff00ff00],
    ['#ff000080', 0x80ff0000],
    ['rgb(0, 0, 255)', 0xff0000ff],
    ['rgba(255, 0, 0, 0.5)', 0x80ff0000],
    ['rgb(0 0 255 / 50%)', 0x800000ff],
    ['rgba(100%, 0%, 0%, 1)', 0xffff0000],
    ['transparent', 0],
    ['blue', 0xff0000ff],
    ['hsl(0, 100%, 50%)', 0xffff0000],
  ])('reads %s as React Native does', (color, argb) => {
    expect(processColor(color)).toBe(argb);
  });

  it.each(['nope', '#12', 'rgb(1, 2)', 'rgb(a, b, c)'])("can't read %s", (color) => {
    expect(processColor(color)).toBeUndefined();
  });

  it.each([[0xff0000ff], [{ semantic: ['systemBlue'] }], [null]])(
    "can't read %p, which isn't a string, and doesn't throw",
    (color) => {
      expect(processColor(color as any)).toBeUndefined();
    }
  );
});

describe('isDev (no __DEV__, as in Next.js and Vite)', () => {
  const env = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = env;
  });

  it('follows process.env.NODE_ENV', () => {
    expect(typeof __DEV__).toBe('undefined');
    process.env.NODE_ENV = 'development';
    expect(isDev()).toBe(true);
    process.env.NODE_ENV = 'production';
    expect(isDev()).toBe(false);
  });
});

describe('dataAttributes', () => {
  it('names keys as HTMLElement.dataset does', () => {
    expect(dataAttributes({ fooBar: 'baz', a: 1, isOn: false })).toEqual({
      'data-foo-bar': 'baz',
      'data-a': '1',
      'data-is-on': 'false',
    });
    expect(dataAttributes(undefined)).toEqual({});
  });
});

describe('flattenStyle', () => {
  it('merges nested arrays in order and skips falsy entries', () => {
    expect(flattenStyle([{ flex: 1, height: 10 }, null, [false, { height: 20 }]])).toEqual({
      flex: 1,
      height: 20,
    });
    expect(flattenStyle(undefined)).toEqual({});
  });
});

describe('resolveIcon (React DOM)', () => {
  it('takes { uri } sources and URL strings, not asset numbers', () => {
    expect(resolveIcon({ uri: 'https://x/pin.png', width: 20, height: 30 }, undefined)).toEqual({
      uri: 'https://x/pin.png',
      width: 20,
      height: 30,
      scale: 1,
    });
    expect(resolveIcon('/static/pin.png' as any, { width: 24, height: 24 })).toEqual({
      uri: '/static/pin.png',
      width: 24,
      height: 24,
      scale: 1,
    });
    expect(resolveIcon(7, undefined)).toBeNull();
  });

  it("takes Next.js's imported image, { src, width, height }", () => {
    const image = { src: '/_next/static/media/pin.1a2b.png', width: 40, height: 60 };
    expect(resolveIcon(image, undefined)).toEqual({
      uri: '/_next/static/media/pin.1a2b.png',
      width: 40,
      height: 60,
      scale: 1,
    });
    expect(resolveIcon(image, { width: 20, height: 30 })).toMatchObject({ width: 20, height: 30 });
  });
});
