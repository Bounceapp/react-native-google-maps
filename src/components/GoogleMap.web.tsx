'use client';

import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';

import type {
  AnimateCameraOptions,
  Bounds,
  Camera,
  CameraEvent,
  CircleData,
  EdgeInsets,
  GoogleMapProps,
  GoogleMapRef,
  MapType,
  MarkerData,
  PolygonData,
  PolylineData,
} from '../types';
import { Differ } from './lib/diff';
import {
  clampWebZoom,
  fitBounds,
  isZeroInsets,
  padCenter,
  addInsets,
  toInsets,
  unpadCenter,
} from './lib/fitBounds';
import { warnIfUnknownMapType } from './lib/mapType';
import { Ready, unmountedError } from './lib/ready';
import {
  circleOptions,
  polygonOptions,
  polylineOptions,
  WebMarkerLayer,
  WebShapeLayer,
} from './lib/webLayers';
import {
  toWireCircle,
  toWireMarker,
  toWirePolygon,
  type WireCircle,
  type WireMarker,
  type WirePolygon,
} from './lib/wire';

let configuredKey: string | undefined;
let warnedNoMapId = false;

function load(apiKey: string | undefined, language: string | undefined) {
  if (configuredKey === undefined) {
    // The Maps JS API can only be configured once per page.
    configuredKey = apiKey ?? '';
    setOptions({ key: apiKey, v: 'weekly', language });
  } else if (__DEV__ && apiKey && apiKey !== configuredKey) {
    console.warn(
      'react-native-google-maps: the Maps JS API is already loaded with another apiKey; ignoring the new one.'
    );
  }
  return Promise.all([importLibrary('maps'), importLibrary('marker'), importLibrary('core')]);
}

