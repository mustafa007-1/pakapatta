import '@fontsource-variable/schibsted-grotesk';
import './style.css';
import './phone.css';
import { DEFAULTS, H, MARLA, NEAR, distance, findNames, fromQuery, homeFits, money, search, size, toQuery, unitFits } from './filter.js';
import { VERDICTS, chip, icon, seal, stamp } from './verdict.js';
import { createSheet, swipeRows, tick } from './sheet.js';
import { createMap } from './map.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (u) => (/^https?:\/\//.test(u || '') ? esc(u) : '#'); // links come from other sites' data: only web addresses pass
const out = (u, text) => `<a href="${link(u)}" target="_blank" rel="noopener">${text}</a>`;
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const day = (iso, opt = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(iso).toLocaleDateString('en-GB', { ...opt, timeZone: 'Asia/Karachi' });
const small = matchMedia('(max-width: 639px)'); // the same line as in style.css
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`pp-${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`pp-${k}`, JSON.stringify(v)); } catch { /* private window: works without */ } },
};
const TYPES = { house: 'House', flat: 'Flat', portion: 'Portion', room: 'Room', plot: 'Plot' };
const ICON = {
  find: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="6"/><path d="m13.5 13.5 4 4"/></svg>',
  close: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>',
  filter: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M18.500 7H20M4 17h1.500M11 17h9"/><circle cx="15.700" cy="7" r="2.600"/><circle cx="8.300" cy="17" r="2.600"/></svg>',
  go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.500 3.500 3.600 10.400l7.500 2.500 2.500 7.500z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3.500M8 7l4-3.800L16 7M8 10.500H5.500v10h13v-10H16"/></svg>',
  save: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 3h9v14L10 13.4 5.5 17z"/></svg>',
};

let app, records, recById, placeById, homesBy, shapes, map = null;
let crit = structuredClone(DEFAULTS), results = [], selected = null, shown = 30, tab = 'find';
let check = { q: '', by: '', verdict: '', shown: 40 };
let saved = [];

// ---------- start ----------
async function load(name) {
  const r = await fetch(`./data/${name}.json`);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.json();
}
async function boot() {
  const dark = store.get('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = dark;
  let homes;
  try {
    [app, homes, records, shapes] = await Promise.all(['app', 'homes', 'records', 'shapes'].map(load));
  } catch (e) {
    console.error(e);
    $('pane-find').innerHTML = '<h1>The data did not load</h1><p class="lead">Check your connection, then try again.</p><button class="wide main" id="retry">Try again</button>';
    $('retry').onclick = () => location.reload();
    return;
  }
  placeById = new Map(app.places.map((p) => [p.id, p]));
  recById = new Map(records.map((r) => [r.id, r]));
  homesBy = new Map();
  for (const h of homes) { if (!homesBy.has(h[H.place])) homesBy.set(h[H.place], []); homesBy.get(h[H.place]).push(h); }
  saved = store.get('saved', []).filter((id) => placeById.has(id));
  const hash = readHash();
  fresh();
  legend();
  drawFind();
  drawCheck();
  drawSaved();
  bind();
  startSheets();
  try {
    map = createMap($('map'), { dark: dark === 'dark', quiet: small.matches, onPick: (id) => { if (small.matches) tick(); open(id, { fly: small.matches }); },
      padding: small.matches ? { top: 70, left: 16, right: 60, bottom: Math.min(list.goal, innerHeight * 0.55) + 14 } : 20 });
    window.__map = map.map;
  } catch (e) {
    console.error(e);
    $('map').className = 'nomap';
    $('map').innerHTML = '<p><b>This browser cannot draw the map.</b><br>Search, checks and results all work without it.</p>';
  }
  setTab(hash.tab);
  refresh();
  if (hash.open) open(hash.open);
}

function readHash() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const q = new URLSearchParams(query);
  crit = fromQuery(query);
  if (q.get('q')) check.q = q.get('q').slice(0, 80);
  const list = (q.get('list') || '').split(',').filter((id) => placeById.has(id));
  if (list.length) { saved = [...new Set([...saved, ...list])]; store.set('saved', saved); }
  return { tab: ['find', 'check', 'saved'].includes(path) ? path : 'find', open: placeById.has(q.get('open')) ? q.get('open') : null };
}
function writeHash() {
  const q = new URLSearchParams(tab === 'find' ? toQuery(crit) : '');
  if (tab === 'check' && check.q) q.set('q', check.q);
  if (selected) q.set('open', selected);
  const s = q.toString();
  history.replaceState(null, '', `#/${tab}${s ? `?${s}` : ''}`);
}

function setTab(t) {
  tab = t;
  document.body.dataset.tab = t;
  if (t === 'saved') drawSaved();
  document.querySelectorAll('.tabs button').forEach((b) => (b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  settle(t);
  drawMap();
  writeHash();
}

// ---------- phone: two sheets over one full-screen map ----------
let list = null, card = null;
const barHeight = () => document.querySelector('.tabs').getBoundingClientRect().height;
const room = () => $('panel').offsetHeight;
function startSheets() {
  const under = (v) => { document.body.style.setProperty('--sheet', `${Math.round(Math.min(v, innerHeight * 0.6))}px`); document.body.classList.toggle('tall', v > innerHeight * 0.72); };
  list = createSheet($('panel'), { grab: $('grab'), onMove: under,
    stops: () => { const head = $('pane-find').querySelector('.fhead'), low = barHeight() + 22 + (tab === 'find' && head ? head.offsetHeight + 46 : 96); return [Math.min(low, room() * 0.45), Math.round(room() * 0.54), room()]; } });
  card = createSheet($('detail'), { onMove: under, onDismiss: () => close(),
    stops: () => { const h = $('detail').offsetHeight; return [Math.min(250, h * 0.4), Math.round(h * 0.56), h]; } });
  $('detail').addEventListener('scroll', () => $('detail').classList.toggle('scrolled', $('detail').scrollTop > 30), { passive: true });
  swipeRows($('panel'), { selector: '.row[data-id]', label: (r) => (saved.includes(r.dataset.id) ? 'Remove' : 'Save'), commit: (r) => { tick(14); setTimeout(() => toggleSave(r.dataset.id), 200); } });
  if (small.matches) list.start(list.stops()[1]);
  let w = innerWidth, h = innerHeight;
  addEventListener('resize', () => { // the keyboard changes only the height: leave the sheet alone then
    if (!small.matches || (innerWidth === w && Math.abs(innerHeight - h) > 140 && /INPUT|SELECT/.test(document.activeElement.tagName))) return;
    w = innerWidth; h = innerHeight;
    const i = list.index(), j = card.index();
    if (list.live) selected ? list.to(0, { instant: true }) : list.refit(i);
    if (card.live) card.refit(j);
  });
}
// Each section opens at the height that suits it. The map stays behind all three.
function settle(t) {
  if (!list?.live || selected) return;
  const s = list.stops();
  list.to(t === 'check' ? s[2] : s[1]);
}
function sizeChanged() {
  document.body.classList.remove('open', 'tall');
  selected = null;
  $('detail').hidden = true;
  $('panel').inert = false;
  card.stop();
  if ($('filters').open) $('filters').close();
  if (small.matches) list.start(list.stops()[1]); else { list.stop(); document.body.style.removeProperty('--sheet'); }
  drawFind(); drawCheck(); drawSaved(); refresh();
  map?.theme(document.documentElement.dataset.theme === 'dark', small.matches);
  map?.map.resize();
}

function bind() {
  document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => { close(false); setTab(b.dataset.tab); $('panel').scrollTop = 0; }; });
  $('locate').onclick = () => map?.locate();
  $('filters').addEventListener('click', (e) => { if (e.target === $('filters')) $('filters').close(); });
  $('flt-x').onclick = $('flt-go').onclick = () => $('filters').close();
  $('flt-reset').onclick = () => { crit = { ...structuredClone(DEFAULTS), deal: crit.deal, sort: crit.sort }; drawFind(); refresh(); };
  $('theme').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    store.set('theme', t);
    map?.theme(t === 'dark', small.matches);
  };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { // follow the phone until the person chooses
    if (store.get('theme', null)) return;
    document.documentElement.dataset.theme = e.matches ? 'dark' : 'light';
    map?.theme(e.matches, small.matches);
  });
  $('fresh').onclick = about;
  $('licence').onclick = licence;
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('dialog').open && selected && !e.defaultPrevented) close();
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); (tab === 'check' ? $('cq') : $('fq'))?.focus(); }
  });
  $('dialog').addEventListener('click', (e) => { if (e.target === $('dialog')) $('dialog').close(); });
  addEventListener('hashchange', () => { const h = readHash(); drawFind(); drawCheck(); drawSaved(); setTab(h.tab); refresh(); if (h.open) open(h.open); else close(false); });
  small.addEventListener('change', sizeChanged);
}

