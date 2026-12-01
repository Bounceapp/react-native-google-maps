/// <reference types="google.maps" />
import type { CollisionBehavior, PolylineData } from '../../../types';
import { isDeepEqual } from './diff';
import { iconViewElement } from './webMarkerView';
import type { WireCircle, WireMarker, WirePolygon } from './wire';

const COLLISION_BEHAVIORS: Record<CollisionBehavior, google.maps.CollisionBehavior> = {
  required: 'REQUIRED' as google.maps.CollisionBehavior,
  requiredAndHidesOptional: 'REQUIRED_AND_HIDES_OPTIONAL' as google.maps.CollisionBehavior,
  optionalAndHidesLowerPriority:
    'OPTIONAL_AND_HIDES_LOWER_PRIORITY' as google.maps.CollisionBehavior,
};

/**
 * Applies marker diffs to the Maps JS API as AdvancedMarkerElements (DOM markers), which need a
 * mapId. The legacy google.maps.Marker is deprecated, so there is no fallback to it.
 */
export class WebMarkerLayer {
  private markers = new Map<
    string,
    { marker: google.maps.marker.AdvancedMarkerElement; data: WireMarker }
  >();
  /** Markers fading out: off `markers` (so they take no presses), back in if their id is re-added. */
  private fading = new Map<
    string,
    { marker: google.maps.marker.AdvancedMarkerElement; data: WireMarker; animation: Animation }
  >();
  /** The appear animation each marker's content element played, so a change can end it. */
  private appearing = new WeakMap<HTMLElement, Animation>();
  /** The tappable marker under the mouse, as last reported to `onHover`. */
  private hovered: string | null = null;

  constructor(
    private readonly map: google.maps.Map,
    private readonly onPress: (id: string) => void,
    private readonly onHover: (id: string | null) => void = () => {}
  ) {}

  apply(upserts: WireMarker[], removes: string[]) {
    for (const id of removes) this.remove(id);
    for (const data of upserts) {
      const existing = this.markers.get(data.id) ?? this.stopFade(data.id);
      if (existing) {
        this.update(existing.marker, data, existing.data);
        existing.data = data;
      } else {
        this.markers.set(data.id, { marker: this.create(data), data });
      }
    }
  }

  /** Removes every marker at once, fading ones included (the map is going). */
  clear() {
    this.hovered = null;
    for (const id of this.fading.keys()) this.stopFade(id)!.marker.map = null;
    for (const { marker } of this.markers.values()) marker.map = null;
    this.markers.clear();
  }

  private create(data: WireMarker) {
    const marker = new google.maps.marker.AdvancedMarkerElement({ map: this.map });
    marker.addEventListener('gmp-click', () => {
      const current = this.markers.get(data.id)?.data;
      if (current?.tappable) this.onPress(data.id);
    });
    // Mouse only: a touch also fires pointer events, and a hover state opened on touchstart
    // would land before the tap.
    marker.addEventListener('pointerenter', (event) => {
      const current = this.markers.get(data.id)?.data;
      if ((event as PointerEvent).pointerType === 'mouse' && current?.tappable) {
        this.setHovered(data.id);
      }
    });
    marker.addEventListener('pointerleave', (event) => {
      if ((event as PointerEvent).pointerType === 'mouse' && this.hovered === data.id) {
        this.setHovered(null);
      }
    });
    this.update(marker, data, undefined);
    return marker;
  }

  private update(
    marker: google.maps.marker.AdvancedMarkerElement,
    data: WireMarker,
    previous: WireMarker | undefined
  ) {
    marker.position = { lat: data.latitude, lng: data.longitude };
    marker.zIndex = data.zIndex;
    marker.title = data.accessibilityLabel ?? '';
    marker.gmpClickable = data.tappable;
    if (!data.tappable && this.hovered === data.id) this.setHovered(null);
    marker.collisionBehavior =
      COLLISION_BEHAVIORS[(data.collisionBehavior as CollisionBehavior | null) ?? 'required'];
    const hasView = data.iconView.length > 0;
    const iconChanged =
      !previous ||
      previous.icon?.uri !== data.icon?.uri ||
      previous.icon?.width !== data.icon?.width ||
      previous.icon?.height !== data.icon?.height ||
      !isDeepEqual(previous.iconView, data.iconView);
    // The marker's child is its content.
    if (iconChanged) marker.replaceChildren(iconElement(data));
    const content = contentOf(marker);
    if (content) {
      // AdvancedMarkerElement anchors content at its bottom centre; shift it to our anchor. A
      // view's size is only known after layout, so it shifts by percentages of its own size.
      const transform = hasView
        ? `translate(${(0.5 - data.anchorX) * 100}%, ${(1 - data.anchorY) * 100}%) rotate(${data.rotation}deg)`
        : `translate(${(0.5 - data.anchorX) * (data.icon?.width ?? 0)}px, ${(1 - data.anchorY) * (data.icon?.height ?? 0)}px) rotate(${data.rotation}deg)`;
      content.style.transform = transform;
      content.style.opacity = String(data.opacity);
      // A change to what an appear animation drives lands at once, not when the animation (still
      // running towards the old values) ends.
      if (
        previous &&
        (previous.opacity !== data.opacity ||
          (data.appearAnimation === 'pop' &&
            (previous.anchorX !== data.anchorX ||
              previous.anchorY !== data.anchorY ||
              previous.rotation !== data.rotation)))
      ) {
        this.appearing.get(content)?.cancel();
      }
      if (!previous) {
        let appear: Animation | undefined;
        if (data.appearAnimation === 'pop') appear = pop(content, transform, data);
        else if (data.appearAnimation === 'fade') appear = fadeIn(content, data);
        if (appear) this.appearing.set(content, appear);
      }
    }
  }

