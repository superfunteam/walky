import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { MAP_COLORS, walkyMapStyle } from '@/lib/walky/map-style';

setWorkerUrl(workerUrl);

export type LngLat = [number, number];
export type MapPosition = { lng: number; lat: number; accuracy: number };
export type MapPadding = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

type Props = {
  segments: LngLat[][];
  /** Bump to push new route data without diffing arrays. */
  version: number;
  position?: MapPosition | null;
  follow?: boolean;
  onUserMove?: () => void;
  start?: LngLat | null;
  end?: LngLat | null;
  gate?: LngLat | null;
  highlight?: LngLat[] | null;
  /** Change to frame the whole route again. */
  fitKey?: string | number;
  padding?: MapPadding;
  interactive?: boolean;
  label: string;
  className?: string;
  fallback?: ReactNode;
};

const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 };

const FLAG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22V4"/><path d="M4 4h13l-2.5 4.5L17 13H4"/></svg>`;

function routeData(segments: LngLat[][]) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'MultiLineString' as const,
      coordinates: segments.filter((s) => s.length > 1),
    },
  };
}

/** Pixel radius stops that keep a GPS accuracy circle true to scale. */
function accuracyFeature(p: MapPosition) {
  // MapLibre uses 512 px tiles: metres per pixel at zoom 0.
  const mpp0 = 78271.517 * Math.cos((p.lat * Math.PI) / 180);
  return {
    type: 'Feature' as const,
    properties: { r0: p.accuracy / mpp0, r22: (p.accuracy / mpp0) * 2 ** 22 },
    geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
  };
}

