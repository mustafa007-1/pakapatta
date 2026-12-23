// Pure search logic: no page, no map. Every count on the site comes from here.
// A home is an array so the file stays small. These are its columns:
export const H = { place: 0, id: 1, deal: 2, type: 3, beds: 4, baths: 5, price: 6, sqft: 7, size: 8, unit: 9, posted: 10, slug: 11 };
export const MARLA = 225;

export const NEAR = {
  park: { label: 'Park', m: 700 },
  transit: { label: 'Metro or station', m: 1500 },
  school: { label: 'School', m: 1000 },
  hospital: { label: 'Hospital', m: 2000 },
  shopping: { label: 'Mall or supermarket', m: 1500 },
};

export const DEFAULTS = { deal: 'b', city: '', types: [], beds: [], min: null, max: null, minMarla: null, maxMarla: null, near: [], legal: '', projects: false, sort: 'homes' };

export function homeFits(h, c) {
  if (h[H.deal] !== c.deal) return false;
  if (c.types.length && !c.types.includes(h[H.type])) return false;
  if (c.beds.length && !c.beds.some((b) => (b >= 5 ? h[H.beds] >= 5 : h[H.beds] === b))) return false;
  if (c.min != null && h[H.price] < c.min) return false;
  if (c.max != null && h[H.price] > c.max) return false;
  if (c.minMarla != null || c.maxMarla != null) {
    if (!h[H.sqft]) return false; // size not given: we cannot say it fits
    const m = h[H.sqft] / MARLA;
    if (c.minMarla != null && m < c.minMarla - 0.05) return false;
    if (c.maxMarla != null && m > c.maxMarla + 0.05) return false;
  }
  return true;
}

// Units of a new project: [type, title, beds, sqft, sqftMax, priceMin, priceMax]
export function unitFits([type, , beds, sqft, sqftMax, lo, hi], c) {
  if (c.types.length && !c.types.includes(type)) return false;
  if (c.beds.length && !c.beds.some((b) => (b >= 5 ? beds >= 5 : beds === b))) return false;
  if ((c.min != null || c.max != null) && !lo) return false;
  if (c.max != null && lo > c.max) return false;
  if (c.min != null && (hi || lo) < c.min) return false;
  if (c.minMarla != null && !((sqftMax || sqft) / MARLA >= c.minMarla - 0.05)) return false;
  if (c.maxMarla != null && !(sqft && sqft / MARLA <= c.maxMarla + 0.05)) return false;
  return true;
}

export const isNear = (p, key) => (p.near?.[key]?.[0] ?? Infinity) <= NEAR[key].m;

export function placeFits(p, c) {
  if (c.city && p.city !== c.city) return false;
  if (c.legal === 'clean' && ['illegal', 'revoked', 'mixed'].includes(p.verdict)) return false;
  if (c.legal === 'noc' && p.verdict !== 'noc') return false;
  return c.near.every((k) => isNear(p, k));
}

export const median = (v) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b), i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
};

// -> [{ place, homes, units, from, mid }], one entry per place with something that fits
export function search(places, homesByPlace, c) {
  const out = [];
  for (const p of places) {
    if (!placeFits(p, c)) continue;
    if (p.kind === 'project') {
      if (!c.projects || c.deal !== 'b' || c.legal) continue; // no official record is matched to a single building
      const units = p.units.filter((u) => unitFits(u, c));
      if (!units.length) continue;
      const lows = units.map((u) => u[5]).filter(Boolean);
      out.push({ place: p, homes: [], units, from: lows.length ? Math.min(...lows) : null, mid: median(lows) });
    } else {
      const homes = (homesByPlace.get(p.id) || []).filter((h) => homeFits(h, c));
      if (!homes.length) continue;
      const prices = homes.map((h) => h[H.price]);
      out.push({ place: p, homes, units: [], from: Math.min(...prices), mid: median(prices) });
    }
  }
  return sortResults(out, c.sort);
}

const newest = (r) => r.homes.reduce((a, h) => (h[H.posted] > a ? h[H.posted] : a), '');
export function sortResults(list, sort) {
  const big = Infinity;
  const by = {
    homes: (a, b) => b.homes.length - a.homes.length || (a.from ?? big) - (b.from ?? big),
    cheap: (a, b) => (a.mid ?? big) - (b.mid ?? big),
    dear: (a, b) => (b.mid ?? -1) - (a.mid ?? -1),
    new: (a, b) => newest(b).localeCompare(newest(a)),
  }[sort] || (() => 0);
  return list.sort((a, b) => by(a, b) || a.place.name.localeCompare(b.place.name));
}