  private remove(id: string) {
    const entry = this.markers.get(id);
    if (!entry) return;
    this.markers.delete(id);
    if (this.hovered === id) this.setHovered(null);
    const animation =
      entry.data.disappearAnimation === 'fade' ? fadeOut(contentOf(entry.marker)) : null;
    if (!animation) {
      entry.marker.map = null;
      return;
    }
    entry.marker.gmpClickable = false;
    this.fading.set(id, { ...entry, animation });
    animation.finished.then(
      () => {
        if (this.fading.get(id)?.animation !== animation) return;
        this.fading.delete(id);
        entry.marker.map = null;
      },
      // Cancelled: the marker was added back or cleared.
      () => {}
    );
  }

  private setHovered(id: string | null) {
    if (this.hovered === id) return;
    this.hovered = id;
    this.onHover(id);
  }

  /** Stops a fade-out and hands the marker back, as it was before the fade. */
  private stopFade(id: string) {
    const entry = this.fading.get(id);
    if (!entry) return undefined;
    this.fading.delete(id);
    entry.animation.cancel();
    entry.marker.gmpClickable = entry.data.tappable;
    const back = { marker: entry.marker, data: entry.data };
    this.markers.set(id, back);
    return back;
  }
}

/** The element a marker shows: its child, set by `update` (a pin when it has no icon). */
function contentOf(marker: google.maps.marker.AdvancedMarkerElement): HTMLElement | null {
  const child = marker.firstElementChild;
  return child instanceof HTMLElement ? child : null;
}

/**
 * The element a marker shows. Without an icon, the default pin, as an explicit child: the pin Maps
 * JS shows for a childless marker isn't one, so it couldn't be styled or animated.
 */
function iconElement(data: WireMarker): HTMLElement {
  if (data.iconView.length > 0) return iconViewElement(data.iconView);
  if (data.icon) return image(data);
  return new google.maps.marker.PinElement();
}

function image(data: WireMarker): HTMLImageElement {
  const img = document.createElement('img');
  img.src = data.icon!.uri;
  img.alt = data.accessibilityLabel ?? '';
  img.draggable = false;
  if (data.icon!.width) img.width = data.icon!.width;
  if (data.icon!.height) img.height = data.icon!.height;
  // Like the native SDKs here: no broken-image placeholder for an icon that can't be loaded.
  img.addEventListener('error', () => (img.style.visibility = 'hidden'));
  return img;
}

/**
 * The `pop` appear animation: from 60% size and transparent, centred on the coordinate, to rest.
 * Translating by the anchor's offset from the centre (percentages of the element's own size)
 * puts the centre where the anchor sits at rest.
 */
function pop(element: HTMLElement, rest: string, data: WireMarker): Animation | undefined {
  if (typeof element.animate !== 'function') return undefined;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
  const from = `${rest} translate(${(data.anchorX - 0.5) * 100}%, ${(data.anchorY - 0.5) * 100}%) scale(${POP_FROM_SCALE})`;
  return element.animate(
    [
      { transform: from, opacity: 0 },
      { transform: rest, opacity: data.opacity },
    ],
    { duration: POP_DURATION_MS, easing: 'ease-out' }
  );
}

const POP_DURATION_MS = 150;
const POP_FROM_SCALE = 0.6;

/** The `fade` appear animation: opacity only, on the content element like the pop. */
function fadeIn(element: HTMLElement, data: WireMarker): Animation | undefined {
  if (typeof element.animate !== 'function') return undefined;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
  return element.animate([{ opacity: 0 }, { opacity: data.opacity }], {
    duration: FADE_DURATION_MS,
    easing: 'ease-out',
  });
}

/**
 * The `fade` disappear animation, on the content element like the pop: the browser runs an opacity
 * animation on the compositor. No `will-change`: promoting every marker to its own layer cost more
 * than it saved when measured (docs/DESIGN.md).
 */
