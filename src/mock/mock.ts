// A stand-in for the package in a consumer's Jest or Vitest tests, published as
// `@bounceapp/react-native-google-maps/mock` (`mock/package.json`). It imports nothing native and
// nothing from a test runner (no `jest.fn`), so the same files work in both. No JSX: tsc keeps it
// in the output (`"jsx": "react-native"`), and Vitest doesn't parse JSX in a dependency's `.js`.
export { GoogleMap } from './GoogleMap';

export { arcCoordinates } from '../utils/arc';
export { decodePolyline } from '../utils/polyline';
export { supportsVectorMaps } from '../utils/supportsVectorMaps';
