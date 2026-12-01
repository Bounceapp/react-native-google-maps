'use client';

import { requireNativeView } from 'expo';
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import type { LayoutChangeEvent, NativeSyntheticEvent, ViewProps } from 'react-native';

import type {
  Bounds,
  Camera,
  CircleData,
  EdgeInsets,
  MarkerData,
  PolygonData,
  PolylineData,
} from '../../types';
import { Differ, isEmptyDiff } from './helpers/diff';
import { fitBounds, toInsets } from './helpers/fitBounds';
import { warnIfUnknownMapType } from './helpers/mapType';
import { Ready } from './helpers/ready';
import {
  toWireCircle,
  toWireMarker,
  toWirePolygon,
  toWirePolyline,
  type WireCircle,
  type WireDiff,
  type WireMarker,
  type WirePolygon,
  type WirePolyline,
} from './helpers/wire';
import type {
  CameraEvent,
  GoogleMapProps,
  GoogleMapRef,
  MapPressEvent,
  MarkerPressEvent,
} from './types';

type NativeEvent<T> = (event: NativeSyntheticEvent<T>) => void;

type NativeProps = ViewProps &
  Omit<
    GoogleMapProps,
    | 'style'
    | 'markers'
    | 'polylines'
    | 'polygons'
    | 'circles'
    | 'mapStyle'
    | 'onMapReady'
    | 'onPress'
    | 'onMarkerPress'
    | 'onMarkerHover'
    | 'onCameraMoveStart'
    | 'onCameraIdle'
    | 'gestureHandling'
    | 'zoomControlsPosition'
    | 'apiKey'
    | 'language'
  > & {
    mapStyle?: string;
    /** Carries the laid-out size in dp/pt, so fitBounds works before the JS onLayout event lands. */
    onMapReady?: NativeEvent<{ width: number; height: number }>;
    onMapPress?: NativeEvent<MapPressEvent>;
    onMarkerPress?: NativeEvent<MarkerPressEvent>;
    onCameraMoveStart?: NativeEvent<{ gesture: boolean }>;
    onCameraIdle?: NativeEvent<CameraEvent>;
    ref?: Ref<NativeMethods>;
  };

type NativeMethods = {
  applyMarkers: (diff: WireDiff<WireMarker>) => Promise<void>;
  applyPolylines: (diff: WireDiff<WirePolyline>) => Promise<void>;
  applyPolygons: (diff: WireDiff<WirePolygon>) => Promise<void>;
  applyCircles: (diff: WireDiff<WireCircle>) => Promise<void>;
  /**
   * With `padding`, native puts the camera's target in the middle of the view minus it, at the
   * zoom the map will show and its bearing, read when the move starts.
   */
  animateCamera: (
    camera: Partial<Camera>,
    duration: number,
    padding: EdgeInsets | null
  ) => Promise<void>;
  getCamera: () => Promise<Required<Camera>>;
  getBounds: () => Promise<Bounds>;
};

const NativeGoogleMap = requireNativeView<NativeProps>('RNGoogleMaps');

