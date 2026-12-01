import {
  WebMarkerLayer,
  WebShapeLayer,
  circleOptions,
  cssColor,
  polygonOptions,
  polylineOptions,
} from '../components/GoogleMap/helpers/webLayers';
import { toWireViewNodes, type WireMarker } from '../components/GoogleMap/helpers/wire';

// Minimal fakes of the Maps JS API objects the layers touch.
class FakeAdvancedMarker extends EventTarget {
  map: unknown;
  position: unknown;
  zIndex = 0;
  title = '';
  gmpClickable = true;
  collisionBehavior: string | undefined;
  private readonly host = document.createElement('div');
  constructor(options: { map: unknown }) {
    super();
    this.map = options.map;
    created.push(this);
  }
  replaceChildren(...nodes: Node[]) {
    this.host.replaceChildren(...nodes);
  }
  get firstElementChild() {
    return this.host.firstElementChild;
  }
  /** The element the marker shows, for assertions. */
  get content() {
    return this.host.firstElementChild as HTMLElement | null;
  }
}
/** Maps JS's PinElement is a custom element (`<gmp-pin>`). */
class FakePin extends HTMLElement {}
customElements.define('fake-pin', FakePin);
class FakeShape {
  options: Record<string, unknown>;
  constructor(options: Record<string, unknown>) {
    this.options = options;
  }
  setOptions(options: Record<string, unknown>) {
    this.options = { ...this.options, ...options };
  }
  setMap(map: unknown) {
    this.options.map = map;
  }
}

let created: FakeAdvancedMarker[] = [];

/** jsdom has no PointerEvent; the layer only reads `pointerType`. */
function pointer(type: string, pointerType = 'mouse') {
  return Object.assign(new Event(type), { pointerType });
}
const map = {} as google.maps.Map;

beforeEach(() => {
  created = [];
  (globalThis as any).google = {
    maps: {
      Size: class {
        constructor(
          public width: number,
          public height: number
        ) {}
      },
      Point: class {
        constructor(
          public x: number,
          public y: number
        ) {}
      },
      marker: { AdvancedMarkerElement: FakeAdvancedMarker, PinElement: FakePin },
      event: { clearInstanceListeners: jest.fn() },
    },
  };
});

function wire(overrides: Partial<WireMarker> = {}): WireMarker {
  return {
    id: 'a',
    latitude: 1,
    longitude: 2,
    icon: { uri: 'https://x/pin.png', width: 20, height: 30, scale: 1 },
    iconView: [],
    appearAnimation: 'none',
    disappearAnimation: 'none',
    anchorX: 0.5,
    anchorY: 0.5,
    zIndex: 0,
    opacity: 1,
    rotation: 0,
    flat: false,
    tappable: true,
    accessibilityLabel: 'Store A',
    collisionBehavior: null,
    ...overrides,
  };
}