export function GoogleMap({ ref, ...props }: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  const { style, testID, markers, polylines, polygons, circles, onLayout } = props;
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const size = useRef({ width: 0, height: 0 });
  // RN-web reports a 0×0 layout while the map's screen is hidden, and the layout that follows can
  // land after a fit, so read the container's size when it is needed.
  const measure = () => {
    const { clientWidth, clientHeight } = container.current ?? {};
    if (clientWidth && clientHeight) size.current = { width: clientWidth, height: clientHeight };
    return size.current;
  };
  // Read by map listeners and the ref, which outlive the render they were created in.
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  // Created together with the map (see below), so a re-created map starts from an empty diff.
  const markerDiffer = useRef<Differ<MarkerData, WireMarker>>(null);
  const polylineDiffer = useRef<Differ<PolylineData, PolylineData>>(null);
  const polygonDiffer = useRef<Differ<PolygonData, WirePolygon>>(null);
  const circleDiffer = useRef<Differ<CircleData, WireCircle>>(null);
  const markerLayer = useRef<WebMarkerLayer>(null);
  const polylineLayer = useRef<WebShapeLayer<PolylineData, google.maps.PolylineOptions>>(null);
  const polygonLayer = useRef<WebShapeLayer<WirePolygon, google.maps.PolygonOptions>>(null);
  const circleLayer = useRef<WebShapeLayer<WireCircle, google.maps.CircleOptions>>(null);
  const [ready] = useState(() => new Ready());

  // Set while a move we started is running, so idle events can report `gesture: false`.
  // Starts raised: the initial load isn't a user gesture.
  const apiMove = useRef(true);
  const moving = useRef(false);
  // Lowers apiMove on the idle after the latest programmatic move; one at a time.
  const lowerApiMove = useRef<google.maps.MapsEventListener | null>(null);
  // Counts programmatic moves: an animation stops once a later move has started, as on native.
  const moveCount = useRef(0);
  // The container's size at the last idle, whether the move in progress is a user's, and whether
  // the user is dragging the map (a drag is a gesture whatever the size).
  const idleSize = useRef({ width: 0, height: 0 });
  const gesture = useRef(false);
  const dragging = useRef(false);

  /**
   * Leaves `apiMove` up until the idle after the latest programmatic move. An idle at 0×0 isn't
   * reported, so it waits for the next. A later move replaces the wait, so moves made at 0×0
   * don't pile up listeners.
   */
  const lowerApiMoveOnIdle = (instance: google.maps.Map) => {
    lowerApiMove.current?.remove();
    const lower = instance.addListener('idle', () => {
      if (!coversArea(instance)) return;
      lower.remove();
      lowerApiMove.current = null;
      apiMove.current = false;
    });
    lowerApiMove.current = lower;
  };

  const syncMarkers = () => {
    if (!markerLayer.current || !markerDiffer.current) return;
    // Maps JS stacks markers added to a hidden map at its centre; wait for the resize observer.
    if (!hasSize(container.current)) return;
    if (__DEV__ && !latest.current.mapId && latest.current.markers?.length && !warnedNoMapId) {
      warnedNoMapId = true;
      console.warn('react-native-google-maps: markers need a mapId on web; none are drawn.');
    }
    const diff = markerDiffer.current.next(latest.current.markers);
    markerLayer.current.apply(diff.upserts, diff.removes);
  };
  const syncPolylines = () => {
    if (!polylineLayer.current || !polylineDiffer.current) return;
    const diff = polylineDiffer.current.next(latest.current.polylines);
    polylineLayer.current.apply(diff.upserts, diff.removes);
  };
  const syncPolygons = () => {
    if (!polygonLayer.current || !polygonDiffer.current) return;
    const diff = polygonDiffer.current.next(latest.current.polygons);
    polygonLayer.current.apply(diff.upserts, diff.removes);
  };
  const syncCircles = () => {
    if (!circleLayer.current || !circleDiffer.current) return;
    const diff = circleDiffer.current.next(latest.current.circles);
    circleLayer.current.apply(diff.upserts, diff.removes);
  };

  // Create the map once. initialCamera and mapId are read here only, as on native.
  useEffect(() => {
    let cancelled = false;
    const listeners: google.maps.MapsEventListener[] = [];
    const p = latest.current;
    ready.reopen();

    // Ready once the container has a size and the map has bounds for it, so bounds, camera reads
    // and fits work, as native waits for a non-zero layout. Checked on every idle: one in a 0×0
    // container comes with bounds that cover nothing, and one just as the container gets its size
    // may still have them. Also checked on resize: a container hidden with display: none just
    // before the first idle gets that idle with no size, and none when it is shown again.
    let isReady = false;
    const reportReady = () => {
      const instance = map.current;
      if (isReady || cancelled || !instance) return;
      if (!hasSize(container.current) || !coversArea(instance)) return;
      isReady = true;
      apiMove.current = false;
      // RN-web's onLayout may still be on its way.
      measure();
      ready.resolve();
      syncMarkers();
      syncPolylines();
      syncPolygons();
      syncCircles();
      latest.current.onMapReady?.();
    };
    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            syncMarkers();
            reportReady();
          });
    resizeObserver?.observe(container.current!);

    load(p.apiKey, p.language).then(([{ Map }]) => {
      if (cancelled || !container.current) return;
      // The initial target, like any other, goes in the middle of the view minus the padding prop.
      // The rendering type isn't known yet: only a map with a mapId can be a rotating vector map,
      // so shift with the bearing then, and fix it below if the map turns out raster.
      const zoom = clampWebZoom(p.initialCamera.zoom, p.minZoom, p.maxZoom);
      const bearing = p.mapId ? (p.initialCamera.bearing ?? 0) : 0;
      const padding = toInsets(p.padding);
      const instance = new Map(container.current, {
        center: toGoogle(padCenter(p.initialCamera.center, zoom, bearing, padding)),
        zoom: p.initialCamera.zoom,
        heading: p.initialCamera.bearing ?? 0,
        tilt: p.initialCamera.tilt ?? 0,
        mapId: p.mapId,
        disableDefaultUI: true,
        clickableIcons: false,
        isFractionalZoomEnabled: true,
        ...dynamicOptions(p),
      });
      map.current = instance;
      // A map with a mapId falls back to raster without WebGL 2, and a raster map stays north-up:
      // shift the initial target again north-up, unless the user or a call has moved the map.
      if (bearing % 360 !== 0 && !isZeroInsets(padding)) {
        const moves = moveCount.current;
        listeners.push(
          google.maps.event.addListenerOnce(instance, 'renderingtype_changed', () => {
            if (instance.getRenderingType() !== google.maps.RenderingType.RASTER) return;
            if (moveCount.current !== moves) return;
            apiMove.current = true;
            lowerApiMoveOnIdle(instance);
            instance.setCenter(toGoogle(padCenter(p.initialCamera.center, zoom, 0, padding)));
          })
        );
      }
      markerLayer.current = new WebMarkerLayer(
        instance,
        (id) => latest.current.onMarkerPress?.({ id }),
        (id) => latest.current.onMarkerHover?.({ id })
      );
      polylineLayer.current = new WebShapeLayer(
        instance,
        (o) => new google.maps.Polyline(o),
        polylineOptions
      );
      polygonLayer.current = new WebShapeLayer(
        instance,
        (o) => new google.maps.Polygon(o),
        polygonOptions
      );
      circleLayer.current = new WebShapeLayer(
        instance,
        (o) => new google.maps.Circle(o),
        circleOptions
      );
      markerDiffer.current = new Differ(toWireMarker);
      polylineDiffer.current = new Differ((p: PolylineData) => p);
      // Through the wire shapes for their ARGB colours, which carry the alpha separately.
      polygonDiffer.current = new Differ(toWirePolygon);
      circleDiffer.current = new Differ(toWireCircle);

      listeners.push(
        instance.addListener('click', (e: google.maps.MapMouseEvent) => {
          if (e.latLng) latest.current.onPress?.({ coordinate: fromGoogle(e.latLng) });
        }),
        // A container laid out at 0×0 still gets bounds_changed and idle, with bounds that cover
        // nothing; Maps JS fires both again once it has a size. Report neither, as native reports
        // nothing until laid out. A display: none container keeps its bounds, and Maps JS fires
        // nothing when it is shown again, so its events are reported though it has no size.
        instance.addListener('bounds_changed', () => {
          if (moving.current || !coversArea(instance)) return;
          moving.current = true;
          const { width, height } = measure();
          // A resized container changes the bounds too, and isn't the user's doing.
          gesture.current =
            !apiMove.current &&
            (dragging.current ||
              (width === idleSize.current.width && height === idleSize.current.height));
          latest.current.onCameraMoveStart?.({ gesture: gesture.current });
        }),
        // A drag can start before a resize's move ends, or after the size changed with no idle
        // (a screen shown again): it joins that move, which then ends as the user's.
        // A drag also stops a running animation, as on Android, which would otherwise pull the
        // map back under the finger every frame, and the move ends as the user's.
        instance.addListener('dragstart', () => {
          dragging.current = true;
          gesture.current = true;
          moveCount.current++;
          lowerApiMove.current?.remove();
          lowerApiMove.current = null;
          apiMove.current = false;
        }),
        instance.addListener('dragend', () => {
          dragging.current = false;
        }),
        instance.addListener('idle', () => {
          if (!coversArea(instance)) return;
          const event = cameraEvent(
            instance,
            toInsets(latest.current.padding),
            gesture.current && !apiMove.current
          );
          moving.current = false;
          idleSize.current = measure();
          if (!event) return;
          latest.current.onCameraIdle?.(event);
        }),
        instance.addListener('idle', reportReady)
      );
    });

    return () => {
      cancelled = true;
      ready.close();
      resizeObserver?.disconnect();
      listeners.forEach((l) => l.remove());
      lowerApiMove.current?.remove();
      lowerApiMove.current = null;
      markerLayer.current?.clear();
      polylineLayer.current?.clear();
      polygonLayer.current?.clear();
      circleLayer.current?.clear();
      markerLayer.current = null;
      polylineLayer.current = null;
      polygonLayer.current = null;
      circleLayer.current = null;
      markerDiffer.current = null;
      polylineDiffer.current = null;
      polygonDiffer.current = null;
      circleDiffer.current = null;
      map.current = null;
    };
  }, [ready]);

  useLayoutEffect(syncMarkers, [markers]);
  useLayoutEffect(syncPolylines, [polylines]);
  useLayoutEffect(syncPolygons, [polygons]);
  useLayoutEffect(syncCircles, [circles]);

  useEffect(() => warnIfUnknownMapType(props.mapType), [props.mapType]);

  useEffect(() => {
    map.current?.setOptions(dynamicOptions(props));
    // oxlint-disable-next-line react-hooks-js/exhaustive-deps -- Exactly the props dynamicOptions reads; keep the two in sync.
  }, [
    props.mapStyle,
    props.mapType,
    props.mapId,
    props.minZoom,
    props.maxZoom,
    props.scrollEnabled,
    props.zoomEnabled,
    props.rotateEnabled,
    props.tiltEnabled,
    props.zoomControlsEnabled,
    props.zoomControlsPosition,
    props.gestureHandling,
  ]);

  const currentMap = async () => {
    await ready.promise;
    if (!map.current) throw new Error('react-native-google-maps: the map is not mounted');
    return map.current;
  };

  useImperativeHandle(ref, (): GoogleMapRef => {
    // Takes its move number before any await, so moves keep the order they were asked in.
    const animateOn = async (
      instance: google.maps.Map,
      camera: Partial<Camera>,
      options?: AnimateCameraOptions
    ) => {
      const move = ++moveCount.current;
      const replaced = () => moveCount.current !== move;
      const { minZoom, maxZoom } = latest.current;
      // The shift must be worked out at the zoom the map will show.
      if (camera.zoom !== undefined)
        camera = { ...camera, zoom: clampWebZoom(camera.zoom, minZoom, maxZoom) };
      // Maps JS has no padding. As the native SDKs do with theirs, the camera's target sits in the
      // middle of the view minus the map's `padding` prop, through every move. The move's own
      // padding only adds to it with a centre: without one, the target stays put, so calls don't
      // drift.
      const mapPadding = toInsets(latest.current.padding);
      const padding = camera.center
        ? addInsets(toInsets(options?.padding), mapPadding)
        : mapPadding;
      if (!isZeroInsets(padding)) {
        const current = readCamera(instance, mapPadding);
        const zoom = camera.zoom ?? current.zoom;
        const bearing = shownBearing(instance, camera.bearing ?? current.bearing);
        // Re-padding an unchanged target would only add rounding noise, and a move.
        if (
          camera.center ||
          zoom !== current.zoom ||
          bearing !== shownBearing(instance, current.bearing)
        )
          camera = {
            ...camera,
            center: padCenter(camera.center ?? current.center, zoom, bearing, padding),
          };
      }
      // Leave the flag up until the idle event that follows this move. A move to the camera's
      // current position fires no idle at all, so lower it at once or every later gesture would
      // be reported as programmatic. A replaced move leaves the flag to the later one, which an
      // idle mid-move must not lower.
      const settle = (moved: boolean) => {
        if (replaced()) return;
        if (moved) lowerApiMoveOnIdle(instance);
        else {
          lowerApiMove.current?.remove();
          lowerApiMove.current = null;
          apiMove.current = false;
        }
      };
      const duration = options?.duration ?? 300;
      const unmounted = () => map.current !== instance;
      apiMove.current = true;
      // The React Compiler can't compile a `try` without a `catch`, nor `?.`, `??` or `?:` inside
      // one.
      let moved: boolean;
      try {
        moved = await animateCamera(instance, camera, duration, unmounted, replaced);
      } catch (error) {
        settle(false);
        throw error;
      }
      settle(moved);
    };
    return {
      animateCamera: async (camera, options) => animateOn(await currentMap(), camera, options),
      fitBounds: async (coordinates, options) => {
        // The fit depends on the container's size, which a map mounted while hidden only has later.
        // One await, as animateCamera has: a second would let a later animateCamera move first.
        const instance = await currentMap();
        const insets = toInsets(options?.padding);
        const camera = fitBounds({
          coordinates,
          size: measure(),
          insets,
          mapPadding: latest.current.padding,
        });
        // A padded move clamps the zoom, then shifts the centre by the insets and the map's padding.
        if (camera)
          await animateOn(
            instance,
            { ...camera, bearing: 0, tilt: 0 },
            { duration: options?.animated === false ? 0 : undefined, padding: insets }
          );
      },
      getCamera: async () => readCamera(await currentMap(), toInsets(latest.current.padding)),
      getBounds: async () => readBounds(await currentMap())!,
    };
    // oxlint-disable-next-line react-hooks-js/exhaustive-deps -- currentMap only closes over `ready` and refs; props come through `latest`.
  }, []);

  return (
    <View
      style={style}
      testID={testID}
      onLayout={(e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        if (width && height) size.current = { width, height };
        onLayout?.(e);
      }}>
      <div ref={container} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
}