function toast(t) {
  $('toast').textContent = t;
  $('toast').classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $('toast').classList.remove('on'), 2600);
}

// ---------- find a home ----------
const RENT = [15e3, 25e3, 35e3, 50e3, 75e3, 1e5, 1.5e5, 2e5, 3e5, 5e5, 1e6];
const BUY = [3e6, 5e6, 7.5e6, 1e7, 1.5e7, 2e7, 3e7, 4e7, 5e7, 7.5e7, 1e8, 1.5e8, 2.5e8, 5e8];
const SIZES = [2, 3, 5, 7, 8, 10, 14, 20, 40, 80];
const sizeName = (m) => (m >= 20 ? plural(m / 20, 'kanal', 'kanal') : `${m} marla`);
const press = (on) => `aria-pressed="${!!on}"`;
const options = (list, value, none, name) => {
  const all = value != null && !list.includes(value) ? [...list, value].sort((a, b) => a - b) : list;
  return `<option value="">${none}</option>${all.map((v) => `<option value="${v}"${v === value ? ' selected' : ''}>${name(v)}</option>`).join('')}`;
};

function drawFind() {
  const prices = crit.deal === 'r' ? RENT : BUY, m = (v) => `Rs ${money(v)}`;
  const kinds = crit.deal === 'r' ? ['house', 'flat', 'portion', 'room'] : ['house', 'flat', 'portion', 'plot'];
  const phone = small.matches, form = `<div class="field"><div class="lab city">City</div><div class="seg" id="f-city" role="group" aria-label="City"><button data-v="" ${press(!crit.city)}>Both</button><button data-v="Islamabad" ${press(crit.city === 'Islamabad')}>Islamabad</button><button data-v="Rawalpindi" ${press(crit.city === 'Rawalpindi')}>Rawalpindi</button></div></div>
    <div class="field"><div class="lab">${crit.deal === 'r' ? 'Rent per month' : 'Price'}</div><div class="pair">
      <select id="f-min" aria-label="Lowest price">${options(prices, crit.min, 'No min', m)}</select><select id="f-max" aria-label="Highest price">${options(prices, crit.max, 'No max', m)}</select></div></div>
    <div class="field"><div class="lab">Bedrooms</div><div class="picks" id="f-beds">${[1, 2, 3, 4, 5].map((b) => `<button data-v="${b}" ${press(crit.beds.includes(b))} aria-label="${b}${b === 5 ? ' or more' : ''} bedrooms">${b}${b === 5 ? '+' : ''}</button>`).join('')}</div></div>
    <div class="field"><div class="lab">Type</div><div class="picks" id="f-types">${kinds.map((t) => `<button data-v="${t}" ${press(crit.types.includes(t))}>${TYPES[t]}</button>`).join('')}</div></div>
    <details class="more" id="f-more"${crit.minMarla != null || crit.maxMarla != null || crit.near.length || crit.legal || crit.projects || phone ? ' open' : ''}><summary>Size, legal status and nearby</summary>
      <div class="field"><div class="lab">Size</div><div class="pair"><select id="f-smin" aria-label="Smallest size">${options(SIZES, crit.minMarla, 'No min', sizeName)}</select><select id="f-smax" aria-label="Largest size">${options(SIZES, crit.maxMarla, 'No max', sizeName)}</select></div></div>
      <div class="field"><div class="lab">Society’s legal status</div><select class="sort" id="f-legal" aria-label="Legal status"><option value="">Show everything</option><option value="clean"${crit.legal === 'clean' ? ' selected' : ''}>Hide illegal, cancelled and disputed</option><option value="noc"${crit.legal === 'noc' ? ' selected' : ''}>Only where the NOC is issued</option></select></div>
      <div class="field"><div class="lab">Close to</div><div class="picks" id="f-near">${Object.entries(NEAR).map(([k, n]) => `<button data-v="${k}" ${press(crit.near.includes(k))}>${n.label} <span class="small">${distance(n.m)}</span></button>`).join('')}</div></div>
      ${crit.deal === 'b' ? `<label class="check"><input type="checkbox" id="f-proj"${crit.projects ? ' checked' : ''}><span>Add new projects sold by developers. Most of their price lists are from 2023.</span></label>` : ''}
    </details>`;
  if (!phone) $('flt-body').innerHTML = ''; // one copy of the controls at a time
  $('pane-find').innerHTML = `
    <h1>Homes in Islamabad and Rawalpindi, with the society’s legal status</h1>
    <div class="fhead"><div class="find">${ICON.find}<input id="fq" type="search" placeholder="Area, society or sector" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="fdrop" aria-label="Go to an area, society or sector"><ul class="drop" id="fdrop" role="listbox" hidden></ul></div>
    ${phone ? `<button class="fbtn" id="f-open" aria-haspopup="dialog">${ICON.filter}<span class="sr">Filters</span></button>` : ''}
    <div class="field"><div class="seg" id="f-deal" role="group" aria-label="Buy or rent"><button data-v="b" ${press(crit.deal === 'b')}>Buy</button><button data-v="r" ${press(crit.deal === 'r')}>Rent</button></div></div>${phone ? '<div class="tokens" id="f-tokens"></div>' : ''}</div>
    ${phone ? '' : form}
    <div id="f-out" aria-live="polite"></div>`;
  if (phone) $('flt-body').innerHTML = form;
  const set = (patch, redraw = true) => { Object.assign(crit, patch); shown = 30; if (redraw) keepFocus(drawFind); refresh(); };
  const group = (id, fn) => document.querySelectorAll(`#${id} button`).forEach((b) => { b.onclick = () => fn(b.dataset.v); });
  const flip = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  group('f-deal', (v) => v !== crit.deal && set({ deal: v, min: null, max: null, types: crit.types.filter((t) => t !== (v === 'r' ? 'plot' : 'room')) }));
  group('f-city', (v) => set({ city: v }));
  group('f-beds', (v) => set({ beds: flip(crit.beds, +v) }));
  group('f-types', (v) => set({ types: flip(crit.types, v) }));
  group('f-near', (v) => set({ near: flip(crit.near, v) }));
  const pair = (lo, hi, kLo, kHi) => {
    const read = (el) => (el.value ? +el.value : null);
    $(lo).onchange = () => { const v = read($(lo)); set({ [kLo]: v, ...(v != null && crit[kHi] != null && crit[kHi] < v ? { [kHi]: null } : {}) }); };
    $(hi).onchange = () => { const v = read($(hi)); set({ [kHi]: v, ...(v != null && crit[kLo] != null && crit[kLo] > v ? { [kLo]: null } : {}) }); };
  };
  pair('f-min', 'f-max', 'min', 'max');
  pair('f-smin', 'f-smax', 'minMarla', 'maxMarla');
  $('f-legal').onchange = (e) => set({ legal: e.target.value }, false);
  if ($('f-proj')) $('f-proj').onchange = (e) => set({ projects: e.target.checked }, false);
  if (phone) { $('f-open').onclick = () => { $('filters').showModal(); $('flt-body').scrollTop = 0; }; $('fq').addEventListener('focus', () => list?.live && list.to(list.stops()[2])); }
  jumpBox();
}
// Redrawing replaces the button that was just pressed: put the keyboard back where it was.
function keepFocus(draw) {
  const el = document.activeElement, box = el?.closest?.('[id]'), id = el?.id, v = el?.dataset?.v, wrap = el?.parentElement?.id, opened = $('f-more')?.open;
  draw();
  if (opened) $('f-more').open = true;
  const next = id ? $(id) : box && wrap ? document.querySelector(`#${wrap} [data-v="${v}"]`) : null;
  next?.focus({ preventScroll: true });
}