describe('WebMarkerLayer (advanced markers)', () => {
  it('creates a marker with an image shifted onto the anchor', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    const marker = created[0];
    expect(marker.position).toEqual({ lat: 1, lng: 2 });
    expect(marker.title).toBe('Store A');
    const img = marker.content as HTMLImageElement;
    expect(img.src).toBe('https://x/pin.png');
    expect(img.width).toBe(20);
    // Content is anchored at its bottom centre by the API; (0.5, 0.5) moves it down by half its height.
    expect(img.style.transform).toBe('translate(0px, 15px) rotate(0deg)');
  });

  it('styles the default pin of a marker without an icon', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ icon: null, opacity: 0.3, rotation: 90 })], []);
    const pin = created[0].content;
    expect(pin).toBeInstanceOf(FakePin);
    expect(pin!.style.opacity).toBe('0.3');
    expect(pin!.style.transform).toBe('translate(0px, 0px) rotate(90deg)');
  });

  it('swaps an icon for the default pin when the icon goes', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    layer.apply([wire({ icon: null })], []);
    expect(created[0].content).toBeInstanceOf(FakePin);
  });

  it('reports presses by id and respects tappable', () => {
    const onPress = jest.fn();
    const layer = new WebMarkerLayer(map, onPress);
    layer.apply([wire()], []);
    created[0].dispatchEvent(new Event('gmp-click'));
    expect(onPress).toHaveBeenCalledWith('a');

    layer.apply([wire({ tappable: false })], []);
    created[0].dispatchEvent(new Event('gmp-click'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(created[0].gmpClickable).toBe(false);
  });

  it('reports the tappable marker under the mouse, and null when it leaves', () => {
    const onHover = jest.fn();
    const layer = new WebMarkerLayer(map, jest.fn(), onHover);
    layer.apply([wire(), wire({ id: 'b' }), wire({ id: 'c', tappable: false })], []);
    const [a, b, c] = created;

    a.dispatchEvent(pointer('pointerenter'));
    a.dispatchEvent(pointer('pointerleave'));
    b.dispatchEvent(pointer('pointerenter'));
    c.dispatchEvent(pointer('pointerenter'));
    c.dispatchEvent(pointer('pointerleave'));
    expect(onHover.mock.calls).toEqual([['a'], [null], ['b']]);
  });

  it('ignores touch and pen pointers', () => {
    const onHover = jest.fn();
    new WebMarkerLayer(map, jest.fn(), onHover).apply([wire()], []);
    created[0].dispatchEvent(pointer('pointerenter', 'touch'));
    created[0].dispatchEvent(pointer('pointerenter', 'pen'));
    expect(onHover).not.toHaveBeenCalled();
  });

  it('reports null when the hovered marker is removed or made untappable', () => {
    const onHover = jest.fn();
    const layer = new WebMarkerLayer(map, jest.fn(), onHover);
    layer.apply([wire(), wire({ id: 'b' })], []);
    created[0].dispatchEvent(pointer('pointerenter'));
    layer.apply([wire({ tappable: false })], []);
    created[1].dispatchEvent(pointer('pointerenter'));
    layer.apply([], ['b']);
    // The removed marker's own leave, if the browser sends one, reports nothing more.
    created[1].dispatchEvent(pointer('pointerleave'));
    expect(onHover.mock.calls).toEqual([['a'], [null], ['b'], [null]]);
  });

  it('updates in place and keeps the image element when the icon is unchanged', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    const img = created[0].content;
    layer.apply([wire({ latitude: 5, zIndex: 3 })], []);
    expect(created).toHaveLength(1);
    expect(created[0].content).toBe(img);
    expect(created[0].position).toEqual({ lat: 5, lng: 2 });
    expect(created[0].zIndex).toBe(3);
  });

  it('swaps the image when the icon changes', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    const img = created[0].content;
    layer.apply(
      [wire({ icon: { uri: 'https://x/focused.png', width: 40, height: 40, scale: 1 } })],
      []
    );
    expect(created[0].content).not.toBe(img);
    expect((created[0].content as HTMLImageElement).src).toBe('https://x/focused.png');
  });

  it('hides an icon that fails to load instead of a broken-image placeholder', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    const img = created[0].content as HTMLImageElement;
    expect(img.style.visibility).toBe('');
    img.dispatchEvent(new Event('error'));
    expect(img.style.visibility).toBe('hidden');
  });

  it('maps collisionBehavior, required by default', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    expect(created[0].collisionBehavior).toBe('REQUIRED');
    layer.apply([wire({ collisionBehavior: 'requiredAndHidesOptional' })], []);
    expect(created[0].collisionBehavior).toBe('REQUIRED_AND_HIDES_OPTIONAL');
  });

  it('removes markers from the map', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    layer.apply([], ['a']);
    expect(created[0].map).toBeNull();
  });

  it('clear removes everything', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ id: 'a' }), wire({ id: 'b' })], []);
    layer.clear();
    expect(created.every((m) => m.map === null)).toBe(true);
  });
});

