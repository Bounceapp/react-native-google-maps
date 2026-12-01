import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';

import type {
  Bounds,
  Camera,
  CircleData,
  EdgeInsets,
  LatLng,
  MapStyleElement,
  MapType,
  MarkerData,
  PolygonData,
  PolylineData,
} from '../../types';

export type CameraEvent = {
  camera: Required<Camera>;
  bounds: Bounds;
  /** True when the move was started by the user (pan, pinch, …), false when started by code. */
  gesture: boolean;
};

export type MarkerPressEvent = { id: string };
/** `id` is null when the mouse leaves the marker. */
export type MarkerHoverEvent = { id: string | null };
export type MapPressEvent = { coordinate: LatLng };

export type GoogleMapProps = {
  /** React DOM (without react-native-web): flattened onto the map's `div` as CSS. */
  style?: StyleProp<ViewStyle>;
  /** React DOM: the `div`'s `data-testid`. */
  testID?: string;
  /**
   * React DOM only: CSS classes on the map's `div`. `style` applies after them. Ignored on
   * react-native-web, whose `View` takes no `className`, and on native.
   */
  className?: string;
  /**
   * A map of custom data attributes to set on the underlying element. Equivalent to
   * `HTMLElement.dataset`: keys are rendered as hyphenated `data-*` attributes
   * (e.g. `{ fooBar: "baz" }` becomes `data-foo-bar="baz"`). On native this is a no-op.
   * @platform android, ios, web
   */
  dataSet?: Record<string, string | number | boolean>;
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

  /** Not called on React DOM (without react-native-web). */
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
  /**
   * Web only: the mouse moved onto a tappable marker (its `id`), or off it (`id: null`). Moving
   * straight onto another marker reports `null`, then its `id`. A hovered marker that is removed
   * or made untappable reports `null`. Touch doesn't hover.
   */
  onMarkerHover?: (event: MarkerHoverEvent) => void;
  /** The camera starts moving. */
  onCameraMoveStart?: (event: { gesture: boolean }) => void;
  /** The camera settles after a move. Fired once per move, not per frame. */
  onCameraIdle?: (event: CameraEvent) => void;
};

export type AnimateCameraOptions = {
  /** Milliseconds. 0 moves instantly. Defaults to the SDK's animation. */
  duration?: number;
  /**
   * Puts the camera's `center` in the middle of the view minus this padding, instead of the middle
   * of the view. Only applies with a `center` (without one the target stays put, so repeated calls
   * don't drift). A missing `zoom` or `bearing` is taken from the current camera. Exact for an
   * untilted map. The map's `padding` prop already shifts any move with a `center`; this adds to it.
   */
  padding?: number | EdgeInsets;
};

export type FitBoundsOptions = {
  padding?: number | EdgeInsets;
  animated?: boolean;
};

export type GoogleMapRef = {
  /**
   * Fields left out keep their current value. Resolves when the camera has arrived, so `getCamera`
   * then reads where it went, or when a later command replaces it. A gesture meanwhile stops the animation on Android, and a drag does on web (the
   * promise settles there); the iOS SDK animates on through it. Unmounting the map rejects it (`ERR_MAP_UNMOUNTED`).
   */
  animateCamera: (camera: Partial<Camera>, options?: AnimateCameraOptions) => Promise<void>;
  fitBounds: (coordinates: LatLng[], options?: FitBoundsOptions) => Promise<void>;
  getCamera: () => Promise<Required<Camera>>;
  getBounds: () => Promise<Bounds>;
};