function jumpBox() {
  const input = $('fq'), drop = $('fdrop');
  let at = -1, hits = [];
  const hide = () => { drop.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); at = -1; };
  const pick = (p) => { hide(); input.value = ''; input.blur(); open(p.id); };
  const mark = () => { drop.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', i === at)); if (at >= 0) input.setAttribute('aria-activedescendant', `fo${at}`); };
  input.oninput = () => {
    hits = findNames(app.places, input.value, 7);
    if (!input.value.trim()) return hide();
    const q = esc(input.value.trim());
    drop.innerHTML = hits.map((p, i) => `<li role="option" id="fo${i}" aria-selected="false"><button tabindex="-1" data-i="${i}"><span><b>${esc(p.name)}</b> <span class="small">${esc(p.city)}</span></span>${p.kind === 'project' ? '<span class="small">New project</span>' : chip(p.verdict)}</button></li>`).join('')
      + (hits.length ? '' : `<p>No area called “${q}” on the map. <button class="plain" id="tocheck">Look it up on the official lists</button></p>`);
    drop.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    at = -1;
    drop.querySelectorAll('[data-i]').forEach((b) => { b.onmousedown = (e) => e.preventDefault(); b.onclick = () => pick(hits[+b.dataset.i]); });
    if ($('tocheck')) { $('tocheck').onmousedown = (e) => e.preventDefault(); $('tocheck').onclick = () => { check = { ...check, q: input.value.trim(), by: '', verdict: '' }; drawCheck(); setTab('check'); }; }
  };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (hits.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; mark(); } }
    if (e.key === 'Enter' && hits.length && !drop.hidden) { e.preventDefault(); pick(hits[Math.max(at, 0)]); }
    if (e.key === 'Escape' && !drop.hidden) { e.preventDefault(); hide(); }
  };
  input.onblur = () => setTimeout(hide, 150);
}

function refresh() {
  results = search(app.places, homesBy, crit);
  drawResults();
  drawMap();
  writeHash();
  if (selected) drawDetail();
}

