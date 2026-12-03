import type { ImageSourcePropType } from 'react-native';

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
  | 'required'
  | 'requiredAndHidesOptional'
  | 'optionalAndHidesLowerPriority';

/** Fraction of the icon placed on the coordinate. `{ x: 0.5, y: 1 }` (bottom centre) is the default. */
export type Anchor = { x: number; y: number };

/**
 * A box. Lays its children out in a line (`flexDirection`, default `column`), centred on both
 * axes, and is as large as they are plus padding and border unless `width` / `height` say otherwise.
 */
export type MarkerViewStyle = {
  flexDirection?: 'row' | 'column';
  /** Space between children, in dp/pt. */
  gap?: number;
  width?: number;
  height?: number;
  padding?: number;
  paddingHorizontal?: number;
  paddingVertical?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  /** Any CSS colour RN understands. Transparent when omitted. */
  backgroundColor?: string;
  borderRadius?: number;
  borderWidth?: number;
  /** Defaults to black. */
  borderColor?: string;
  /**
   * The shadow of the background shape, as React Native's iOS shadow props. Drawn the same way on
   * every platform (not as an Android elevation), and clipped to the root view: give the root
   * padding for the shadow to fall in.
   */
  shadowColor?: string;
  shadowOpacity?: number;
  shadowRadius?: number;
  shadowOffset?: { width: number; height: number };
};

/** One line of text, never wrapped. */
export type MarkerTextStyle = {
  /** Defaults to black. */
  color?: string;
  /** dp/pt. Defaults to 14. */
  fontSize?: number;
  /**
   * A font the app has loaded (expo-font, or bundled in the app) by its React Native name, which
   * carries the weight, e.g. `Inter_600SemiBold`. Defaults to the system font.
   */
  fontFamily?: string;
  letterSpacing?: number;
  /** Height of the line box; the text is centred in it. Defaults to the font's own line height. */
  lineHeight?: number;
};

export type MarkerImageStyle = {
  width: number;
  height: number;
  /** Paints the image's opaque pixels this colour, like React Native's `tintColor`. */
  tintColor?: string;
};

/**
 * The view a marker shows instead of an `icon`, as Google's `iconView`. A plain description, not
 * React views: the library draws it natively, once per distinct tree, into a bitmap that markers
 * showing the same tree share. Children of a `view` are drawn in order, later ones on top.
 */
export type MarkerViewNode =
  | { type: 'view'; style?: MarkerViewStyle; children?: MarkerViewNode[] }
  | { type: 'text'; text: string; style?: MarkerTextStyle }
  | { type: 'image'; source: ImageSourcePropType; style: MarkerImageStyle };

/**
 * How a marker enters the map. `pop` looks different per platform: on iOS it is the SDK's own pop
 * (`kGMSMarkerAnimationPop`: grows from its anchor, no fade); on web it starts transparent at 60%
 * size, centred on its coordinate, and grows, fades and moves into place (150 ms, ease-out); on
 * Android it does the same without the growth (markers can't scale without visible flicker).
 * `fade`: it fades in from transparent (150 ms, ease-out). Skipped when the system's reduce motion
 * setting is on (on Android, when animations are off).
 */
export type MarkerAppearAnimation = 'none' | 'pop' | 'fade';

/**
 * How a marker leaves the map when it is removed. `fade`: it fades out (150 ms, ease-in) and is
 * then removed. While it fades, taps pass through it, and adding the same `id` back stops the fade
 * and keeps the marker. A marker removed while it is still appearing fades from the opacity it has
 * reached. Unmounting the map drops fading markers at once. Skipped when the system's reduce motion
 * setting is on (on Android, when animations are off). Opt-in: on an idle map every fading frame
 * redraws the whole map, which costs more than an instant removal (docs/DESIGN.md).
 */
export type MarkerDisappearAnimation = 'none' | 'fade';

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
  /**
   * Shown instead of `icon` (and `iconSize`), as with the SDKs' `iconView`. The marker is as large
   * as the root view, and `anchor` is a fraction of that. Its images load like icons: the marker
   * stays hidden, or on its previous look, until all of them have.
   */
  iconView?: MarkerViewNode;
  /** Defaults to `none`. Plays once, when the marker first shows. See {@link MarkerAppearAnimation}. */
  appearAnimation?: MarkerAppearAnimation;
  /** Defaults to `none`. Plays when the marker is removed. See {@link MarkerDisappearAnimation}. */
  disappearAnimation?: MarkerDisappearAnimation;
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
  /**
   * Alternating dash and gap lengths in dp/pt. Solid when omitted. On iOS, a line that would need
   * more than about 10,000 dashes and gaps at the current zoom gets proportionally longer ones.
   */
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
