import type { LatLng } from '../types';

/**
 * Decodes Google's encoded polyline format
 * (https://developers.google.com/maps/documentation/utilities/polylinealgorithm): each coordinate
 * is the difference from the previous one, in 1e-5 degrees, as 5-bit chunks offset by 63.
 */
export function decodePolyline(encoded: string): LatLng[] {
  const path: LatLng[] = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    latitude += next();
    longitude += next();
    path.push({ latitude: latitude / 1e5, longitude: longitude / 1e5 });
  }
  return path;
}