function drawResults() {
  const homes = results.reduce((n, r) => n + r.homes.length, 0), projects = results.filter((r) => r.place.kind === 'project').length, areas = results.length - projects;
  const changed = toQuery({ ...crit, sort: 'homes' }) !== '';
  const title = homes ? `${plural(homes, 'home')} in ${plural(areas, 'area')}` : projects ? plural(projects, 'new project') : 'Nothing fits yet';
  $('f-out').innerHTML = `
    <div class="count"><div><strong>${title}</strong>${small.matches && app.sources.graana?.at ? `<span class="small read">Homes last read ${day(app.sources.graana.at, { day: 'numeric', month: 'short' })}</span>` : ''}${homes && projects ? `<span class="small">and ${plural(projects, 'new project')}</span>` : ''}</div>
      ${results.length > 1 ? `<select class="sort" id="f-sort" aria-label="Sort by">${[['homes', 'Most homes'], ['cheap', 'Lowest price'], ['dear', 'Highest price'], ['new', 'Newest ads']].map(([v, t]) => `<option value="${v}"${v === crit.sort ? ' selected' : ''}>${t}</option>`).join('')}</select>` : ''}</div>
    <div class="links">${changed ? '<button id="f-clear">Clear filters</button>' : ''}${results.length ? '<button id="f-share">Copy link</button><button id="f-csv">Download CSV</button>' : ''}</div>
    ${results.length ? `<ul class="rows">${results.slice(0, shown).map(row).join('')}</ul>${results.length > shown ? `<button class="wide" id="f-all">Show more (${results.length - shown} left)</button>` : ''}`
      : `<div class="empty"><b>No home matches all of these filters.</b>${hint()}<br><button class="plain" id="f-clear2">Clear filters</button></div>`}`;
  if (small.matches) {
    $('flt-go').textContent = homes || projects ? `Show ${title}` : 'Nothing fits yet';
    drawTokens();
  }
  if ($('f-sort')) $('f-sort').onchange = (e) => { crit.sort = e.target.value; refresh(); };
  const clear = () => { crit = { ...structuredClone(DEFAULTS), deal: crit.deal }; drawFind(); refresh(); };
  if ($('f-clear')) $('f-clear').onclick = clear;
  if ($('f-clear2')) $('f-clear2').onclick = clear;
  if ($('f-share')) $('f-share').onclick = () => copy(location.href, 'Link copied');
  if ($('f-csv')) $('f-csv').onclick = exportCsv;
  if ($('f-all')) $('f-all').onclick = () => { shown += 60; drawResults(); };
  $('f-out').querySelectorAll('.row').forEach((b) => { b.onclick = () => open(b.dataset.id); });
}
// The filters in use, each one tap from gone.
function drawTokens() {
  const m = (v) => money(v), range = (a, b, f) => (a != null && b != null ? `${f(a)} to ${f(b)}` : a != null ? `Over ${f(a)}` : `Up to ${f(b)}`), t = [];
  if (crit.city) t.push([crit.city, { city: '' }]);
  if (crit.min != null || crit.max != null) t.push([`Rs ${range(crit.min, crit.max, m)}`.replace(/^Rs (Over|Up to)/, '$1 Rs'), { min: null, max: null }]);
  if (crit.beds.length) t.push([`${[...crit.beds].sort().map((b) => (b === 5 ? '5+' : b)).join(', ')} bed`, { beds: [] }]);
  for (const x of crit.types) t.push([TYPES[x], { types: crit.types.filter((y) => y !== x) }]);
  if (crit.minMarla != null || crit.maxMarla != null) t.push([range(crit.minMarla, crit.maxMarla, sizeName), { minMarla: null, maxMarla: null }]);
  if (crit.legal) t.push([crit.legal === 'noc' ? 'NOC issued' : 'No illegal or disputed', { legal: '' }]);
  for (const x of crit.near) t.push([`Near ${NEAR[x].label.toLowerCase()}`, { near: crit.near.filter((y) => y !== x) }]);
  if (crit.projects) t.push(['New projects', { projects: false }]);
  $('f-tokens').innerHTML = t.map(([text], i) => `<button data-i="${i}" aria-label="Remove filter: ${esc(text)}">${esc(text)}${ICON.close}</button>`).join('');
  $('f-tokens').querySelectorAll('button').forEach((b) => { b.onclick = () => { Object.assign(crit, t[+b.dataset.i][1]); shown = 30; tick(); drawFind(); refresh(); $('f-open').focus({ preventScroll: true }); }; });
  $('f-open').dataset.n = t.length || '';
  $('f-open').querySelector('.sr').textContent = t.length ? `Filters, ${t.length} in use` : 'Filters';
}
// When nothing fits, say which single filter is in the way.
function hint() {
  const tries = [['max', { max: null }, 'a higher price'], ['beds', { beds: [] }, 'any number of bedrooms'], ['types', { types: [] }, 'every type'], ['near', { near: [] }, 'no “close to” filter'],
    ['legal', { legal: '' }, 'every legal status'], ['size', { minMarla: null, maxMarla: null }, 'any size'], ['city', { city: '' }, 'both cities'], ['min', { min: null }, 'a lower minimum price']];
  for (const [, patch, text] of tries) {
    const n = search(app.places, homesBy, { ...crit, ...patch }).reduce((a, r) => a + (r.homes.length || 1), 0);
    if (n) return `With ${text}, ${plural(n, 'result')} would show.`;
  }
  return 'Try changing two or more of them.';
}
function row(r) {
  const p = r.place, project = p.kind === 'project';
  const price = r.from == null ? (project ? 'Price on request' : '') : project ? `from Rs ${money(r.from)}` : `Rs ${money(r.mid)}`;
  return `<li><button class="row" data-id="${p.id}"${p.id === selected ? ' aria-current="true"' : ''}><span class="nm">${esc(p.name)}</span><span class="pr">${price}</span>
    <span class="sub">${project ? `<span class="v v-project">New project</span>, ${esc(p.area || p.city)}` : chip(p.verdict)}</span><span class="sub end">${project ? p.updated ? `${p.updated.slice(0, 4)} prices` : 'Undated prices' : !r.homes.length ? 'No homes listed' : `${tab === 'saved' && r.homes[0][H.deal] === 'r' ? 'rent, ' : ''}${r.homes.length === 1 ? '1 home' : `middle of ${r.homes.length}`}`}</span></button></li>`;
}

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { prompt('Copy this link', text); }
}
function exportCsv() {
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) || /^[=+@-]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+@-])/, "'$1")}"` : s; };
  const rows = [['society', 'city', 'legal_status', 'type', 'bedrooms', 'bathrooms', 'price_rs', 'size', 'posted', 'link']];
  for (const r of results) {
    for (const h of r.homes) rows.push([r.place.name, r.place.city, VERDICTS[r.place.verdict].short, h[H.type], h[H.beds], h[H.baths], h[H.price], size(h[H.sqft], h[H.size], h[H.unit]), h[H.posted], homeUrl(h)]);
    for (const u of r.units) rows.push([r.place.name, r.place.city, 'New project', u[0], u[2], '', u[5], size(u[3]), r.place.updated, r.place.url]);
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((x) => x.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  a.download = 'pakkapata-search.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const homeUrl = (h) => `https://www.graana.com/property/${h[H.slug] || h[H.id]}/`;

// ---------- map ----------
function drawMap() {
  if (!map) return;
  if (tab === 'saved') map.show(saved.map((id) => asResult(placeById.get(id))), [], shapes, selected, placeById);
  else if (tab === 'check') map.show([], app.places.filter((p) => p.kind !== 'project' && !['none', 'sector'].includes(p.verdict) && (!check.verdict || p.verdict === check.verdict) && p.records.some((i) => inOffice(recById.get(i)))), shapes, selected, placeById);
  else map.show(results, crit.legal || crit.near.length ? [] : app.places.filter((p) => p.kind === 'scheme' && (!crit.city || p.city === crit.city)), shapes, selected, placeById);
}
const inDeal = (p, deal) => search([p], homesBy, { ...DEFAULTS, projects: true, deal })[0];
const asResult = (p) => (p.kind !== 'project' && inDeal(p, crit.deal)) || inDeal(p, 'b') || inDeal(p, 'r') || { place: p, homes: [], units: [], from: null, mid: null };
function legend() {
  $('legend').innerHTML = `${['noc', 'plan', 'revoked', 'illegal', 'none'].map((v) => chip(v)).join('')}<p>Number: homes that fit. Ring: no homes listed.</p>`;
}

// ---------- one place ----------
function open(id, { fly = true } = {}) {
  const p = placeById.get(id);
  if (!p) return;
  open.from = document.activeElement;
  selected = id;
  document.body.classList.add('open');
  $('detail').hidden = false;
  drawDetail(true);
  $('detail').scrollTop = 0;
  if (small.matches) {
    $('panel').inert = true;
    list.to(0);
    if (!card.live) card.start(0);
    $('detail').classList.remove('scrolled');
    card.to(card.stops()[1]);
  }
  document.querySelectorAll('.row').forEach((b) => (b.dataset.id === id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
  drawMap();
  writeHash();
  if (fly && map) map.go(p, clearSpot());
  $('d-close').focus({ preventScroll: true });
}
// How far to shift the map so the place lands in the part the details card leaves free.
function clearSpot() {
  const m = $('mapbox').getBoundingClientRect(), d = $('detail').getBoundingClientRect();
  if (small.matches) return [0, -(card.goal - 40) / 2]; // the middle of what the card leaves free, a little below the buttons
  const free = d.left - m.left;
  return free > 80 ? [(free - m.width) / 2, 0] : [0, 0];
}
function close(write = true) {
  if (!selected) return;
  selected = null;
  document.body.classList.remove('open');
  if (small.matches && card.live) {
    $('panel').inert = false;
    card.to(0);
    setTimeout(() => { if (!selected) { $('detail').hidden = true; card.stop(); } }, 420);
    settle(tab);
  } else $('detail').hidden = true;
  document.querySelectorAll('.row[aria-current]').forEach((b) => b.removeAttribute('aria-current'));
  drawMap();
  if (write) { writeHash(); if (open.from?.isConnected) open.from.focus({ preventScroll: true }); }
}

const cap = (t) => t && t[0].toUpperCase() + t.slice(1);
const recordHtml = (r) => `<div class="rec"><b>${esc(r.by)}: ${esc(r.name)}</b><p class="w">${esc(r.words)}</p><p class="small">${[cap(r.where), r.kanal && `${r.kanal.toLocaleString('en')} kanal`, r.updated && `Updated by ${r.by} on ${day(r.updated)}`].filter(Boolean).map(esc).join('. ')}${r.where || r.kanal ? '. ' : ''}${out(r.url, `See it on ${r.by}’s site`)}${r.map ? `, ${out(r.map, 'approved plan')}` : ''}</p></div>`;
const noticeHtml = (n) => `<p class="note"><b>${esc(n.by)} notice, ${esc(n.date)}:</b> ${esc(n.text)} ${out(n.url, 'Source')}</p>`;

function drawDetail(press = false) {
  const p = placeById.get(selected), on = saved.includes(p.id), project = p.kind === 'project';
  const where = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
  const near = Object.entries(p.near).map(([k, [m, n]]) => `<dt>${NEAR[k].label}</dt><dd>${esc(n || '')}</dd><dd>${distance(m)}</dd>`).join('');
  if (small.matches) { drawCard(p, { on, project, where, near, press }); return; }
  $('detail').innerHTML = `
    <div class="dhead"><div style="flex:1"><h2>${esc(p.name)}</h2><p>${esc(project && p.area ? `${p.area}, ${p.city}` : p.city)}</p></div>
      <button class="round" id="d-save" aria-pressed="${on}" aria-label="${on ? 'Remove from saved' : 'Save'}" title="${on ? 'Remove from saved' : 'Save'}">${ICON.save}</button><button class="round" id="d-close" aria-label="Close">${ICON.close}</button></div>
    ${project ? projectHtml(p) : legalHtml(p) + pricesHtml(p) + homesHtml(p)}
    ${near ? `<div class="sec"><h3>Nearest</h3><dl class="near">${near}</dl><p class="small" style="margin-top:8px">Straight-line distance from the middle of the ${project ? 'project' : 'area'}, from OpenStreetMap${app.sources.overture ? ' and Overture Maps' : ''}.</p></div>` : ''}
    <div class="sec"><div class="go">${out(where, 'Open in Google Maps')}${p.kind === 'area' ? out(`https://www.graana.com/area/${p.id.slice(1)}/x/`, 'Area on Graana') : ''}<button class="plain" id="d-link">Copy link</button></div>
      <p class="small" style="margin-top:9px">${p.approx ? 'Its own position is not published, so it is shown at the area it belongs to.' : `Position from ${esc(p.by)}.`}</p></div>`;
  if (press) $('detail').querySelector('.stamp')?.classList.add('press');
  bindDetail(p);
}
function bindDetail(p) {
  $('d-close').onclick = () => close();
  $('d-save').onclick = () => { toggleSave(p.id); drawDetail(); $('d-save').focus(); };
  $('d-link').onclick = () => copy(`${location.origin}${location.pathname}#/find?open=${p.id}`, 'Link copied');
  if ($('d-all')) $('d-all').onclick = () => { drawDetail.all = p.id; drawDetail(); };
  if ($('d-check')) $('d-check').onclick = () => { check = { ...check, q: p.area || p.name, by: '', verdict: '' }; close(false); drawCheck(); setTab('check'); };
  if ($('d-every')) $('d-every').onclick = () => { crit = { ...structuredClone(DEFAULTS), deal: p.sale && crit.deal === 'b' ? 'b' : p.rent ? 'r' : 'b' }; drawFind(); refresh(); };
  $('detail').querySelectorAll('[data-rec]').forEach((b) => { b.onclick = () => showRecord(recById.get(b.dataset.rec)); });
}

// The same place on a phone: name, three actions, the verdict, then the numbers.
function drawCard(p, { on, project, where, near, press }) {
  const r = asResult(p), rent = r.homes[0]?.[H.deal] === 'r', pr = p.prices;
  const facts = [!project && r.mid && [rent ? 'Typical rent' : 'Typical price', `Rs ${money(r.mid)}`], pr?.marla && ['Per marla', `Rs ${money(pr.marla.mid)}`], p.sale && ['For sale', p.sale], p.rent && ['To rent', p.rent]].filter(Boolean);
  $('detail').innerHTML = `
    <div class="chead"><div class="grab"><button id="d-grab" aria-label="Resize this card. Use the up and down arrow keys."></button></div>
      <div class="ct"><div><h2>${esc(p.name)}</h2><p>${esc(project && p.area ? `${p.area}, ${p.city}` : p.city)}</p></div><button class="x" id="d-close" aria-label="Close">${ICON.close}</button></div></div>
    <div class="acts"><button id="d-save" aria-pressed="${on}">${ICON.save}<span>${on ? 'Saved' : 'Save'}</span></button><a href="${where}" target="_blank" rel="noopener">${ICON.go}<span>Directions</span></a><button id="d-link">${ICON.share}<span>Copy link</span></button></div>
    ${project ? projectHtml(p) : `<div class="sec">${seal(p.verdict)}</div>`}
    ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${typeof v === 'number' ? v.toLocaleString('en') : v}</dd></div>`).join('')}</dl>` : ''}
    ${project ? '' : legalHtml(p) + pricesHtml(p) + homesHtml(p)}
    ${near ? `<div class="sec"><h3>Nearest</h3><dl class="near">${near}</dl><p class="small" style="margin-top:8px">Straight-line distance, from OpenStreetMap${app.sources.overture ? ' and Overture Maps' : ''}.</p></div>` : ''}
    <div class="sec last"><p class="small">${p.approx ? 'Its own position is not published, so it is shown at the area it belongs to.' : `Position from ${esc(p.by)}.`}${p.kind === 'area' ? ` ${out(`https://www.graana.com/area/${p.id.slice(1)}/x/`, 'See the area on Graana')}` : ''}</p></div>`;
  if (press) $('detail').querySelector('.seal')?.classList.add('press');
  card.wire($('d-grab'));
  bindDetail(p);
}

function legalHtml(p) {
  const recs = p.records.map((i) => recById.get(i)), sim = p.similar.map((i) => recById.get(i));
  if (small.matches && !recs.length && !sim.length && !p.notices.length) return '';
  return `<div class="sec">${small.matches ? (recs.length || p.notices.length ? '<h3>On the official lists</h3>' : '') : `${stamp(p.verdict)}<p style="margin-top:10px">${VERDICTS[p.verdict].means}</p>`}${recs.map(recordHtml).join('')}${p.notices.map(noticeHtml).join('')}
    ${sim.length ? `<h3 style="margin-top:16px">Similar names on the official lists</h3><p class="small">These may be a different place or only one part of it. Compare the exact name on your papers.</p><ul class="rows">${sim.map((r) => `<li><button class="row" data-rec="${r.id}"><span class="nm">${esc(r.name)}</span>${chip(r.verdict)}</button></li>`).join('')}</ul>` : ''}</div>`;
}
function pricesHtml(p) {
  const pr = p.prices;
  if (!pr) return '<div class="sec"><p class="small">No homes are listed here right now.</p></div>';
  const est = pr.est || {}, beds = [...new Set([...Object.keys(pr.buy), ...Object.keys(pr.rent)])].sort((a, b) => a - b);
  const cell = (s, e) => (s ? `<b>Rs ${money(s.mid)}</b><span class="small">${s.n === 1 ? '1 home' : `${s.n} homes, ${money(s.low)} to ${money(s.high)}`}</span>` : e ? `<b style="font-weight:500">about ${money(e)}</b><span class="small">our estimate</span>` : '<span class="small">None listed</span>');
  return `<div class="sec"><h3>Typical prices</h3>${pr.marla ? `<p class="big">Rs ${money(pr.marla.mid)} per marla</p><p class="small">Middle of ${pr.marla.n} houses for sale. Range ${money(pr.marla.low)} to ${money(pr.marla.high)}.</p>${trend(p)}` : ''}
    ${beds.length ? `<table style="margin-top:12px"><thead><tr><th>Bedrooms</th><th>To buy</th><th>Rent a month</th></tr></thead><tbody>${beds.map((b) => `<tr><td><b>${b}${b === '6' ? '+' : ''}</b></td><td>${cell(pr.buy[b], est.buy?.[b])}</td><td>${cell(pr.rent[b], est.rent?.[b])}</td></tr>`).join('')}</tbody></table>${Object.keys(pr.rent).length ? rentNote() : ''}` : ''}</div>`;
}
function rentNote() {
  const r = app.rent;
  if (!r) return '';
  return `<p class="small" style="margin-top:9px">Across urban Pakistan, house rent ${r.change < 0 ? 'fell' : 'rose'} ${Math.abs(r.change).toFixed(1)}% in the year to ${day(`${r.month}-01`, { month: 'long', year: 'numeric' })}. ${out(r.url, 'Pakistan Bureau of Statistics')}. There is no official figure for this area.</p>`;
}
function trend(p) {
  if (!p.trend) return '';
  const v = p.trend.map((x) => x[1]), lo = Math.min(...v), hi = Math.max(...v), w = 360, h = 46;
  const pts = v.map((y, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 4 - ((y - lo) / (hi - lo || 1)) * (h - 8)).toFixed(1)}`).join(' ');
  const change = Math.round((v.at(-1) / v[0] - 1) * 100);
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:46px;margin-top:8px;color:var(--brand)" role="img" aria-label="Price per marla over time"><polyline points="${pts}"/></svg><p class="small">${change ? `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)}%` : 'No change'} since ${day(p.trend[0][0])}, on asking prices.</p>`;
}
function homesHtml(p) {
  const all = homesBy.get(p.id) || [];
  if (!all.length) return '';
  const fit = all.filter((h) => homeFits(h, crit)).sort((a, b) => a[H.price] - b[H.price]);
  const full = drawDetail.all === p.id, list = full ? fit : fit.slice(0, 6), deal = crit.deal === 'r' ? 'to rent' : 'for sale';
  return `<div class="sec"><h3>${fit.length ? `${plural(fit.length, 'home')} ${deal}` : `No home here fits your filters`}</h3>
    ${list.map((h) => `<a class="home" href="${homeUrl(h)}" target="_blank" rel="noopener"><b>Rs ${money(h[H.price])}</b><b>${size(h[H.sqft], h[H.size], h[H.unit])}</b><span>${[TYPES[h[H.type]] || 'Home', h[H.beds] && plural(h[H.beds], 'bed'), h[H.baths] && plural(h[H.baths], 'bath')].filter(Boolean).join(', ')}</span><span>${h[H.posted] ? day(h[H.posted], { day: 'numeric', month: 'short' }) : ''}</span></a>`).join('')}
    ${fit.length > list.length ? `<button class="wide" id="d-all">Show all ${fit.length}</button>` : ''}
    ${fit.length ? '<p class="small" style="margin-top:9px">Each one opens on Graana, where the dealer’s contact is.</p>' : `<p class="small">${[p.sale && `${p.sale} for sale`, p.rent && `${p.rent} to rent`].filter(Boolean).join(' and ')} in all. <button class="plain" id="d-every">Clear filters and show them</button></p>`}</div>`;
}
function projectHtml(p) {
  const old = p.updated && (new Date(app.built) - new Date(p.updated)) / 864e5 > 365;
  const units = [...p.units].sort((a, b) => (a[5] || 9e15) - (b[5] || 9e15));
  return `${p.image ? `<img class="shot" src="${link(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    <div class="sec"><p class="big">${p.from ? `From Rs ${money(p.from)}` : 'Price on request'}</p><p>New project. These are the developer’s own prices on Zameen, often paid in instalments.</p>
      ${old ? `<p class="note"><b>Old price list.</b> Zameen last updated this page on ${day(p.updated)}. Ask for today’s prices.</p>` : p.updated ? `<p class="small">Updated on Zameen ${day(p.updated)}.</p>` : ''}
      ${p.approval || p.possession ? `<p class="small">${[p.approval && `Zameen lists approval by ${esc(p.approval)}`, p.possession && `possession: ${esc(p.possession)}`].filter(Boolean).join('. ')}. We have not confirmed this.</p>` : ''}
      <p class="small">We do not match single buildings to the CDA or RDA lists. <button class="plain" id="d-check">Check the society it stands in</button></p>${p.similar.length ? `<h3 style="margin-top:14px">The same name is on an official list</h3><p class="small">It may be a different place. Compare the location before you decide anything.</p><ul class="rows">${p.similar.map((i) => recRow(recById.get(i))).join('')}</ul>` : ''}</div>
    <div class="sec"><h3>Units</h3><table><thead><tr><th>Unit</th><th>Size</th><th>Price</th></tr></thead><tbody>${units.map((u) => `<tr${unitFits(u, crit) ? '' : ' style="opacity:.62"'}><td>${esc(u[1] || TYPES[u[0]])}</td><td>${size(u[3])}${u[4] > u[3] ? `<span class="small"> to ${size(u[4])}</span>` : ''}</td><td>${u[5] ? `Rs ${money(u[5])}` : '<span class="small">On request</span>'}${u[6] > u[5] ? `<br><span class="small">to ${money(u[6])}</span>` : ''}</td></tr>`).join('')}</tbody></table>
      <p style="margin-top:10px">${out(p.url, 'See the project on Zameen')}</p></div>`;
}

// ---------- check a society ----------
// PHATA covers Punjab, so its entries belong with Rawalpindi.
const inOffice = (r, by = check.by) => !by || r.by === by || (by === 'RDA' && r.by === 'PHATA');
const OTHERS = [['PHATA', 'https://phata.punjab.gov.pk/', 'its own schemes, and private ones it approves in Punjab'], ['ICT Cooperative Societies Department', 'https://ictadministration.gov.pk/cooperative-societies-department/', 'cooperative societies in Islamabad'],
  ['Punjab Cooperatives Department', 'https://cooperatives.punjab.gov.pk/housing_societies', 'cooperative societies in Rawalpindi']];
function drawCheck() {
  const n = (v, by) => records.filter((r) => r.verdict === v && inOffice(r, by)).length;
  $('pane-check').innerHTML = `
    <h1>Is this society legal?</h1><p class="lead">Type the name on your file or booking form. We look through ${records.length.toLocaleString('en')} entries that CDA, RDA and PHATA publish.</p>
    <div class="find">${ICON.find}<input id="cq" type="search" placeholder="Name of the society" value="${esc(check.q)}" autocomplete="off" aria-label="Society name"></div>
    <div id="c-out"></div>
    <div class="pane-title"><h2>Browse the lists</h2></div>
    <div class="seg" id="c-by" role="group" aria-label="Authority">${[['', 'Both'], ['CDA', 'Islamabad'], ['RDA', 'Rawalpindi']].map(([v, t]) => `<button data-v="${v}" ${press(check.by === v)}>${t}</button>`).join('')}</div>
    <div class="tally" id="c-verdict">${['noc', 'plan', 'revoked', 'illegal', 'gov'].filter((v) => n(v)).map((v) => `<button data-v="${v}" ${press(check.verdict === v)}>${chip(v)}<b>${n(v, check.by)}</b></button>`).join('')}</div>
    <div id="c-list"></div>
    <p class="small" style="margin-top:20px">This is not legal advice. A list can be out of date or miss a scheme. Before you pay, ask CDA or RDA about your exact plot, block and phase.</p>
    <h3 style="margin-top:18px">Not on these lists?</h3><p class="small">Other offices keep their own records. Ask the one that fits:</p><ul class="others">${OTHERS.map(([who, url, what]) => `<li>${out(url, who)}<span class="small">${what}</span></li>`).join('')}</ul>`;
  $('cq').oninput = (e) => { check.q = e.target.value; drawCheckHits(); writeHash(); };
  const group = (id, k) => document.querySelectorAll(`#${id} button`).forEach((b) => { b.onclick = () => { check[k] = k === 'verdict' && check[k] === b.dataset.v ? '' : b.dataset.v; check.shown = 40; drawCheck(); document.querySelector(`#${id} [data-v="${b.dataset.v}"]`).focus({ preventScroll: true }); drawMap(); }; });
  group('c-by', 'by');
  group('c-verdict', 'verdict');
  drawCheckHits();
  drawCheckList();
}
const recRow = (r) => `<li><button class="row stack" data-rec="${r.id}"><span class="nm">${esc(r.name)}</span><span class="sub">${esc([r.by, cap(r.where)].filter(Boolean).join(', '))}</span>${chip(r.verdict)}</button></li>`;
const bindRecs = (el) => el.querySelectorAll('[data-rec]').forEach((b) => { b.onclick = () => showRecord(recById.get(b.dataset.rec)); });