// ---------- names ----------
export const norm = (t) => (t || '').toLowerCase().normalize('NFKD').replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };
const words = (t) => norm(t).split(' ').filter(Boolean).map((w) => ROMAN[w] || w);
const squash = (t) => words(t).join('');

// Every typed word must start some word of the name, or the name with spaces removed must hold the query ("topcity").
export function findNames(items, query, limit = 8) {
  const q = words(query), flat = q.join('');
  if (!flat) return [];
  const out = [];
  for (const it of items) {
    const w = words(it.name), f = squash(it.name), extra = words(it.where || it.area || '');
    const inName = q.every((x) => w.some((y) => y.startsWith(x)));
    if (!inName && !(flat.length > 2 && f.includes(flat)) && !q.every((x) => w.concat(extra).some((y) => y.startsWith(x)))) continue;
    const score = (f === flat ? 8 : 0) + (f.startsWith(flat) ? 4 : 0) + (inName ? 2 : 0) + (it.sale || it.rent ? 1 : 0);
    out.push({ it, score });
  }
  return out.sort((a, b) => b.score - a.score || a.it.name.length - b.it.name.length || a.it.name.localeCompare(b.it.name)).slice(0, limit).map((x) => x.it);
}

// ---------- money and sizes, the way people here say them ----------
const trim = (n, d) => String(+n.toFixed(d)); // 1.50 -> 1.5, and 90 stays 90
export function money(v) {
  if (v == null) return '';
  if (v >= 9.9995e6) return `${trim(v / 1e7, 2)} crore`;
  if (v >= 99950) return `${trim(v / 1e5, v < 1e6 ? 2 : 1)} lakh`;
  if (v >= 1000) return `${trim(v / 1e3, 1)}k`;
  return String(Math.round(v));
}
export function size(sqft, printed, unit) {
  if (printed && (unit === 'marla' || unit === 'kanal')) return `${trim(printed, 1)} ${unit}`;
  if (!sqft) return '';
  if (unit && /sq|yd/.test(unit) && sqft < 1.5 * MARLA * 20) return `${Math.round(sqft).toLocaleString('en')} sq ft`;
  return sqft >= 20 * MARLA ? `${trim(sqft / (20 * MARLA), 1)} kanal` : `${trim(sqft / MARLA, 1)} marla`;
}
export const distance = (m) => (m >= 1000 ? `${trim(m / 1000, 1)} km` : `${m} m`);

// ---------- the address bar holds the search, so a link reopens exactly what you see ----------
const LISTS = ['types', 'beds', 'near'], NUMS = ['min', 'max', 'minMarla', 'maxMarla'];
export function toQuery(c) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(c)) {
    const d = DEFAULTS[k];
    if (LISTS.includes(k)) { if (v.length) q.set(k, v.join(',')); } else if (v !== d && v != null) q.set(k, k === 'projects' ? (v ? '1' : '0') : v);
  }
  return q.toString();
}
export function fromQuery(text) {
  const q = new URLSearchParams(text), c = structuredClone(DEFAULTS);
  const num = (v) => (v !== null && v !== '' && Number.isFinite(+v) && +v >= 0 ? +v : null);
  for (const k of NUMS) c[k] = num(q.get(k));
  c.types = (q.get('types') || '').split(',').filter((t) => ['house', 'flat', 'portion', 'room', 'plot'].includes(t));
  c.beds = (q.get('beds') || '').split(',').map(Number).filter((b) => b >= 1 && b <= 5);
  c.near = (q.get('near') || '').split(',').filter((k) => k in NEAR);
  if (q.get('deal') === 'r') c.deal = 'r';
  if (['Islamabad', 'Rawalpindi'].includes(q.get('city'))) c.city = q.get('city');
  if (['clean', 'noc'].includes(q.get('legal'))) c.legal = q.get('legal');
  if (['homes', 'cheap', 'dear', 'new'].includes(q.get('sort'))) c.sort = q.get('sort');
  if (q.get('projects') === '1') c.projects = true;
  return c;
}
