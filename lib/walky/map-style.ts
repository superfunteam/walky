import type { StyleSpecification } from 'maplibre-gl';

/**
 * "Walky paper": a deliberately quiet basemap. Cream land, white streets,
 * sage parks, soft water, faint street names up close, and nothing else,
 * so the orange route is the loudest thing on screen.
 * Tiles: OpenFreeMap (OpenMapTiles schema), free and keyless.
 */
const TILES = 'https://tiles.openfreemap.org';
export const MAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

export const MAP_COLORS = {
  land: '#f1f2ea',
  route: '#ff773d',
  routeQuiet: '#ffc2a6',
  casing: '#ffffff',
  start: '#215741',
  end: '#173e32',
  you: '#215741',
};

const line = [
  'match',
  ['geometry-type'],
  ['LineString', 'MultiLineString'],
  true,
  false,
];
const poly = [
  'match',
  ['geometry-type'],
  ['Polygon', 'MultiPolygon'],
  true,
  false,
];
const width = (z13: number, z20: number, base = 1.45) => [
  'interpolate',
  ['exponential', base],
  ['zoom'],
  13,
  z13,
  20,
  z20,
];

export const walkyMapStyle = {
  version: 8,
  glyphs: `${TILES}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    omt: {
      type: 'vector',
      url: `${TILES}/planet`,
      attribution: MAP_ATTRIBUTION,
    },
  },
  layers: [
    {
      id: 'land',
      type: 'background',
      paint: { 'background-color': MAP_COLORS.land },
    },
    {
      id: 'green',
      type: 'fill',
      source: 'omt',
      'source-layer': 'landcover',
      filter: [
        'all',
        poly,
        ['match', ['get', 'class'], ['grass', 'wood', 'wetland'], true, false],
      ],
      paint: { 'fill-color': '#e2ead4', 'fill-opacity': 0.75 },
    },
    {
      id: 'parks',
      type: 'fill',
      source: 'omt',
      'source-layer': 'park',
      filter: poly,
      paint: { 'fill-color': '#dce7cb' },
    },
    {
      id: 'play',
      type: 'fill',
      source: 'omt',
      'source-layer': 'landuse',
      filter: [
        'all',
        poly,
        [
          'match',
          ['get', 'class'],
          ['pitch', 'playground', 'track', 'stadium', 'cemetery'],
          true,
          false,
        ],
      ],
      paint: { 'fill-color': '#e2ead4' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'omt',
      'source-layer': 'water',
      filter: ['all', poly, ['!=', ['get', 'brunnel'], 'tunnel']],
      paint: { 'fill-color': '#cfe1e3' },
    },
    {
      id: 'creeks',
      type: 'line',
      source: 'omt',
      'source-layer': 'waterway',
      filter: line,
      paint: { 'line-color': '#cfe1e3', 'line-width': width(1, 4) },
    },
    {
      id: 'buildings',
      type: 'fill',
      source: 'omt',
      'source-layer': 'building',
      minzoom: 15,
      paint: {
        'fill-color': '#e8e9e0',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 16, 0.8],
      },
    },
    {
      id: 'paths',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 14,
      filter: ['all', line, ['==', ['get', 'class'], 'path']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#c8d1bd',
        'line-width': width(1, 2.5, 1.2),
        'line-dasharray': [2, 1.6],
      },
    },
    {
      id: 'streets-edge',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: [
        'all',
        line,
        [
          'match',
          ['get', 'class'],
          [
            'minor',
            'service',
            'track',
            'tertiary',
            'secondary',
            'primary',
            'trunk',
            'motorway',
          ],
          true,
          false,
        ],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#e0e3d8', 'line-width': width(2.4, 24) },
    },
    {
      id: 'streets',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: [
        'all',
        line,
        ['match', ['get', 'class'], ['minor', 'service', 'track'], true, false],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': width(1.4, 20) },
    },
    {
      id: 'roads',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 8,
      filter: [
        'all',
        line,
        [
          'match',
          ['get', 'class'],
          ['tertiary', 'secondary', 'primary', 'trunk', 'motorway'],
          true,
          false,
        ],
      ],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': width(2.2, 24) },
    },
    {
      id: 'street-names',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'transportation_name',
      minzoom: 15,
      filter: line,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-letter-spacing': 0.04,
      },
      paint: {
        'text-color': '#8d9787',
        'text-halo-color': MAP_COLORS.land,
        'text-halo-width': 1.4,
      },
    },
  ],
} as StyleSpecification;