describe('WebMarkerLayer fade-out', () => {
  // A controllable Web Animation: the test settles `finished` the way the browser would.
  let animations: { keyframes: unknown; options: unknown; cancel: jest.Mock; finish: () => void }[];
  beforeEach(() => {
    animations = [];
    (HTMLElement.prototype as any).animate = function (keyframes: unknown, options: unknown) {
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const finished = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      const animation = {
        keyframes,
        options,
        finished,
        cancel: jest.fn(() => reject(new DOMException('cancelled', 'AbortError'))),
        finish: () => resolve(),
      };
      animations.push(animation);
      return animation;
    };
  });
  afterEach(() => {
    delete (HTMLElement.prototype as any).animate;
    delete (window as any).matchMedia;
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('removes at once by default, without animating', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire()], []);
    layer.apply([], ['a']);
    expect(created[0].map).toBeNull();
    expect(animations).toHaveLength(0);
  });

  it('fades the content out and only then takes the marker off the map', async () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ disappearAnimation: 'fade' })], []);
    layer.apply([], ['a']);
    expect(animations[0].keyframes).toEqual([{ opacity: '1' }, { opacity: 0 }]);
    expect(animations[0].options).toEqual({ duration: 150, easing: 'ease-in', fill: 'forwards' });
    expect(created[0].map).toBe(map);
    animations[0].finish();
    await settle();
    expect(created[0].map).toBeNull();
  });

  it('fades out the default pin of a marker without an icon', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ icon: null, disappearAnimation: 'fade' })], []);
    layer.apply([], ['a']);
    expect(animations).toHaveLength(1);
    expect(created[0].map).toBe(map);
  });

  it('takes no presses while fading', () => {
    const onPress = jest.fn();
    const layer = new WebMarkerLayer(map, onPress);
    layer.apply([wire({ disappearAnimation: 'fade' })], []);
    layer.apply([], ['a']);
    expect(created[0].gmpClickable).toBe(false);
    created[0].dispatchEvent(new Event('gmp-click'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('re-adding mid-fade stops it and keeps the same marker, as an instant removal would end', async () => {
    const onPress = jest.fn();
    const layer = new WebMarkerLayer(map, onPress);
    layer.apply([wire({ disappearAnimation: 'fade' })], []);
    const img = created[0].content;
    layer.apply([], ['a']);
    layer.apply([wire({ disappearAnimation: 'fade', zIndex: 2 })], []);
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(created).toHaveLength(1);
    expect(created[0].content).toBe(img);
    expect(created[0].zIndex).toBe(2);
    expect(created[0].gmpClickable).toBe(true);
    await settle();
    expect(created[0].map).toBe(map);
    created[0].dispatchEvent(new Event('gmp-click'));
    expect(onPress).toHaveBeenCalledWith('a');
  });

  it("a finished fade can't remove the marker once it is back", async () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ disappearAnimation: 'fade' })], []);
    layer.apply([], ['a']);
    animations[0].finish();
    layer.apply([wire({ disappearAnimation: 'fade' })], []);
    await settle();
    expect(created[0].map).toBe(map);
  });

  it('clear drops fading markers at once', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ id: 'a', disappearAnimation: 'fade' }), wire({ id: 'b' })], []);
    layer.apply([], ['a']);
    layer.clear();
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(created.every((m) => m.map === null)).toBe(true);
  });

  it('removes at once with reduced motion', () => {
    (window as any).matchMedia = (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    });
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([wire({ disappearAnimation: 'fade' })], []);
    layer.apply([], ['a']);
    expect(animations).toHaveLength(0);
    expect(created[0].map).toBeNull();
  });
});

