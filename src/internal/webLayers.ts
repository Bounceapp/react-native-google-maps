import type { CollisionBehavior, PolylineData } from '../types';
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

  constructor(
    private readonly map: google.maps.Map,
    private readonly onPress: (id: string) => void
  ) {}

  apply(upserts: WireMarker[], removes: string[]) {
    for (const id of removes) this.remove(id);
    for (const data of upserts) {
      const existing = this.markers.get(data.id);
      if (existing) {
        this.update(existing.marker, data, existing.data);
        existing.data = data;
      } else {
        this.markers.set(data.id, { marker: this.create(data), data });
      }
    }
  }

  clear() {
    for (const id of [...this.markers.keys()]) this.remove(id);
  }

  private create(data: WireMarker) {
    const marker = new google.maps.marker.AdvancedMarkerElement({ map: this.map });
    marker.addEventListener('gmp-click', () => {
      const current = this.markers.get(data.id)?.data;
      if (current?.tappable !== false) this.onPress(data.id);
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
    marker.collisionBehavior =
      COLLISION_BEHAVIORS[(data.collisionBehavior as CollisionBehavior | null) ?? 'required'];
    const iconChanged =
      !previous ||
      previous.icon?.uri !== data.icon?.uri ||
      previous.icon?.width !== data.icon?.width ||
      previous.icon?.height !== data.icon?.height;
    if (iconChanged) marker.content = data.icon ? image(data) : null;
    if (marker.content instanceof HTMLElement) {
      // AdvancedMarkerElement anchors content at its bottom centre; shift it to our anchor.
      const { width, height } = data.icon ?? { width: 0, height: 0 };
      marker.content.style.transform = `translate(${(0.5 - data.anchorX) * width}px, ${(1 - data.anchorY) * height}px) rotate(${data.rotation}deg)`;
      marker.content.style.opacity = String(data.opacity);
    }
  }

  private remove(id: string) {
    const entry = this.markers.get(id);
    if (!entry) return;
    entry.marker.map = null;
    this.markers.delete(id);
  }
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
