// components
export { GoogleMap } from './components/GoogleMap/GoogleMap';

// types
export type {
  AnimateCameraOptions,
  CameraEvent,
  FitBoundsOptions,
  GoogleMapProps,
  GoogleMapRef,
  MapPressEvent,
  MarkerHoverEvent,
  MarkerPressEvent,
} from './components/GoogleMap/types';
export type {
  Anchor,
  Bounds,
  Camera,
  CircleData,
  CollisionBehavior,
  EdgeInsets,
  LatLng,
  MapStyleElement,
  MapType,
  MarkerAppearAnimation,
  MarkerData,
  MarkerDisappearAnimation,
  MarkerImageStyle,
  MarkerTextStyle,
  MarkerViewNode,
  MarkerViewStyle,
  PolygonData,
  PolylineData,
} from './types';

// utils
export { arcCoordinates } from './utils/arc';
export { decodePolyline } from './utils/polyline';
export { supportsVectorMaps } from './utils/supportsVectorMaps';
