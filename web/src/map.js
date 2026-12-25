import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { money } from './filter.js';

export const HOME = { bounds: [[72.8, 33.46], [73.26, 33.76]] };
const LIGHT = { land: '#eef1ec', green: '#d9e6d3', water: '#b9d3df', road: '#ffffff', case: '#d5dad3', main: '#fbe6ae', build: '#e2e6e0', text: '#4a5450', halo: '#f6f8f4',
  ok: '#17734a', part: '#94620a', warn: '#b9480e', bad: '#b3202c', none: '#4b5794', proj: '#3b3f9e', dot: '#ffffff' };
const DARK = { land: '#161b22', green: '#1a2623', water: '#12283a', road: '#2c343f', case: '#10141a', main: '#4c4a3a', build: '#1e252e', text: '#a5b0bd', halo: '#12161c',
  ok: '#4cc38a', part: '#e0ad4a', warn: '#f0884e', bad: '#f2707a', none: '#94a1ea', proj: '#b3b8ff', dot: '#12161c' };
const FONT = ['Noto Sans Regular'], BOLD = ['Noto Sans Bold'];
const cls = (...c) => ['in', ['get', 'class'], ['literal', c]];
const verdictColor = (c) => ['match', ['get', 'v'], 'noc', c.ok, 'plan', c.part, 'revoked', c.warn, 'mixed', c.warn, 'illegal', c.bad, 'project', c.proj, c.none];

function style(c, quiet) { // quiet: smaller marks on a small screen, so the map reads as a map
  const width = (a, b) => ['interpolate', ['exponential', 1.5], ['zoom'], 9, a, 17, b];
  const roads = (id, classes, color, a, b, minzoom = 8) => ({ id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom, filter: cls(...classes),
    layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width(a, b) } });
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' },
      shapes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      places: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      { id: 'green', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('wood', 'grass'), paint: { 'fill-color': c.green, 'fill-opacity': 0.7 } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': c.green, 'fill-opacity': 0.8 } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14, paint: { 'fill-color': c.build } },
      roads('r-small', ['minor', 'service', 'tertiary'], c.road, 0.3, 9, 12),
      roads('r-case', ['motorway', 'trunk', 'primary', 'secondary'], c.case, 1.6, 20),
      roads('r-mid', ['primary', 'secondary'], c.road, 0.8, 15),
      roads('r-big', ['motorway', 'trunk'], c.main, 1.1, 16),
      { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 10, filter: cls('rail', 'transit'), paint: { 'line-color': c.case, 'line-width': 1.2, 'line-dasharray': [4, 3] } },
      { id: 'shape-fill', type: 'fill', source: 'shapes', paint: { 'fill-color': verdictColor(c), 'fill-opacity': ['case', ['get', 'on'], 0.13, 0.03] } },
      { id: 'shape-line', type: 'line', source: 'shapes', paint: { 'line-color': verdictColor(c), 'line-width': ['case', ['get', 'sel'], 3, 1.2], 'line-opacity': ['case', ['get', 'on'], 0.8, 0.25] } },
      { id: 't-road', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 12, filter: cls('motorway', 'trunk', 'primary', 'secondary'),
        layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': FONT, 'text-size': 11 }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.4 } },
      { id: 't-place', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 14, filter: cls('city', 'town', 'suburb'),
        layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': BOLD, 'text-size': ['match', ['get', 'class'], 'city', 16, 'town', 13, 11] }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'dots', type: 'circle', source: 'places', layout: { 'circle-sort-key': ['get', 'n'] },
        paint: { 'circle-color': ['case', ['get', 'solid'], verdictColor(c), c.dot], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['*', quiet ? 0.36 : 0.62, ['get', 'r']], 13, ['get', 'r']],
          'circle-stroke-color': ['case', ['get', 'sel'], c.text, ['get', 'solid'], c.dot, verdictColor(c)], 'circle-stroke-width': ['case', ['get', 'sel'], 3.5, 1.6], 'circle-opacity': 0.94 } },
      { id: 'count', type: 'symbol', source: 'places', filter: ['>', ['get', 'n'], 1], minzoom: quiet ? 11.4 : 10.6,
        layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': BOLD, 'text-size': 11, 'symbol-sort-key': ['-', 0, ['get', 'n']] }, paint: { 'text-color': c.dot } },
      { id: 'name', type: 'symbol', source: 'places', minzoom: 11.6,
        layout: { 'text-field': ['format', ['get', 'name'], { 'text-font': ['literal', BOLD] }, ['case', ['==', ['get', 'price'], ''], '', ['concat', '\n', ['get', 'price']]], {}], 'text-font': FONT, 'text-size': 11.5,
          'text-anchor': 'top', 'text-offset': [0, 1.25], 'text-max-width': 10, 'text-optional': true, 'symbol-sort-key': ['-', 0, ['get', 'n']] },
        paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.8 } },
    ],
  };
}