function fadeOut(element: HTMLElement | null): Animation | null {
  if (!element || typeof element.animate !== 'function') return null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  // From the opacity shown now, which an appear animation may still be running.
  return element.animate([{ opacity: getComputedStyle(element).opacity || '1' }, { opacity: 0 }], {
    duration: FADE_DURATION_MS,
    easing: 'ease-in',
    fill: 'forwards',
  });
}

const FADE_DURATION_MS = 150;

type Shape<Options> = {
  setOptions(options: Options): void;
  setMap(map: google.maps.Map | null): void;
};

/** Applies diffs of an id-keyed shape type (polylines, polygons, circles) to the Maps JS API. */
export class WebShapeLayer<Data extends { id: string }, Options> {
  private shapes = new Map<string, Shape<Options>>();

  constructor(
    private readonly map: google.maps.Map,
    private readonly create: (options: Options) => Shape<Options>,
    private readonly options: (data: Data) => Options
  ) {}

  apply(upserts: Data[], removes: string[]) {
    for (const id of removes) {
      this.shapes.get(id)?.setMap(null);
      this.shapes.delete(id);
    }
    for (const data of upserts) {
      const options = this.options(data);
      const existing = this.shapes.get(data.id);
      if (existing) {
        existing.setOptions(options);
      } else {
        const shape = this.create(options);
        shape.setMap(this.map);
        this.shapes.set(data.id, shape);
      }
    }
  }

  clear() {
    this.shapes.forEach((s) => s.setMap(null));
    this.shapes.clear();
  }
}

export function polylineOptions(data: PolylineData): google.maps.PolylineOptions {
  const color = data.color ?? '#000000';
  const width = data.width ?? 4;
  const path = data.coordinates.map((c) => ({ lat: c.latitude, lng: c.longitude }));
  const [dash, gap] = data.dashPattern ?? [];
  if (!dash) {
    return {
      path,
      strokeColor: color,
      strokeOpacity: 1,
      strokeWeight: width,
      geodesic: data.geodesic,
      zIndex: data.zIndex,
      clickable: false,
      icons: [],
    };
  }
  // The JS API has no dash style: draw the line invisible and repeat a dash-long symbol along it.
  return {
    path,
    strokeOpacity: 0,
    strokeWeight: width,
    geodesic: data.geodesic,
    zIndex: data.zIndex,
    clickable: false,
    icons: [
      {
        icon: {
          path: `M 0,0 0,${dash / width}`,
          strokeColor: color,
          strokeOpacity: 1,
          strokeWeight: width,
          scale: width,
        },
        offset: '0',
        repeat: `${dash + (gap ?? dash)}px`,
      },
    ],
  };
}

// Shapes are not clickable on any platform, so taps reach the map's onPress.

export function polygonOptions(data: WirePolygon): google.maps.PolygonOptions {
  const outer = path(data.coordinates);
  // The JS API fills by the non-zero rule, so a hole only cuts out if it winds the other way.
  // The native SDKs don't care; turn holes around here so either winding works everywhere.
  const holes = data.holes.map((hole) => {
    const p = path(hole);
    return Math.sign(signedArea(p)) === Math.sign(signedArea(outer)) ? p.reverse() : p;
  });
  return {
    paths: [outer, ...holes],
    ...fill(data),
    geodesic: data.geodesic,
    zIndex: data.zIndex,
    clickable: false,
  };
}

export function circleOptions(data: WireCircle): google.maps.CircleOptions {
  return {
    center: { lat: data.latitude, lng: data.longitude },
    radius: data.radius,
    ...fill(data),
    zIndex: data.zIndex,
    clickable: false,
  };
}

function fill(data: { fillColor: number; strokeColor: number; strokeWidth: number }) {
  const fill = cssColor(data.fillColor);
  const stroke = cssColor(data.strokeColor);
  return {
    fillColor: fill.color,
    fillOpacity: fill.opacity,
    strokeColor: stroke.color,
    strokeOpacity: stroke.opacity,
    strokeWeight: data.strokeWidth,
  };
}

/** ARGB from `processColor` → what the JS API takes: an opaque CSS colour plus an opacity. */
export function cssColor(argb: number): { color: string; opacity: number } {
  const value = argb >>> 0;
  return {
    color: `#${(value & 0xffffff).toString(16).padStart(6, '0')}`,
    opacity: (value >>> 24) / 255,
  };
}

function path(flat: number[]): google.maps.LatLngLiteral[] {
  const points: google.maps.LatLngLiteral[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) points.push({ lat: flat[i], lng: flat[i + 1] });
  return points;
}

/** Shoelace formula on raw degrees; only the sign (the winding) is used. */
function signedArea(points: google.maps.LatLngLiteral[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.lng * b.lat - b.lng * a.lat;
  }
  return area;
}
