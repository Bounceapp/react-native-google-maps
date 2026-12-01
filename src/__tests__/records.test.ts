// The wire format exists four times: the Wire* types here, Records.kt, Records.swift and the
// consumers of each. This checks the field names of the three declarations against one another,
// which is the drift AGENTS.md's "keeping the wire format in sync" checklist exists to prevent.
import { readFileSync } from 'fs';
import { join } from 'path';

import type {
  WireCircle,
  WireDiff,
  WireIcon,
  WireMarker,
  WirePolygon,
  WirePolyline,
  WireViewNode,
} from '../components/GoogleMap/helpers/wire';
import type { Camera, EdgeInsets, LatLng } from '../types';

// `Record<keyof T, 0>` makes TypeScript insist that every field of T is listed, so the expected
// names below can't drift from the types either.
const expected: Record<string, string[]> = {
  LatLngRecord: keys<LatLng>({ latitude: 0, longitude: 0 }),
  CameraRecord: keys<Camera>({ center: 0, zoom: 0, bearing: 0, tilt: 0 }),
  InsetsRecord: keys<EdgeInsets>({ top: 0, right: 0, bottom: 0, left: 0 }),
  IconRecord: keys<WireIcon>({ uri: 0, width: 0, height: 0, scale: 0 }),
  MarkerRecord: keys<WireMarker>({
    id: 0,
    latitude: 0,
    longitude: 0,
    icon: 0,
    iconView: 0,
    appearAnimation: 0,
    disappearAnimation: 0,
    anchorX: 0,
    anchorY: 0,
    zIndex: 0,
    opacity: 0,
    rotation: 0,
    flat: 0,
    tappable: 0,
    accessibilityLabel: 0,
    collisionBehavior: 0,
  }),
  MarkerViewNodeRecord: keys<WireViewNode>({
    type: 0,
    childCount: 0,
    width: 0,
    height: 0,
    flexDirection: 0,
    gap: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    backgroundColor: 0,
    borderRadius: 0,
    borderWidth: 0,
    borderColor: 0,
    shadowColor: 0,
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    text: 0,
    fontSize: 0,
    fontFamily: 0,
    letterSpacing: 0,
    lineHeight: 0,
    color: 0,
    image: 0,
  }),
  PolylineRecord: keys<WirePolyline>({
    id: 0,
    coordinates: 0,
    color: 0,
    width: 0,
    dashPattern: 0,
    geodesic: 0,
    zIndex: 0,
  }),
  PolygonRecord: keys<WirePolygon>({
    id: 0,
    coordinates: 0,
    holes: 0,
    fillColor: 0,
    strokeColor: 0,
    strokeWidth: 0,
    geodesic: 0,
    zIndex: 0,
  }),
  CircleRecord: keys<WireCircle>({
    id: 0,
    latitude: 0,
    longitude: 0,
    radius: 0,
    fillColor: 0,
    strokeColor: 0,
    strokeWidth: 0,
    zIndex: 0,
  }),
  MarkerDiffRecord: keys<WireDiff<unknown>>({ upserts: 0, removes: 0 }),
  PolylineDiffRecord: keys<WireDiff<unknown>>({ upserts: 0, removes: 0 }),
  PolygonDiffRecord: keys<WireDiff<unknown>>({ upserts: 0, removes: 0 }),
  CircleDiffRecord: keys<WireDiff<unknown>>({ upserts: 0, removes: 0 }),
};

// Fields native won't go without (Kotlin `@Required`, Swift `.required`): identity and position.
// A record missing one fails the call; every other field has its default in wire.ts.
const required: Record<string, string[]> = {
  LatLngRecord: ['latitude', 'longitude'],
  MarkerRecord: ['id', 'latitude', 'longitude'],
  PolylineRecord: ['id', 'coordinates'],
  PolygonRecord: ['id', 'coordinates'],
  CircleRecord: ['id', 'latitude', 'longitude', 'radius'],
};

function keys<T>(fields: Record<keyof T, 0>): string[] {
  return Object.keys(fields);
}

const root = join(__dirname, '..', '..');

type Fields = { names: string[]; required: string[] };

/** `name → @Field names`, for every `class X : Record { … }` (Kotlin) or `struct X: Record { … }` (Swift). */
function recordFields(source: string): Record<string, Fields> {
  const records: Record<string, Fields> = {};
  const declaration = /(?:class|struct)\s+(\w+)\s*:\s*Record\s*\{([^}]*)\}/g;
  // `@Field var x`, `@Field @Required var x` (Kotlin), `@Field(.required) var x` (Swift).
  const field = /@Field(\([^)]*\))?((?:\s+@\w+)*)\s+var\s+(\w+)/g;
  for (const [, name, body] of source.matchAll(declaration)) {
    const fields = [...body.matchAll(field)];
    records[name] = {
      names: fields.map((m) => m[3]),
      required: fields
        .filter(
          ([, options = '', annotations]) =>
            options.includes('.required') || annotations.includes('@Required')
        )
        .map((m) => m[3]),
    };
  }
  return records;
}

describe.each([
  ['Records.kt', 'android/src/main/java/com/usebounce/googlemaps/Records.kt'],
  ['Records.swift', 'ios/Records.swift'],
])('%s', (_name, file) => {
  const records = recordFields(readFileSync(join(root, file), 'utf8'));

  it('declares exactly the records the wire format has', () => {
    expect(Object.keys(records).sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(Object.entries(expected))('%s has the wire fields', (name, fields) => {
    expect(records[name].names).toEqual(fields);
  });

  it.each(Object.keys(expected))('%s requires exactly its identity and position fields', (name) => {
    expect(records[name].required).toEqual(required[name] ?? []);
  });
});
