import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';

import { Differ, isEqual } from './internal/diff';
import { fitBounds } from './internal/fitBounds';
import { warnIfUnknownMapType } from './internal/mapType';
import { Ready, unmountedError } from './internal/ready';
import {
  circleOptions,
  polygonOptions,
  polylineOptions,
  WebMarkerLayer,
  WebShapeLayer,
} from './internal/webLayers';
import { WebUserLocationDot } from './internal/webUserLocation';
import {
  toWireCircle,
  toWireMarker,
  toWirePolygon,
  type WireCircle,
  type WireMarker,
  type WirePolygon,
} from './internal/wire';
import type {
  Bounds,
  Camera,
  CameraEvent,
  CircleData,
  GoogleMapProps,
  GoogleMapRef,
  MapType,
  MarkerData,
  PolygonData,
  PolylineData,
} from './types';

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
  const userLocationDot = useRef<WebUserLocationDot>(null);
  const polylineLayer = useRef<WebShapeLayer<PolylineData, google.maps.PolylineOptions>>(null);
  const polygonLayer = useRef<WebShapeLayer<WirePolygon, google.maps.PolygonOptions>>(null);
  const circleLayer = useRef<WebShapeLayer<WireCircle, google.maps.CircleOptions>>(null);
  const [ready] = useState(() => new Ready());

  // Set while a move we started is running, so idle events can report `gesture: false`.
  // Starts raised: the initial load isn't a user gesture.
  const apiMove = useRef(true);
  const moving = useRef(false);

  const syncMarkers = () => {
    if (!markerLayer.current || !markerDiffer.current) return;
    // Maps JS stacks markers added to a hidden map at its centre; wait for the resize observer.
    if (!container.current?.clientWidth || !container.current.clientHeight) return;
    if (__DEV__ && !latest.current.mapId && latest.current.markers?.length && !warnedNoMapId) {
      warnedNoMapId = true;
      console.warn('react-native-google-maps: markers need a mapId on web; none are drawn.');
    }
    const diff = markerDiffer.current.next(latest.current.markers);
    markerLayer.current.apply(diff.upserts, diff.removes);
  };
  const syncUserLocation = () => {
    if (!userLocationDot.current) return;
    const { showsUserLocation, userLocation, mapId } = latest.current;
    if (!showsUserLocation || !userLocation) return userLocationDot.current.hide();
    if (!container.current?.clientWidth || !container.current.clientHeight) return;
    if (__DEV__ && !mapId && !warnedNoMapId) {
      warnedNoMapId = true;
      console.warn(
        'react-native-google-maps: the user location needs a mapId on web; none is drawn.'
      );
    }
    userLocationDot.current.show(userLocation);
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
    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(() => {
            syncMarkers();
            syncUserLocation();
          });
    resizeObserver?.observe(container.current!);

    load(p.apiKey, p.language).then(([{ Map }]) => {
      if (cancelled || !container.current) return;
      const instance = new Map(container.current, {
        center: toGoogle(p.initialCamera.center),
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
      markerLayer.current = new WebMarkerLayer(
        instance,
        (id) => latest.current.onMarkerPress?.({ id }),
        (id) => latest.current.onMarkerHover?.({ id })
      );
      userLocationDot.current = new WebUserLocationDot(instance);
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
        instance.addListener('bounds_changed', () => {
          if (moving.current) return;
          moving.current = true;
          latest.current.onCameraMoveStart?.({ gesture: !apiMove.current });
        }),
        instance.addListener('idle', () => {
          const event = cameraEvent(instance, !apiMove.current);
          moving.current = false;
          if (!event) return;
          latest.current.onCameraIdle?.(event);
        })
      );

      // The first idle means the projection exists, so bounds and camera reads work.
      google.maps.event.addListenerOnce(instance, 'idle', () => {
        if (cancelled) return;
        apiMove.current = false;
        // The container is laid out by now; RN-web's onLayout may still be on its way.
        measure();
        ready.resolve();
        syncMarkers();
        syncUserLocation();
        syncPolylines();
        syncPolygons();
        syncCircles();
        latest.current.onMapReady?.();
      });
    });

    return () => {
      cancelled = true;
      ready.close();
      resizeObserver?.disconnect();
      listeners.forEach((l) => l.remove());
      markerLayer.current?.clear();
      userLocationDot.current?.hide();
      polylineLayer.current?.clear();
      polygonLayer.current?.clear();
      circleLayer.current?.clear();
      markerLayer.current = null;
      userLocationDot.current = null;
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
  useLayoutEffect(syncUserLocation, [
    props.showsUserLocation,
    props.userLocation?.latitude,
    props.userLocation?.longitude,
  ]);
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
    const animate = async (camera: Partial<Camera>, duration?: number) => {
      const instance = await currentMap();
      apiMove.current = true;
      let moved = false;
      try {
        moved = await animateCamera(
          instance,
          camera,
          duration ?? 300,
          () => map.current !== instance
        );
      } finally {
        // Leave the flag up until the idle event that follows this move. A move to the camera's
        // current position fires no idle at all, so lower it at once or every later gesture
        // would be reported as programmatic.
        if (moved)
          google.maps.event.addListenerOnce(instance, 'idle', () => (apiMove.current = false));
        else apiMove.current = false;
      }
    };
    return {
      animateCamera: (camera, options) => animate(camera, options?.duration),
      fitBounds: async (coordinates, options) => {
        const { padding, minZoom, maxZoom } = latest.current;
        const insets =
          typeof options?.padding === 'number'
            ? {
                top: options.padding,
                right: options.padding,
                bottom: options.padding,
                left: options.padding,
              }
            : options?.padding;
        const camera = fitBounds({
          coordinates,
          size: measure(),
          insets,
          mapPadding: padding,
          sdkAppliesPadding: false,
          minZoom,
          maxZoom,
        });
        if (camera)
          await animate(
            { ...camera, bearing: 0, tilt: 0 },
            options?.animated === false ? 0 : undefined
          );
      },
      getCamera: async () => readCamera(await currentMap()),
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
 * with whether the camera moved at all; rejects, like native, if the map unmounts meanwhile.
 */
function animateCamera(
  map: google.maps.Map,
  target: Partial<Camera>,
  duration: number,
  unmounted: () => boolean
): Promise<boolean> {
  const from = readCamera(map);
  const to: Required<Camera> = {
    center: target.center ?? from.center,
    zoom: target.zoom ?? from.zoom,
    bearing: target.bearing ?? from.bearing,
    tilt: target.tilt ?? from.tilt,
  };
  if (isEqual(from, to)) return Promise.resolve(false);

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
      const t = Math.min(1, (now - start) / duration);
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      apply({
        center: {
          latitude: from.center.latitude + (to.center.latitude - from.center.latitude) * e,
          longitude: from.center.longitude + (to.center.longitude - from.center.longitude) * e,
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

function readCamera(map: google.maps.Map): Required<Camera> {
  return {
    center: fromGoogle(map.getCenter()!),
    zoom: map.getZoom() ?? 0,
    bearing: map.getHeading() ?? 0,
    tilt: map.getTilt() ?? 0,
  };
}

function readBounds(map: google.maps.Map): Bounds | undefined {
  const bounds = map.getBounds();
  if (!bounds) return undefined;
  return {
    northEast: fromGoogle(bounds.getNorthEast()),
    southWest: fromGoogle(bounds.getSouthWest()),
  };
}

function cameraEvent(map: google.maps.Map, gesture: boolean): CameraEvent | undefined {
  const bounds = readBounds(map);
  if (!bounds || !map.getCenter()) return undefined;
  return { camera: readCamera(map), bounds, gesture };
}

function toGoogle(c: { latitude: number; longitude: number }): google.maps.LatLngLiteral {
  return { lat: c.latitude, lng: c.longitude };
}

function fromGoogle(c: google.maps.LatLng) {
  return { latitude: c.lat(), longitude: c.lng() };
}
