import { arcCoordinates } from '../internal/arc';

describe('arcCoordinates', () => {
  it('returns 49 points from the start to the end', () => {
    const points = arcCoordinates({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 10 });
    expect(points).toHaveLength(49);
    expect(points[0]!.latitude).toBeCloseTo(0, 10);
    expect(points[0]!.longitude).toBeCloseTo(0, 10);
    expect(points[48]!.latitude).toBeCloseTo(0, 10);
    expect(points[48]!.longitude).toBeCloseTo(10, 10);
  });

  it('bends to the right of an eastward line on the equator', () => {
    const middle = arcCoordinates(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 10 }
    )[24]!;
    expect(middle.latitude).toBeCloseTo(-1, 10);
    expect(middle.longitude).toBeCloseTo(5, 10);
  });

  it('keeps the same shape at latitude 60', () => {
    const middle = arcCoordinates(
      { latitude: 60, longitude: 0 },
      { latitude: 60, longitude: 10 }
    )[24]!;
    expect(middle.latitude).toBeCloseTo(59.5, 10);
    expect(middle.longitude).toBeCloseTo(5, 10);
  });

  it('bends to the north of a westward line', () => {
    const middle = arcCoordinates(
      { latitude: 0, longitude: 10 },
      { latitude: 0, longitude: 0 }
    )[24]!;
    expect(middle.latitude).toBeCloseTo(1, 10);
    expect(middle.longitude).toBeCloseTo(5, 10);
  });
});
