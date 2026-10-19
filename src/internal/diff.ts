import type { WireDiff } from './wire';

type Identified = { id: string };

/**
 * Keeps the last list sent to native and reports what changed. Items are compared field by
 * field, one level deep (nested objects and arrays by their elements), so callers can rebuild
 * their arrays on every render without causing native work for unchanged items.
 */
export class Differ<Source extends Identified, Wire extends Identified> {
  private sent = new Map<string, Wire>();
  // Source objects that were already converted. Lets an unchanged object (same reference)
  // skip conversion, which matters most for icon resolution.
  private converted = new WeakMap<Source, Wire>();

  constructor(private readonly toWire: (item: Source) => Wire) {}

  next(items: readonly Source[] | undefined): WireDiff<Wire> {
    const nextSent = new Map<string, Wire>();
    const upserts: Wire[] = [];

    for (const item of items ?? []) {
      if (__DEV__ && nextSent.has(item.id)) {
        console.warn(`react-native-google-maps: duplicate id "${item.id}"; the last one wins.`);
      }
      let wire = this.converted.get(item);
      if (!wire) {
        wire = this.toWire(item);
        this.converted.set(item, wire);
      }
      nextSent.set(item.id, wire);
    }

    for (const [id, wire] of nextSent) {
      const previous = this.sent.get(id);
      if (!previous || !isEqual(previous, wire)) upserts.push(wire);
    }

    const removes: string[] = [];
    for (const id of this.sent.keys()) {
      if (!nextSent.has(id)) removes.push(id);
    }

    this.sent = nextSent;
    return { upserts, removes };
  }
}

export function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;

  if (Array.isArray(a)) {
    const other = b as unknown[];
    if (a.length !== other.length) return false;
    for (let i = 0; i < a.length; i++) if (!isEqual(a[i], other[i])) return false;
    return true;
  }

  const aKeys = Object.keys(a);
  const bObject = b as Record<string, unknown>;
  if (aKeys.length !== Object.keys(bObject).length) return false;
  for (const key of aKeys) {
    if (!isEqual((a as Record<string, unknown>)[key], bObject[key])) return false;
  }
  return true;
}

export function isEmptyDiff(diff: WireDiff<unknown>): boolean {
  return diff.upserts.length === 0 && diff.removes.length === 0;
}
