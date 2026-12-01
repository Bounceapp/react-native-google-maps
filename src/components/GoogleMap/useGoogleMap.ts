/// <reference types="google.maps" />
'use client';

import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';

import type { Camera, CircleData, MarkerData, PolygonData, PolylineData } from '../../types';
import { isDev } from './helpers/dev';
import { Differ } from './helpers/diff';
import {
  addInsets,
  clampWebZoom,
  fitBounds,
  isZeroInsets,
  padCenter,
  toInsets,
} from './helpers/fitBounds';
import { warnIfUnknownMapType } from './helpers/mapType';
import { Ready } from './helpers/ready';
import {
  animateCamera,
  cameraEvent,
  coversArea,
  fromGoogle,
  hasSize,
  readBounds,
  readCamera,
  shownBearing,
  toGoogle,
} from './helpers/webCamera';
import {
  circleOptions,
  polygonOptions,
  polylineOptions,
  WebMarkerLayer,
  WebShapeLayer,
} from './helpers/webLayers';
import { dynamicOptions, loadMapsApi } from './helpers/webMap';
import {
  toWireCircle,
  toWireMarker,
  toWirePolygon,
  type WireCircle,
  type WireMarker,
  type WirePolygon,
} from './helpers/wire';
import type { AnimateCameraOptions, GoogleMapProps, GoogleMapRef } from './types';

let warnedNoMapId = false;

/**
 * The web map, for `GoogleMap.react.tsx` and `GoogleMap.web.tsx`: loads Maps JS, creates the map
 * in `container` once it is mounted, keeps markers and shapes in sync and answers the ref. The
 * component only renders the element around `container`. `onSize` takes a size the component's
 * layout reported (RN-web's `onLayout`), for when the element itself reads 0×0.
 */
export function useGoogleMap(props: GoogleMapProps, ref: Ref<GoogleMapRef> | undefined) {
  const { markers, polylines, polygons, circles } = props;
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
    if (isDev() && !latest.current.mapId && latest.current.markers?.length && !warnedNoMapId) {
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

    loadMapsApi(p.apiKey, p.language).then(([{ Map }]) => {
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

  const onSize = (width: number, height: number) => {
    // A hidden screen is laid out at 0×0; keep the last real size for fits made meanwhile.
    if (width && height) size.current = { width, height };
  };

  return { container, onSize };
}