const MAP_TYPE_IDS: Record<MapType, string> = {
  normal: 'roadmap',
  satellite: 'satellite',
  hybrid: 'hybrid',
  terrain: 'terrain',
};

// Resolved lazily: google.maps doesn't exist until the API has loaded.
const ZOOM_CONTROL_POSITIONS: Record<
  NonNullable<GoogleMapProps['zoomControlsPosition']>,
  google.maps.ControlPosition
> = {
  get topLeft() {
    return google.maps.ControlPosition.TOP_LEFT;
  },
  get topRight() {
    return google.maps.ControlPosition.TOP_RIGHT;
  },
  get bottomLeft() {
    return google.maps.ControlPosition.LEFT_BOTTOM;
  },
  get bottomRight() {
    return google.maps.ControlPosition.RIGHT_BOTTOM;
  },
};

function dynamicOptions(p: GoogleMapProps): google.maps.MapOptions {
  const gesturesOff = p.scrollEnabled === false && p.zoomEnabled === false;
  return {
    // JSON styles and cloud styling (mapId) are mutually exclusive in the JS API.
    styles: p.mapId ? undefined : (p.mapStyle as google.maps.MapTypeStyle[] | undefined),
    mapTypeId: MAP_TYPE_IDS[p.mapType ?? 'normal'],
    minZoom: p.minZoom,
    maxZoom: p.maxZoom,
    gestureHandling: gesturesOff ? 'none' : (p.gestureHandling ?? 'greedy'),
    draggable: p.scrollEnabled !== false,
    scrollwheel: p.zoomEnabled !== false,
    disableDoubleClickZoom: p.zoomEnabled === false,
    zoomControl: p.zoomControlsEnabled ?? false,
    ...(p.zoomControlsPosition && {
      zoomControlOptions: { position: ZOOM_CONTROL_POSITIONS[p.zoomControlsPosition] },
    }),
    rotateControl: false,
    // buildingsEnabled and compassEnabled have no Maps JS equivalent: raster maps have no 3D
    // buildings, and there is no compass.
    // Rotation and tilt only exist on vector maps, which need a mapId.
    ...(p.mapId && {
      headingInteractionEnabled: p.rotateEnabled !== false,
      tiltInteractionEnabled: p.tiltEnabled !== false,
    }),
  };
}