function drawCheckHits() {
  const box = $('c-out');
  if (check.q.trim().length < 2) { box.innerHTML = ''; return; }
  const hits = findNames(records, check.q, 12);
  const area = findNames(app.places.filter((p) => p.kind === 'area' && !p.records.length), check.q, 3);
  box.innerHTML = (hits.length ? `<p class="small" style="margin-top:14px" role="status">${hits.length === 12 ? 'Closest matches' : plural(hits.length, 'match', 'matches')}. Look for the one with your exact block and phase.</p><ul class="rows">${hits.map(recRow).join('')}</ul>`
    : `<div class="empty" role="status"><b>Not on these lists</b>No entry has this name. That does not make it legal or illegal. Try a shorter spelling, and ask CDA or RDA before you pay.</div>`)
    + (area.length ? `<p class="small" style="margin-top:14px">On our map, without an official entry under exactly this name:</p><ul class="rows">${area.map((p) => `<li><button class="row" data-place="${p.id}"><span class="nm">${esc(p.name)}</span>${chip(p.verdict)}</button></li>`).join('')}</ul>` : '');
  bindRecs(box);
  box.querySelectorAll('[data-place]').forEach((b) => { b.onclick = () => open(b.dataset.place); });
}
function drawCheckList() {
  const list = records.filter((r) => inOffice(r) && r.verdict === check.verdict).sort((a, b) => a.name.localeCompare(b.name));
  $('c-list').innerHTML = check.verdict ? `<ul class="rows">${list.slice(0, check.shown).map(recRow).join('')}</ul>${list.length > check.shown ? `<button class="wide" id="c-more">Show more (${list.length - check.shown} left)</button>` : ''}` : '';
  bindRecs($('c-list'));
  if ($('c-more')) $('c-more').onclick = () => { check.shown += 100; drawCheckList(); };
}
function showRecord(r) {
  const p = placeById.get(r.place);
  const same = records.filter((x) => x.id !== r.id && x.name.toLowerCase() === r.name.toLowerCase());
  dialog(r.name, `${small.matches ? seal(r.verdict) : `${stamp(r.verdict)}<p style="margin-top:12px">${VERDICTS[r.verdict].means}</p>`}${recordHtml(r)}
    ${r.part ? '<p class="note"><b>One part is illegal.</b> RDA approves the scheme but says an extension or sector of it is illegal. Make sure your plot is inside the approved part.</p>' : ''}${(r.notices || []).map(noticeHtml).join('')}
    ${same.length ? `<h3>Another entry has the same name</h3>${same.map(recordHtml).join('')}` : ''}
    ${p ? `<button class="wide main" id="r-map">${p.sale + p.rent ? `See it on the map, with ${plural(p.sale + p.rent, 'home')}` : 'See it on the map'}</button>` : '<p class="small" style="margin-top:14px">Not on the map: we could not confirm its exact position, and a wrong pin could blame the wrong place.</p>'}`);
  if (p) $('r-map').onclick = () => { $('dialog').close(); setTab('find'); open(p.id); };
}