describe('WebMarkerLayer iconView', () => {
  const pill = toWireViewNodes({
    type: 'view',
    style: {
      flexDirection: 'row',
      gap: 4,
      padding: 8,
      backgroundColor: 'rgba(0,0,255,0.5)',
      borderRadius: 99,
    },
    children: [
      {
        type: 'image',
        source: { uri: 'https://x/walk.png' },
        style: { width: 16, height: 16, tintColor: '#ffffff' },
      },
      {
        type: 'text',
        text: '5 min',
        style: { color: '#ffffff', fontFamily: 'Inter', lineHeight: 21 },
      },
    ],
  });
  const viewMarker = (overrides: Partial<WireMarker> = {}) =>
    wire({ icon: null, iconView: pill, anchorX: 0.5, anchorY: 1, ...overrides });

  let animate: jest.Mock;
  beforeEach(() => {
    animate = jest.fn();
    (HTMLElement.prototype as any).animate = animate;
  });
  afterEach(() => {
    delete (HTMLElement.prototype as any).animate;
    delete (window as any).matchMedia;
  });

  it('builds the view as centred flexbox, the image tinted through a mask', () => {
    new WebMarkerLayer(map, jest.fn()).apply([viewMarker()], []);
    const root = created[0].content as HTMLElement;
    expect(root.style.display).toBe('flex');
    expect(root.style.flexDirection).toBe('row');
    expect(root.style.alignItems).toBe('center');
    expect(root.style.gap).toBe('4px');
    expect(root.style.paddingLeft).toBe('8px');
    expect(root.style.borderRadius).toBe('99px');
    const [icon, label] = Array.from(root.children) as HTMLElement[];
    expect(icon.style.maskImage).toBe('url("https://x/walk.png")');
    expect(icon.style.width).toBe('16px');
    expect(label.textContent).toBe('5 min');
    expect(label.style.whiteSpace).toBe('nowrap');
    expect(label.style.fontFamily).toBe('Inter');
    expect(label.style.lineHeight).toBe('21px');
  });

  it('shifts a view onto its anchor by percentages of its own size', () => {
    new WebMarkerLayer(map, jest.fn()).apply([viewMarker({ anchorX: 0, anchorY: 0.5 })], []);
    expect((created[0].content as HTMLElement).style.transform).toBe(
      'translate(50%, 50%) rotate(0deg)'
    );
  });

  it('keeps the element while the tree is equal and rebuilds it when it changes', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([viewMarker()], []);
    const first = created[0].content;
    layer.apply(
      [viewMarker({ iconView: toWireViewNodes({ type: 'view', children: [] }), zIndex: 1 })],
      []
    );
    expect(created[0].content).not.toBe(first);
    const second = created[0].content;
    layer.apply(
      [viewMarker({ iconView: toWireViewNodes({ type: 'view', children: [] }), zIndex: 2 })],
      []
    );
    expect(created[0].content).toBe(second);
  });

  it('pops in from 60%, centred on the coordinate, when first added', () => {
    new WebMarkerLayer(map, jest.fn()).apply([viewMarker({ appearAnimation: 'pop' })], []);
    // Anchored at the bottom centre, so the centre starts half the height lower.
    expect(animate).toHaveBeenCalledWith(
      [
        { transform: 'translate(0%, 0%) rotate(0deg) translate(0%, 50%) scale(0.6)', opacity: 0 },
        { transform: 'translate(0%, 0%) rotate(0deg)', opacity: 1 },
      ],
      { duration: 150, easing: 'ease-out' }
    );
  });

  it('fades in by opacity only, to the marker opacity, on the first appearance', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([viewMarker({ appearAnimation: 'fade', opacity: 0.8 })], []);
    layer.apply([viewMarker({ appearAnimation: 'fade', opacity: 0.8, zIndex: 3 })], []);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 0.8 }], {
      duration: 150,
      easing: 'ease-out',
    });
  });

  it('ends the fade-in when the opacity changes, not on other changes', () => {
    const cancel = jest.fn();
    animate.mockReturnValue({ cancel });
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([viewMarker({ appearAnimation: 'fade', opacity: 1 })], []);
    layer.apply([viewMarker({ appearAnimation: 'fade', opacity: 1, rotation: 90 })], []);
    expect(cancel).not.toHaveBeenCalled();
    layer.apply([viewMarker({ appearAnimation: 'fade', opacity: 0.3, rotation: 90 })], []);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect((created[0].content as HTMLElement).style.opacity).toBe('0.3');
  });

  it('ends the pop when its anchor changes', () => {
    const cancel = jest.fn();
    animate.mockReturnValue({ cancel });
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([viewMarker({ appearAnimation: 'pop' })], []);
    layer.apply([viewMarker({ appearAnimation: 'pop', zIndex: 3 })], []);
    expect(cancel).not.toHaveBeenCalled();
    layer.apply([viewMarker({ appearAnimation: 'pop', zIndex: 3, anchorY: 0.5 })], []);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('does not fade in with reduced motion', () => {
    (window as any).matchMedia = (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    });
    new WebMarkerLayer(map, jest.fn()).apply([viewMarker({ appearAnimation: 'fade' })], []);
    expect(animate).not.toHaveBeenCalled();
  });

  it('pops only on the first appearance, and not with reduced motion', () => {
    const layer = new WebMarkerLayer(map, jest.fn());
    layer.apply([viewMarker({ appearAnimation: 'pop' })], []);
    layer.apply([viewMarker({ appearAnimation: 'pop', zIndex: 3 })], []);
    expect(animate).toHaveBeenCalledTimes(1);

    (window as any).matchMedia = (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
    });
    layer.apply([viewMarker({ id: 'b', appearAnimation: 'pop' })], []);
    expect(animate).toHaveBeenCalledTimes(1);
  });
});

