import type { ImageSourcePropType, LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';

export type LatLng = {
  latitude: number;
  longitude: number;
};

export type Bounds = {
  northEast: LatLng;
  southWest: LatLng;
};

export type Camera = {
  center: LatLng;
  zoom: number;
  /** Degrees clockwise from north. */
  bearing?: number;
  /** Degrees from nadir. */
  tilt?: number;
};

export type EdgeInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

/**
 * Web only, and only with a `mapId`: what a marker does where it overlaps other markers or the
 * map's own labels. `required` (the default) always shows it; `requiredAndHidesOptional` also hides
 * the labels and `optionalAndHidesLowerPriority` markers underneath; `optionalAndHidesLowerPriority`
 * hides it under a marker with a higher `zIndex`.
 */
export type CollisionBehavior =
  'required' | 'requiredAndHidesOptional' | 'optionalAndHidesLowerPriority';

/** Fraction of the icon placed on the coordinate. `{ x: 0.5, y: 1 }` (bottom centre) is the default. */
export type Anchor = { x: number; y: number };

export type MarkerData = {
  id: string;
  coordinate: LatLng;
  /**
   * Defaults to the SDK's standard pin. A new marker stays hidden until its icon has loaded; when
   * the icon changes, the old one shows until the new one is ready. An icon that can't be loaded
   * leaves the marker hidden (or on its previous icon), never on the default pin. On Android and
   * iOS, an icon without `iconSize` is kept to 256 dp/pt on its longest side.
   */
  icon?: ImageSourcePropType;
  /**
   * Icon size in dp/pt. Defaults to the image's intrinsic size, kept to 256 dp/pt on its longest
   * side. Native decodes straight to this size, so a large image costs its icon's bitmap, not its own.
   */
  iconSize?: { width: number; height: number };
  anchor?: Anchor;
  zIndex?: number;
  /** 0..1 */
  opacity?: number;
  /** Degrees clockwise. */
  rotation?: number;
  /**
   * Lie flat against the map so it rotates and tilts with it. Taps on it are hit-tested as if the
   * map weren't tilted, so on a tilted map its tap area is approximate.
   */
  flat?: boolean;
  /** When false, taps fall through to whatever is underneath. Defaults to true. */
  tappable?: boolean;
  /** Read by screen readers and used by E2E tests to find the marker. */
  accessibilityLabel?: string;
  /** Web only, needs `mapId`. See {@link CollisionBehavior}. */
  collisionBehavior?: CollisionBehavior;
};

export type PolylineData = {
  id: string;
  coordinates: LatLng[];
  /** Any CSS colour RN understands, e.g. `#ff0000` or `rgba(…)`. */
  color?: string;
  /** Stroke width in dp/pt. */
  width?: number;
  /** Alternating dash and gap lengths in dp/pt. Solid when omitted. */
  dashPattern?: number[];
  geodesic?: boolean;
  zIndex?: number;
};

export type PolygonData = {
  id: string;
  /** The outline. Closed automatically; don't repeat the first point. */
  coordinates: LatLng[];
  /** Areas cut out of the polygon, each an outline like `coordinates`. */
  holes?: LatLng[][];
  /** Any CSS colour RN understands. Transparent when omitted. */
  fillColor?: string;
  /** Defaults to black. */
  strokeColor?: string;
  /** Stroke width in dp/pt. Defaults to 1; 0 hides the outline. */
  strokeWidth?: number;
  geodesic?: boolean;
  zIndex?: number;
};

export type CircleData = {
  id: string;
  center: LatLng;
  /** Metres on the ground. */
  radius: number;
  /** Any CSS colour RN understands. Transparent when omitted. */
  fillColor?: string;
  /** Defaults to black. */
  strokeColor?: string;
  /** Stroke width in dp/pt. Defaults to 1; 0 hides the outline. */
  strokeWidth?: number;
  zIndex?: number;
};

/** `normal` is the default road map. */
export type MapType = 'normal' | 'satellite' | 'hybrid' | 'terrain';

/** Google Maps JSON style (https://developers.google.com/maps/documentation/javascript/style-reference). */
export type MapStyleElement = {
  featureType?: string;
  elementType?: string;
  stylers: Record<string, string | number | boolean>[];
};

export type CameraEvent = {
  camera: Required<Camera>;
  bounds: Bounds;
  /** True when the move was started by the user (pan, pinch, …), false when started by code. */
  gesture: boolean;
};

export type MarkerPressEvent = { id: string };
export type MapPressEvent = { coordinate: LatLng };

export type GoogleMapProps = {
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Applied once, when the map is created. Move the camera afterwards through the ref. */
  initialCamera: Camera;
  /**
   * Diffed by `id` on every change, so the array can be rebuilt on each render. Items are treated
   * as immutable, like React state: to change one, pass a new object, not the old one edited in
   * place. The same goes for `polylines`, `polygons` and `circles`.
   */
  markers?: MarkerData[];
  polylines?: PolylineData[];
  /** Not tappable: taps go to the map (`onPress`) or to markers. */
  polygons?: PolygonData[];
  /** Not tappable: taps go to the map (`onPress`) or to markers. */
  circles?: CircleData[];
  mapType?: MapType;
  /** Cloud-based map style. Read once, when the map is created. Required for markers on web. */
  mapId?: string;
  /** JSON styling. Ignored by the SDKs when `mapId` is set, so on web it can't be combined with markers. */
  mapStyle?: MapStyleElement[];
  /** Insets that keep the logo, controls and camera targets clear of overlapping UI. */
  padding?: EdgeInsets;
  minZoom?: number;
  maxZoom?: number;
  /** Shows the blue dot. Needs location permission; the library never asks for it. Not supported on web. */
  showsUserLocation?: boolean;
  scrollEnabled?: boolean;
  zoomEnabled?: boolean;
  rotateEnabled?: boolean;
  tiltEnabled?: boolean;
  /** Android and web: the +/- buttons. */
  zoomControlsEnabled?: boolean;
  /**
   * 3D buildings at high zoom. Defaults to `true`. Ignored on web: Maps JS has no 3D buildings on
   * raster maps.
   */
  buildingsEnabled?: boolean;
  /**
   * The compass button, shown while the map is rotated or tilted; tapping it resets the bearing.
   * Defaults to `true` on Android and iOS. The iOS SDK hides it by default, so iOS shows it unless
   * this is `false`. Ignored on web: Maps JS has no compass.
   */
  compassEnabled?: boolean;
  /** Web only: the corner the zoom buttons sit in. Defaults to bottom right. */
  zoomControlsPosition?: 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
  /** Android only: static bitmap map, set at creation. */
  liteMode?: boolean;
  /** Web only. Defaults to `'greedy'`. */
  gestureHandling?: 'cooperative' | 'greedy' | 'none' | 'auto';
  /** Web only: Maps JS API key. Native apps read it from the manifest / Info.plist. */
  apiKey?: string;
  /** Web only: UI language (BCP 47). */
  language?: string;

  onLayout?: (event: LayoutChangeEvent) => void;
  /**
   * The map exists and has been laid out, so the camera and bounds are readable and ref
   * commands run at once. Markers and shapes given as props are sent to the map just before this.
   */
  onMapReady?: () => void;
  onPress?: (event: MapPressEvent) => void;
  /**
   * A marker was tapped. Native: of the tappable markers under the finger, the one whose anchor is
   * nearest gets it, then the higher `zIndex`. Web: the marker drawn on top.
   */
  onMarkerPress?: (event: MarkerPressEvent) => void;
  /** The camera starts moving. */
  onCameraMoveStart?: (event: { gesture: boolean }) => void;
  /** The camera settles after a move. Fired once per move, not per frame. */
  onCameraIdle?: (event: CameraEvent) => void;
};

export type AnimateCameraOptions = {
  /** Milliseconds. 0 moves instantly. Defaults to the SDK's animation. */
  duration?: number;
};

export type FitBoundsOptions = {
  padding?: number | EdgeInsets;
  animated?: boolean;
};

export type GoogleMapRef = {
  /**
   * Fields left out keep their current value. Resolves when the animation ends or a later command
   * replaces it. A gesture meanwhile stops the animation on Android (the promise settles there);
   * the iOS SDK animates on through it. Unmounting the map rejects it (`ERR_MAP_UNMOUNTED`).
   */
  animateCamera: (camera: Partial<Camera>, options?: AnimateCameraOptions) => Promise<void>;
  fitBounds: (coordinates: LatLng[], options?: FitBoundsOptions) => Promise<void>;
  getCamera: () => Promise<Required<Camera>>;
  getBounds: () => Promise<Bounds>;
};
