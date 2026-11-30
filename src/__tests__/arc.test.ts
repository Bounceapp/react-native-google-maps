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

  it('takes the short way across the antimeridian', () => {
    // Fiji to Tonga: 3° apart across ±180, not 357° the other way round.
    const points = arcCoordinates(
      { latitude: -17, longitude: 178 },
      { latitude: -18, longitude: -179 }
    );
    for (const point of points) {
      expect(Math.abs(point.longitude)).toBeGreaterThan(177);
      expect(point.latitude).toBeLessThan(-16);
    }
    expect(points[48]!.longitude).toBeCloseTo(-179, 10);
  });

  it('keeps longitudes within [-180, 180) next to the antimeridian', () => {
    const points = arcCoordinates(
      { latitude: 0, longitude: 179 },
      { latitude: 20, longitude: 179 }
    );
    for (const point of points) {
      expect(point.longitude).toBeGreaterThanOrEqual(-180);
      expect(point.longitude).toBeLessThan(180);
    }
    expect(points[24]!.longitude).toBeCloseTo(-178.97, 1);
  });
});