// ---------- saved and compare ----------
function toggleSave(id) {
  saved = saved.includes(id) ? saved.filter((x) => x !== id) : [...saved, id];
  store.set('saved', saved);
  toast(saved.includes(id) ? 'Saved' : 'Removed from saved');
  drawSaved();
  if (tab === 'saved') drawMap();
}
function drawSaved() {
  $('saved-n').textContent = saved.length || '';
  const list = saved.map((id) => placeById.get(id));
  $('pane-saved').innerHTML = list.length ? `<h1>Saved places</h1><p class="lead">Kept in this browser only.</p>
    <div class="links" style="margin-top:12px"><button id="s-share">Copy link to this list</button><button id="s-clear">Remove all</button></div>
    <ul class="rows">${list.map((p) => row(asResult(p))).join('')}</ul>${list.length > 1 ? `<button class="wide main" id="s-cmp">Compare ${list.length > 4 ? 'the first 4' : `these ${list.length}`}</button>` : '<p class="small" style="margin-top:14px">Save one more to compare them side by side.</p>'}`
    : '<h1>Nothing saved yet</h1><p class="lead">Open a place and press the bookmark. Save two or more to compare their legal status and prices side by side.</p>';
  $('pane-saved').querySelectorAll('.row').forEach((b) => { b.onclick = () => open(b.dataset.id); });
  if ($('s-share')) $('s-share').onclick = () => copy(`${location.origin}${location.pathname}#/saved?list=${saved.join(',')}`, 'Link copied');
  if ($('s-clear')) $('s-clear').onclick = () => { const old = saved; saved = []; store.set('saved', saved); drawSaved(); drawMap(); toast(`Removed ${plural(old.length, 'place')}`); };
  if ($('s-cmp')) $('s-cmp').onclick = () => compare(list.slice(0, 4));
}
function compare(list) {
  const beds = [2, 3, 4, 5], v = (s) => (s ? `<b>Rs ${money(s.mid)}</b><span class="small">${plural(s.n, 'home')}</span>` : '<span class="small">None listed</span>');
  const line = (label, f) => `<tr><td>${label}</td>${list.map((p) => `<td>${f(p)}</td>`).join('')}</tr>`;
  const projects = list.some((p) => p.kind === 'project');
  dialog('Compare', `<div class="scroll"><table class="cmp"><thead><tr><th></th>${list.map((p) => `<th>${esc(p.name)}</th>`).join('')}</tr></thead><tbody>
    ${line('Legal status', (p) => (p.kind === 'project' ? '<span class="small">New project, not matched</span>' : chip(p.verdict).replace('class="v ', 'style="white-space:normal" class="v ')))}
    ${line('Per marla', (p) => (p.prices?.marla ? v(p.prices.marla) : '<span class="small">Not enough houses</span>'))}
    ${projects ? line('Developer price', (p) => (p.from ? `<b>from Rs ${money(p.from)}</b>` : '')) : ''}
    ${beds.map((b) => line(`Buy, ${b} bed`, (p) => v(p.prices?.buy[b]))).join('')}${beds.map((b) => line(`Rent, ${b} bed`, (p) => v(p.prices?.rent[b]))).join('')}
    ${Object.keys(NEAR).map((k) => line(NEAR[k].label, (p) => (p.near[k] ? distance(p.near[k][0]) : '<span class="small">over 3 km</span>'))).join('')}</tbody></table></div>`);
}