export function createMap(el, { dark, onPick, quiet = false, padding = 20 }) {
  const map = new maplibregl.Map({ container: el, style: style(dark ? DARK : LIGHT, quiet), bounds: HOME.bounds, fitBoundsOptions: { padding }, minZoom: 8, maxBounds: [[72.2, 33.0], [73.9, 34.2]],
    attributionControl: { compact: !quiet }, dragRotate: false, pitchWithRotate: false, cooperativeGestures: false });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
  const me = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } });
  map.addControl(me, 'bottom-right');
  // Credits start folded behind the (i) button, so they never cover the map on a phone.
  if (!quiet) map.once('load', () => { const a = map.getContainer().querySelector('.maplibregl-ctrl-attrib'); a?.classList.remove('maplibregl-compact-show'); a?.removeAttribute('open'); });
  let last = null;
  const paint = () => { if (last && map.getSource('places')) { map.getSource('places').setData(last.points); map.getSource('shapes').setData(last.shapes); } };
  map.on('style.load', paint);
  map.on('click', (e) => {
    const box = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
    const hit = map.queryRenderedFeatures(box, { layers: ['dots'] })[0] || map.queryRenderedFeatures(e.point, { layers: ['shape-fill'] })[0];
    if (hit) onPick(hit.properties.pid);
  });
  for (const l of ['dots', 'shape-fill']) {
    map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
  }
  return {
    map,
    locate: () => me.trigger(),
    overview(padding) { map.fitBounds(HOME.bounds, { padding, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 }); },
    theme(isDark, small) { map.setStyle(style(isDark ? DARK : LIGHT, small), { diff: false }); },
    // results: what fits. others: official schemes to show as rings even when nobody lists a home there.
    show(results, others, shapes, selected, byId) {
      const feat = (p, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { pid: p.id, name: p.name, sel: p.id === selected, v: p.kind === 'project' ? 'project' : p.verdict, ...props } });
      const on = new Set(results.map((r) => r.place.id));
      const points = results.map((r) => feat(r.place, { n: r.homes.length, solid: r.homes.length > 0, r: r.homes.length ? Math.min(23, 7.5 + Math.sqrt(r.homes.length) * 1.5) : 5, price: r.mid ? `${r.place.kind === 'project' ? 'from ' : ''}${money(r.place.kind === 'project' ? r.from : r.mid)}` : '' }));
      const extra = others.filter((p) => !on.has(p.id)).map((p) => feat(p, { n: 0, solid: false, r: 4.5, price: '' }));
      const sel = byId.get(selected);
      if (sel && !on.has(sel.id) && !extra.some((f) => f.properties.pid === sel.id)) extra.push(feat(sel, { n: 0, solid: false, r: 6, price: '' }));
      const shown = new Set([...on, ...extra.map((f) => f.properties.pid)]);
      last = { points: { type: 'FeatureCollection', features: [...extra, ...points] },
        shapes: { type: 'FeatureCollection', features: shapes.features.filter((f) => shown.has(f.properties.pid)).map((f) => ({ ...f, properties: { pid: f.properties.pid, v: byId.get(f.properties.pid)?.verdict, on: on.has(f.properties.pid), sel: f.properties.pid === selected } })) } };
      paint();
    },
    go(p, offset) { map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 13.2), offset, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700 }); },
  };
}