export function GoogleMap({
  ref,
  markers,
  polylines,
  polygons,
  circles,
  mapStyle,
  onMapReady,
  onPress,
  onMarkerPress,
  onMarkerHover: _onMarkerHover,
  onCameraMoveStart,
  onCameraIdle,
  // Web only.
  gestureHandling: _gestureHandling,
  zoomControlsPosition: _zoomControlsPosition,
  apiKey: _apiKey,
  language: _language,
  className: _className,
  dataSet: _dataSet,
  ...props
}: GoogleMapProps & { ref?: Ref<GoogleMapRef> }) {
  const nativeRef = useRef<NativeMethods>(null);
  const size = useRef({ width: 0, height: 0 });
  const [markerDiffer] = useState(() => new Differ<MarkerData, WireMarker>(toWireMarker));
  const [polylineDiffer] = useState(() => new Differ<PolylineData, WirePolyline>(toWirePolyline));
  const [polygonDiffer] = useState(() => new Differ<PolygonData, WirePolygon>(toWirePolygon));
  const [circleDiffer] = useState(() => new Differ<CircleData, WireCircle>(toWireCircle));

  // Nothing can be sent before the native view is mounted. On Android, Fabric mounts on the UI
  // thread after JS commits, so even layout effects can be too early. onMapReady is the first
  // moment the view (and the map) is known to exist; diffs start flowing from there.
  const [ready] = useState(() => new Ready());
  useEffect(() => {
    ready.reopen();
    return () => ready.close();
  }, [ready]);

  // Read by handlers and the ref, which outlive the render they were created in. Declared before
  // the sync effects so they see this commit's values.
  const latest = useRef({ markers, polylines, polygons, circles, props });
  useLayoutEffect(() => {
    latest.current = { markers, polylines, polygons, circles, props };
  });

  const sync = <Source extends { id: string }, Wire extends { id: string }>(
    differ: Differ<Source, Wire>,
    items: Source[] | undefined,
    apply: (native: NativeMethods, diff: WireDiff<Wire>) => Promise<void>
  ) => {
    if (!ready.settled || !nativeRef.current) return;
    const diff = differ.next(items);
    if (isEmptyDiff(diff)) return;
    apply(nativeRef.current, diff).catch((error: unknown) => {
      // One bad item fails the whole batch, so the rest of it may be missing on native too.
      differ.invalidate(diff);
      warn(error);
    });
  };
  const syncMarkers = () =>
    sync(markerDiffer, latest.current.markers, (n, diff) => n.applyMarkers(diff));
  const syncPolylines = () =>
    sync(polylineDiffer, latest.current.polylines, (n, diff) => n.applyPolylines(diff));
  const syncPolygons = () =>
    sync(polygonDiffer, latest.current.polygons, (n, diff) => n.applyPolygons(diff));
  const syncCircles = () =>
    sync(circleDiffer, latest.current.circles, (n, diff) => n.applyCircles(diff));

  // The differs and `sync` only close over values that live as long as the component (useState
  // instances, refs), and the items are read through `latest`, so each list is the only dependency.
  /* oxlint-disable react-hooks-js/exhaustive-deps */
  useLayoutEffect(syncMarkers, [markers]);
  useLayoutEffect(syncPolylines, [polylines]);
  useLayoutEffect(syncPolygons, [polygons]);
  useLayoutEffect(syncCircles, [circles]);
  /* oxlint-enable react-hooks-js/exhaustive-deps */

  const handleMapReady = (e: NativeSyntheticEvent<{ width: number; height: number }>) => {
    // Native is laid out by now; JS's own onLayout event may still be on its way.
    const { width, height } = e.nativeEvent;
    if (width && height) size.current = { width, height };
    ready.resolve();
    syncMarkers();
    syncPolylines();
    syncPolygons();
    syncCircles();
    onMapReady?.();
  };

  const whenReady = async () => {
    await ready.promise;
    return native(nativeRef);
  };

  useImperativeHandle(
    ref,
    (): GoogleMapRef => ({
      animateCamera: async (camera, options) => {
        const map = await whenReady();
        // Without a centre, the target stays put, so repeated calls don't drift.
        const padding =
          options?.padding !== undefined && camera.center ? toInsets(options.padding) : null;
        return map.animateCamera(camera, options?.duration ?? -1, padding);
      },
      fitBounds: async (coordinates, options) => {
        // The fit depends on the map's size, which is only known once it is laid out.
        const map = await whenReady();
        const insets = toInsets(options?.padding);
        const camera = fitBounds({
          coordinates,
          size: size.current,
          insets,
          mapPadding: latest.current.props.padding,
        });
        if (!camera) return;
        // The SDK centres inside the map's padding; native shifts the centre by the insets.
        await map.animateCamera(
          { ...camera, bearing: 0, tilt: 0 },
          options?.animated === false ? 0 : -1,
          insets
        );
      },
      getCamera: async () => (await whenReady()).getCamera(),
      getBounds: async () => (await whenReady()).getBounds(),
    }),
    // oxlint-disable-next-line react-hooks-js/exhaustive-deps -- whenReady only closes over `ready` and refs; props come through `latest`.
    []
  );

  useEffect(() => warnIfUnknownMapType(props.mapType), [props.mapType]);

  const mapStyleJson = mapStyle ? JSON.stringify(mapStyle) : undefined;

  return (
    <NativeGoogleMap
      ref={nativeRef}
      {...props}
      onLayout={(e: LayoutChangeEvent) => {
        // A hidden screen is laid out at 0×0; keep the last real size for fits made meanwhile.
        const { width, height } = e.nativeEvent.layout;
        if (width && height) size.current = { width, height };
        props.onLayout?.(e);
      }}
      mapStyle={mapStyleJson}
      onMapReady={handleMapReady}
      onMapPress={onPress && ((e) => onPress(e.nativeEvent))}
      onMarkerPress={onMarkerPress && ((e) => onMarkerPress(e.nativeEvent))}
      onCameraMoveStart={onCameraMoveStart && ((e) => onCameraMoveStart(e.nativeEvent))}
      onCameraIdle={onCameraIdle && ((e) => onCameraIdle(e.nativeEvent))}
    />
  );
}

function native(ref: { current: NativeMethods | null }): NativeMethods {
  if (!ref.current) throw new Error('react-native-google-maps: the map is not mounted');
  return ref.current;
}

function warn(error: unknown) {
  if (__DEV__) console.warn('react-native-google-maps:', error);
}