/**
 * The JS API only moves the camera instantly, so animate it ourselves: interpolate centre (in
 * world coordinates), zoom, heading and tilt each frame and hand them to moveCamera. Resolves
 * with whether the camera moved at all, early if a later move has replaced it; rejects, like
 * native, if the map unmounts meanwhile.
 */
function animateCamera(
  map: google.maps.Map,
  target: Partial<Camera>,
  duration: number,
  unmounted: () => boolean,
  replaced: () => boolean
): Promise<boolean> {
  const from = readView(map);
  const to: Required<Camera> = {
    center: target.center ?? from.center,
    zoom: target.zoom ?? from.zoom,
    bearing: target.bearing ?? from.bearing,
    tilt: target.tilt ?? from.tilt,
  };
  if (isSameCamera(from, to)) return Promise.resolve(false);

  const apply = (c: Required<Camera>) =>
    map.moveCamera({ center: toGoogle(c.center), zoom: c.zoom, heading: c.bearing, tilt: c.tilt });

  if (duration <= 0 || typeof requestAnimationFrame === 'undefined') {
    apply(to);
    return Promise.resolve(true);
  }
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const step = (now: number) => {
      if (unmounted()) return reject(unmountedError());
      // The later move has the camera now: stop without touching it.
      if (replaced()) return resolve(true);
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      apply({
        center: {
          latitude: from.center.latitude + (to.center.latitude - from.center.latitude) * e,
          // The short way round, across the antimeridian if need be (Maps JS wraps the result).
          longitude:
            from.center.longitude + shortestTurn(from.center.longitude, to.center.longitude) * e,
        },
        zoom: from.zoom + (to.zoom - from.zoom) * e,
        bearing: from.bearing + shortestTurn(from.bearing, to.bearing) * e,
        tilt: from.tilt + (to.tilt - from.tilt) * e,
      });
      if (t < 1) requestAnimationFrame(step);
      else resolve(true);
    };
    requestAnimationFrame(step);
  });
}