export default function TrackMap({
  segments,
  version,
  position,
  follow = false,
  onUserMove,
  start,
  end,
  gate,
  highlight,
  fitKey,
  padding = NO_PADDING,
  interactive = true,
  label,
  className = '',
  fallback,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const puck = useRef<Marker | null>(null);
  const flag = useRef<Marker | null>(null);
  const moved = useRef(onUserMove);
  // Bumps whenever the style (re)loads, including after a lost WebGL context.
  const [epoch, setEpoch] = useState(0);
  const ready = epoch > 0;
  const [failed, setFailed] = useState(false);
  const centered = useRef(false);
  const framed = useRef<string | number | undefined>(undefined);

  useEffect(() => {
    moved.current = onUserMove;
  }, [onUserMove]);

  useEffect(() => {
    if (!host.current) return;
    let instance: MapLibre;
    try {
      instance = new MapLibre({
        container: host.current,
        style: walkyMapStyle,
        center: [-97.74, 30.27],
        zoom: 3,
        maxZoom: 19,
        interactive,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        attributionControl: { compact: true },
        fadeDuration: 150,
      });
    } catch {
      setFailed(true);
      return;
    }
    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();
    instance.on('dragstart', (event) => {
      if (event.originalEvent) moved.current?.();
    });
    instance.on('error', () => {
      /* Missing tiles (offline) still leave the route on a plain background. */
    });
    // Draw as soon as the style is ready rather than waiting for every tile,
    // so the route appears even on a slow connection or with no tiles at all.
    instance.on('style.load', () => {
      if (instance.getSource('route')) {
        setEpoch((n) => n + 1);
        return;
      }
      instance.addSource('route', { type: 'geojson', data: EMPTY });
      instance.addSource('lap', { type: 'geojson', data: EMPTY });
      instance.addSource('marks', { type: 'geojson', data: EMPTY });
      instance.addSource('accuracy', { type: 'geojson', data: EMPTY });
      const lineLayout = {
        'line-cap': 'round' as const,
        'line-join': 'round' as const,
      };
      const widths = (a: number, b: number) =>
        [
          'interpolate',
          ['linear'],
          ['zoom'],
          12,
          a,
          18,
          b,
        ] as unknown as number;
      instance.addLayer({
        id: 'accuracy',
        type: 'circle',
        source: 'accuracy',
        paint: {
          'circle-radius': [
            'interpolate',
            ['exponential', 2],
            ['zoom'],
            0,
            ['get', 'r0'],
            22,
            ['get', 'r22'],
          ],
          'circle-color': MAP_COLORS.you,
          'circle-opacity': 0.1,
          'circle-stroke-color': MAP_COLORS.you,
          'circle-stroke-opacity': 0.25,
          'circle-stroke-width': 1,
        },
      });
      instance.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: lineLayout,
        paint: { 'line-color': MAP_COLORS.casing, 'line-width': widths(6, 13) },
      });
      instance.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: lineLayout,
        paint: { 'line-color': MAP_COLORS.route, 'line-width': widths(3.2, 7) },
      });
      instance.addLayer({
        id: 'lap-casing',
        type: 'line',
        source: 'lap',
        layout: lineLayout,
        paint: { 'line-color': MAP_COLORS.casing, 'line-width': widths(8, 15) },
      });
      instance.addLayer({
        id: 'lap',
        type: 'line',
        source: 'lap',
        layout: lineLayout,
        paint: { 'line-color': MAP_COLORS.route, 'line-width': widths(4.5, 9) },
      });
      instance.addLayer({
        id: 'marks',
        type: 'circle',
        source: 'marks',
        paint: {
          'circle-radius': ['match', ['get', 'kind'], 'end', 7, 6.5],
          'circle-color': [
            'match',
            ['get', 'kind'],
            'end',
            '#ffffff',
            MAP_COLORS.start,
          ],
          'circle-stroke-color': [
            'match',
            ['get', 'kind'],
            'end',
            MAP_COLORS.end,
            '#ffffff',
          ],
          'circle-stroke-width': ['match', ['get', 'kind'], 'end', 4, 3],
        },
      });
      setEpoch((n) => n + 1);
    });
    map.current = instance;
    return () => {
      puck.current?.remove();
      flag.current?.remove();
      puck.current = flag.current = null;
      instance.remove();
      map.current = null;
      centered.current = false;
      framed.current = undefined;
      setEpoch(0);
    };
  }, [interactive]);

  useEffect(() => {
    if (ready) map.current?.setPadding(padding);
  }, [epoch, padding.top, padding.bottom, padding.left, padding.right]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !map.current) return;
    void (map.current.getSource('route') as GeoJSONSource).setData(
      routeData(segments),
    );
  }, [epoch, version, segments]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const quiet = !!highlight?.length;
    void (map.current.getSource('lap') as GeoJSONSource).setData(
      quiet
        ? {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: highlight! },
          }
        : EMPTY,
    );
    map.current.setPaintProperty(
      'route',
      'line-color',
      quiet ? MAP_COLORS.routeQuiet : MAP_COLORS.route,
    );
  }, [epoch, highlight]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const features = [
      ...(start ? [{ kind: 'start', at: start }] : []),
      ...(end ? [{ kind: 'end', at: end }] : []),
    ].map(({ kind, at }) => ({
      type: 'Feature' as const,
      properties: { kind },
      geometry: { type: 'Point' as const, coordinates: at },
    }));
    void (map.current.getSource('marks') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features,
    });
  }, [epoch, start?.[0], start?.[1], end?.[0], end?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !map.current) return;
    if (!gate) {
      flag.current?.remove();
      flag.current = null;
      return;
    }
    if (!flag.current) {
      const el = document.createElement('div');
      el.className = 'map-gate';
      el.innerHTML = FLAG;
      el.title = 'Lap line';
      flag.current = new Marker({ element: el, anchor: 'bottom-left' });
    }
    flag.current.setLngLat(gate).addTo(map.current);
  }, [epoch, gate?.[0], gate?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready || !map.current) return;
    const source = map.current.getSource('accuracy') as GeoJSONSource;
    if (!position) {
      void source.setData(EMPTY);
      puck.current?.remove();
      puck.current = null;
      return;
    }
    void source.setData(accuracyFeature(position));
    if (!puck.current) {
      const el = document.createElement('div');
      el.className = 'map-you';
      el.innerHTML = '<i></i>';
      puck.current = new Marker({ element: el });
    }
    puck.current.setLngLat([position.lng, position.lat]).addTo(map.current);
    if (follow) {
      if (!centered.current) {
        map.current.jumpTo({
          center: [position.lng, position.lat],
          zoom: 16.6,
        });
        centered.current = true;
      } else
        map.current.easeTo({
          center: [position.lng, position.lat],
          duration: 700,
        });
    }
  }, [epoch, position, follow]);

  useEffect(() => {
    if (!ready || !map.current || fitKey === undefined) return;
    const coords = segments.flat();
    if (!coords.length) return;
    const bounds = coords.reduce(
      (b, c) => b.extend(c),
      new LngLatBounds(coords[0], coords[0]),
    );
    const first = framed.current === undefined;
    framed.current = fitKey;
    map.current.fitBounds(bounds, {
      padding: 44,
      maxZoom: 17.2,
      duration: first ? 0 : 650,
    });
  }, [epoch, fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed)
    return (
      <div className={`track-map is-fallback ${className}`} aria-label={label}>
        {fallback}
      </div>
    );
  return (
    <div
      ref={host}
      className={`track-map ${className}`}
      role="region"
      aria-label={label}
    />
  );
}