describe('polylines', () => {
  const coordinates = [
    { latitude: 1, longitude: 2 },
    { latitude: 3, longitude: 4 },
  ];

  it('draws a solid line', () => {
    expect(polylineOptions({ id: 'p', coordinates, color: '#f00', width: 3 })).toMatchObject({
      path: [
        { lat: 1, lng: 2 },
        { lat: 3, lng: 4 },
      ],
      strokeColor: '#f00',
      strokeOpacity: 1,
      strokeWeight: 3,
      clickable: false,
      icons: [],
    });
  });

  it('draws dashes as repeated symbols on an invisible line', () => {
    const options = polylineOptions({
      id: 'p',
      coordinates,
      color: '#f00',
      width: 4,
      dashPattern: [8, 6],
    });
    expect(options.strokeOpacity).toBe(0);
    expect(options.icons).toEqual([
      {
        icon: {
          path: 'M 0,0 0,2',
          strokeColor: '#f00',
          strokeOpacity: 1,
          strokeWeight: 4,
          scale: 4,
        },
        offset: '0',
        repeat: '14px',
      },
    ]);
  });

  it('applies diffs', () => {
    const layer = new WebShapeLayer(map, (o) => new FakeShape(o as any), polylineOptions);
    layer.apply([{ id: 'p', coordinates }], []);
    const line = (layer as any).shapes.get('p') as FakeShape;
    expect(line.options).toMatchObject({ map, strokeWeight: 4 });
    layer.apply([{ id: 'p', coordinates, width: 9 }], []);
    expect((layer as any).shapes.get('p')).toBe(line);
    expect(line.options.strokeWeight).toBe(9);
    layer.apply([], ['p']);
    expect(line.options.map).toBeNull();
  });

  it('clear removes everything', () => {
    const layer = new WebShapeLayer(map, (o) => new FakeShape(o as any), polylineOptions);
    layer.apply(
      [
        { id: 'a', coordinates },
        { id: 'b', coordinates },
      ],
      []
    );
    const shapes = [...(layer as any).shapes.values()] as FakeShape[];
    layer.clear();
    expect(shapes.every((s) => s.options.map === null)).toBe(true);
  });
});

describe('polygons and circles', () => {
  // Counter-clockwise outline (in lng/lat), and a hole inside it.
  const outer = [0, 0, 0, 4, 4, 4, 4, 0];
  const hole = [1, 1, 1, 2, 2, 2, 2, 1];
  const polygon = {
    id: 'area',
    coordinates: outer,
    holes: [hole],
    fillColor: 0x800000ff,
    strokeColor: 0xffff0000,
    strokeWidth: 2,
    geodesic: false,
    zIndex: 1,
  };

  it('splits ARGB into a CSS colour and an opacity', () => {
    expect(cssColor(0xffff0000)).toEqual({ color: '#ff0000', opacity: 1 });
    expect(cssColor(0x800000ff)).toEqual({ color: '#0000ff', opacity: 128 / 255 });
    expect(cssColor(0)).toEqual({ color: '#000000', opacity: 0 });
    // Android-style signed ints are the same colour.
    expect(cssColor(0xff00ff00 | 0)).toEqual({ color: '#00ff00', opacity: 1 });
  });

  it('maps a polygon, not clickable', () => {
    expect(polygonOptions(polygon)).toMatchObject({
      paths: [
        [
          { lat: 0, lng: 0 },
          { lat: 0, lng: 4 },
          { lat: 4, lng: 4 },
          { lat: 4, lng: 0 },
        ],
        expect.any(Array),
      ],
      fillColor: '#0000ff',
      fillOpacity: 128 / 255,
      strokeColor: '#ff0000',
      strokeOpacity: 1,
      strokeWeight: 2,
      zIndex: 1,
      clickable: false,
    });
  });

  it('turns holes against the outline so the JS API cuts them out', () => {
    // The hole above winds the same way as the outline, so it's reversed.
    const sameWay = polygonOptions(polygon).paths as google.maps.LatLngLiteral[][];
    expect(sameWay[1]).toEqual([
      { lat: 2, lng: 1 },
      { lat: 2, lng: 2 },
      { lat: 1, lng: 2 },
      { lat: 1, lng: 1 },
    ]);
    // A hole that already winds the other way is left alone.
    const reversed = [2, 1, 2, 2, 1, 2, 1, 1];
    const otherWay = polygonOptions({ ...polygon, holes: [reversed] })
      .paths as google.maps.LatLngLiteral[][];
    expect(otherWay[1][0]).toEqual({ lat: 2, lng: 1 });
  });

  it('maps a circle, not clickable', () => {
    expect(
      circleOptions({
        id: 'c',
        latitude: 1,
        longitude: 2,
        radius: 500,
        fillColor: 0,
        strokeColor: 0xff000000,
        strokeWidth: 1,
        zIndex: 0,
      })
    ).toEqual({
      center: { lat: 1, lng: 2 },
      radius: 500,
      fillColor: '#000000',
      fillOpacity: 0,
      strokeColor: '#000000',
      strokeOpacity: 1,
      strokeWeight: 1,
      zIndex: 0,
      clickable: false,
    });
  });
});