function shortestTurn(from: number, to: number) {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/**
 * Whether a move from `a` to `b` would show nothing, with the tolerances iOS's `isSameCamera`
 * uses. Maps JS ignores a move of about 1e-14° and fires no idle, and padding a target read back
 * from the map leaves about that much float noise, so an exact comparison would wait for an idle
 * that never comes.
 */
function isSameCamera(a: Required<Camera>, b: Required<Camera>): boolean {
  return (
    Math.abs(a.center.latitude - b.center.latitude) < 1e-8 &&
    Math.abs(shortestTurn(a.center.longitude, b.center.longitude)) < 1e-8 &&
    Math.abs(a.zoom - b.zoom) < 1e-4 &&
    Math.abs(shortestTurn(a.bearing, b.bearing)) < 1e-4 &&
    Math.abs(a.tilt - b.tilt) < 1e-4
  );
}

/** The camera as Maps JS has it, centred on the middle of the whole view. */
function readView(map: google.maps.Map): Required<Camera> {
  return {
    center: fromGoogle(map.getCenter()!),
    zoom: map.getZoom() ?? 0,
    bearing: map.getHeading() ?? 0,
    tilt: map.getTilt() ?? 0,
  };
}

/**
 * The camera as native reports it: its target is the point in the middle of the view minus the
 * map's `padding` prop, so passing it back to `animateCamera` doesn't move the map.
 */
function readCamera(map: google.maps.Map, padding: EdgeInsets): Required<Camera> {
  const view = readView(map);
  if (isZeroInsets(padding)) return view;
  const bearing = shownBearing(map, view.bearing);
  return { ...view, center: unpadCenter(view.center, view.zoom, bearing, padding) };
}

/** A raster map can't rotate: it ignores the heading and stays north-up. */
function shownBearing(map: google.maps.Map, bearing: number): number {
  return map.getRenderingType() === google.maps.RenderingType.RASTER ? 0 : bearing;
}

function readBounds(map: google.maps.Map): Bounds | undefined {
  const bounds = map.getBounds();
  if (!bounds) return undefined;
  return {
    northEast: fromGoogle(bounds.getNorthEast()),
    southWest: fromGoogle(bounds.getSouthWest()),
  };
}

// A hidden screen lays the map out at 0×0.
function hasSize(el: HTMLElement | null): boolean {
  return !!(el?.clientWidth && el.clientHeight);
}

// False for a map in a 0×0 container, whose bounds are a single point.
function coversArea(map: google.maps.Map): boolean {
  const bounds = readBounds(map);
  if (!bounds) return false;
  const { northEast: ne, southWest: sw } = bounds;
  return ne.latitude !== sw.latitude && ne.longitude !== sw.longitude;
}

function cameraEvent(
  map: google.maps.Map,
  padding: EdgeInsets,
  gesture: boolean
): CameraEvent | undefined {
  const bounds = readBounds(map);
  if (!bounds || !map.getCenter()) return undefined;
  return { camera: readCamera(map, padding), bounds, gesture };
}

function toGoogle(c: { latitude: number; longitude: number }): google.maps.LatLngLiteral {
  return { lat: c.latitude, lng: c.longitude };
}

function fromGoogle(c: google.maps.LatLng) {
  return { latitude: c.lat(), longitude: c.lng() };
}