// ---------- about ----------
const SOURCES = { graana: ['Homes for sale and rent', 'Graana.com', 'https://www.graana.com'], cda: ['Islamabad schemes, approved and illegal', 'CDA', 'https://cda.gov.pk/housing-schemes'],
  rda: ['Rawalpindi schemes, approved and illegal', 'RDA', 'https://rda.gop.pk/ahs'], zameen: ['New projects', 'Zameen.com', 'https://www.zameen.com/new-projects/'], osm: ['Boundaries and nearby places', 'OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'],
  overture: ['More hospitals, schools and malls', 'Overture Maps Foundation', 'https://overturemaps.org'], phata: ['Punjab government schemes', 'PHATA', 'https://phata.punjab.gov.pk/rawalpindi-region-schemes'], pbs: ['Rent across urban Pakistan', 'Pakistan Bureau of Statistics', 'https://www.pbs.gov.pk/price-statistics/'] };
const oldest = () => ['graana', 'cda', 'rda'].map((k) => app.sources[k]?.at).filter(Boolean).sort()[0] || app.built;
function fresh() {
  const late = (Date.now() - new Date(oldest())) / 864e5 > 3;
  $('fresh').textContent = `${late ? 'Last updated' : 'Updated'} ${day(oldest(), { day: 'numeric', month: 'short' }).replace(' ', '\u00a0')}`;
  $('fresh').style.color = late ? 'var(--warn)' : '';
  $('fresh').setAttribute('aria-label', `${$('fresh').textContent}. Map key and where the data comes from`);
}
function about() {
  const c = app.counts, y = app.yield;
  dialog('Where this comes from', `${small.matches ? `<h3>On the map</h3><div class="key">${['noc', 'plan', 'revoked', 'illegal', 'none'].map((v) => chip(v)).join('')}</div><p class="small">A filled mark has homes that fit your filters, and grows with their number. A ring is an official scheme with none listed.</p><h3>The data</h3>` : ''}<p>We try the property sites, CDA and RDA again every day, and the other sources every week or month. If a source is down or refuses, its last good copy stays and keeps its own date, shown below.</p>
    <table style="margin-top:12px"><thead><tr><th>What</th><th>Source</th><th>Last read</th></tr></thead><tbody>${Object.entries(SOURCES).map(([k, [what, who, url]]) => { const s = app.sources[k]; return `<tr><td>${what}</td><td>${out(url, who)}</td><td>${s?.at ? day(s.at) : 'Not yet'}${s?.failed ? '<br><span class="small">Last try failed</span>' : ''}</td></tr>`; }).join('')}</tbody></table>
    <h3>How homes are counted</h3><p>Graana showed ${c.listed.toLocaleString('en')} ads. We merged ${c.repeats.toLocaleString('en')} that repeat the same area, type, size, bedrooms and price, and left out ${plural(c.suspect, 'ad')} whose price is far from similar homes, usually a typing mistake, and ${plural(c.old, 'ad')} older than a year. That leaves ${c.homes.toLocaleString('en')} homes.</p>
    <h3>Prices</h3><p>“Typical” is the middle asking price, not the price a home finally sells for. A few homes make a weak average, so the number of homes is always shown.${y ? ` Where an area has only rents or only sale prices, “about” marks our estimate: homes here rent for about ${(y.rate * 100).toFixed(1)}% of their price a year, measured on ${y.pairs} area and bedroom pairs.` : ''} Sizes use 1 marla = ${MARLA} sq ft, as the property sites do. CDA and some societies use a larger marla.</p>
    <h3>Legal status</h3><p>A society gets a stamp only when its name is the same as an entry on the official list. Close names are shown as “similar”, never as a verdict. ${c.private ? `RDA’s list also names ${c.private} private people who divided their own land. We leave their names out.` : ''}</p>
    <h3>Download</h3><p>${`<a href="./data/societies.csv" download>All areas and prices (CSV)</a>, <a href="./data/official-list.csv" download>CDA, RDA and PHATA lists together (CSV)</a>`}</p>
    <h3>Please note</h3><p>PakkaPata is an independent student project. It is not run by CDA, RDA, PHATA, PBS, Graana or Zameen, and it is not legal or financial advice.</p>`);
}
function licence() {
  dialog('Copyright and licence', `<p><b>© 2026 Mustafa Waheed.</b> PakkaPata is a project by Mustafa Waheed.</p>
    <h3>The code</h3><p>MIT licence. Anyone may use, change and share the code, as long as they keep this copyright notice and the licence text with it. It comes with no warranty.</p>
    <h3>The data</h3><p>Not covered by that licence. Listings belong to Graana.com and the people who posted them, project details to Zameen.com, scheme records to CDA, RDA and PHATA, and the rent figure to the Pakistan Bureau of Statistics. Map data is © OpenStreetMap contributors, under the ODbL. Some hospitals, schools and malls come from <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps Foundation</a>, under the <a href="https://cdla.dev/permissive-2-0/" target="_blank" rel="noopener">CDLA Permissive 2.0</a> licence.</p>`);
}
function dialog(title, html) {
  const d = $('dialog');
  d.innerHTML = `<div class="dlg"><div class="dt"><h2>${esc(title)}</h2><button class="round" id="x" aria-label="Close">${ICON.close}</button></div>${html}</div>`;
  d.setAttribute('aria-label', title);
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  $('x').onclick = () => d.close();
}

boot();
