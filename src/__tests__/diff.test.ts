import { Differ, isEmptyDiff, isEqual } from '../internal/diff';

type Item = { id: string; value: number; nested?: { a: number[] } };
type Wire = Item & { converted: true };

function setup() {
  const toWire = jest.fn((item: Item): Wire => ({ ...item, converted: true }));
  return { differ: new Differ<Item, Wire>(toWire), toWire };
}

describe('Differ', () => {
  it('upserts everything on the first call', () => {
    const { differ } = setup();
    const diff = differ.next([
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
    ]);
    expect(diff.upserts.map((w) => w.id)).toEqual(['a', 'b']);
    expect(diff.removes).toEqual([]);
  });

  it('sends nothing when a rebuilt array has equal items', () => {
    const { differ } = setup();
    differ.next([{ id: 'a', value: 1, nested: { a: [1, 2] } }]);
    const diff = differ.next([{ id: 'a', value: 1, nested: { a: [1, 2] } }]);
    expect(isEmptyDiff(diff)).toBe(true);
  });

  it('upserts only changed items', () => {
    const { differ } = setup();
    differ.next([
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
    ]);
    const diff = differ.next([
      { id: 'a', value: 1 },
      { id: 'b', value: 3 },
    ]);
    expect(diff.upserts).toEqual([{ id: 'b', value: 3, converted: true }]);
    expect(diff.removes).toEqual([]);
  });

  it('detects nested changes', () => {
    const { differ } = setup();
    differ.next([{ id: 'a', value: 1, nested: { a: [1, 2] } }]);
    expect(differ.next([{ id: 'a', value: 1, nested: { a: [1, 3] } }]).upserts).toHaveLength(1);
  });

  it('removes items that disappeared', () => {
    const { differ } = setup();
    differ.next([
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
    ]);
    const diff = differ.next([{ id: 'b', value: 2 }]);
    expect(diff.upserts).toEqual([]);
    expect(diff.removes).toEqual(['a']);
  });

  it('treats undefined as an empty list', () => {
    const { differ } = setup();
    differ.next([{ id: 'a', value: 1 }]);
    expect(differ.next(undefined)).toEqual({ upserts: [], removes: ['a'] });
  });

  it('does not reconvert an item it has already seen', () => {
    const { differ, toWire } = setup();
    const item = { id: 'a', value: 1 };
    differ.next([item]);
    differ.next([item]);
    expect(toWire).toHaveBeenCalledTimes(1);
  });

  it('keeps the last item when ids repeat, and warns', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { differ } = setup();
    const diff = differ.next([
      { id: 'a', value: 1 },
      { id: 'a', value: 2 },
    ]);
    expect(diff.upserts).toEqual([{ id: 'a', value: 2, converted: true }]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('duplicate id "a"'));
    warn.mockRestore();
  });

  it('handles 1000 unchanged items without upserts', () => {
    const { differ } = setup();
    const make = () => Array.from({ length: 1000 }, (_, i) => ({ id: String(i), value: i }));
    differ.next(make());
    expect(isEmptyDiff(differ.next(make()))).toBe(true);
  });
});

describe('isEqual', () => {
  it.each([
    [1, 1, true],
    [1, 2, false],
    [null, null, true],
    [null, {}, false],
    [{ a: 1 }, { a: 1 }, true],
    [{ a: 1 }, { a: 1, b: undefined }, false],
    [[1, 2], [1, 2], true],
    [[1, 2], [2, 1], false],
    [[], {}, false],
    [{ a: { b: [1] } }, { a: { b: [1] } }, true],
  ])('isEqual(%j, %j) is %s', (a, b, expected) => {
    expect(isEqual(a, b)).toBe(expected);
  });
});
