// A stand-in for the package in a consumer's Jest or Vitest tests, published as
// `@bounceapp/react-native-google-maps/mock` (`exports["./mock"]` in `package.json`). It imports
// nothing native and nothing from a test runner (no `jest.fn`), so the same files work in both.
export { GoogleMap } from './GoogleMap';
export { supportsVectorMaps } from './supportsVectorMaps';

export { arcCoordinates } from '../utils/arc';
export { decodePolyline } from '../utils/polyline';
