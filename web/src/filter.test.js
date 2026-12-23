import { describe, expect, it } from 'vitest';
import { DEFAULTS, findNames, fromQuery, homeFits, money, placeFits, search, size, toQuery, unitFits } from './filter.js';

const home = (o = {}) => { const h = { place: 'a1', id: '1', deal: 'b', type: 'house', beds: 3, baths: 3, price: 2e7, sqft: 1125, size: 5, unit: 'marla', posted: '2026-12-20', slug: null, ...o }; return Object.values(h); };
const c = (o = {}) => ({ ...structuredClone(DEFAULTS), ...o });

describe('money', () => {
  it.each([[90000, '90k'], [60000, '60k'], [100000, '1 lakh'], [99999, '1 lakh'], [99500, '99.5k'], [37500, '37.5k'], [1500, '1.5k'], [165000, '1.65 lakh'], [5170000, '51.7 lakh'], [1e6, '10 lakh'], [2e6, '20 lakh'], [1e7, '1 crore'], [9999999, '1 crore'], [1e8, '10 crore'], [16500000, '1.65 crore'], [500, '500']])('%i is %s', (v, t) => expect(money(v)).toBe(t));
});
describe('size', () => {
  it('keeps the printed unit', () => { expect(size(4500, 1, 'kanal')).toBe('1 kanal'); expect(size(2250, 10, 'marla')).toBe('10 marla'); expect(size(950, 950, 'sqft')).toBe('950 sq ft'); });
  it('converts when there is none', () => { expect(size(9000)).toBe('2 kanal'); expect(size(1125)).toBe('5 marla'); expect(size(null)).toBe(''); });
});
describe('homeFits', () => {
  it('separates sale and rent', () => { expect(homeFits(home(), c())).toBe(true); expect(homeFits(home(), c({ deal: 'r' }))).toBe(false); });
  it('includes both ends of a price range', () => { expect(homeFits(home(), c({ min: 2e7, max: 2e7 }))).toBe(true); expect(homeFits(home(), c({ max: 19999999 }))).toBe(false); });
  it('treats 5+ as five or more', () => { expect(homeFits(home({ beds: 7 }), c({ beds: [5] }))).toBe(true); expect(homeFits(home({ beds: 4 }), c({ beds: [5] }))).toBe(false); expect(homeFits(home({ beds: null }), c({ beds: [5] }))).toBe(false); });
  it('never claims a fit when the size is missing', () => { expect(homeFits(home({ sqft: null }), c({ minMarla: 5 }))).toBe(false); expect(homeFits(home(), c({ minMarla: 5, maxMarla: 5 }))).toBe(true); });
});
it('a project unit without a price does not pass a budget', () => {
  expect(unitFits(['flat', '2 bed', 2, 900, null, null, null], c({ max: 1e7 }))).toBe(false);
  expect(unitFits(['flat', '2 bed', 2, 900, null, 9e6, 12e6], c({ min: 1e7 }))).toBe(true);
});
describe('places', () => {
  const p = (o) => ({ id: 'a1', kind: 'area', name: 'X', city: 'Islamabad', verdict: 'none', near: { park: [400, 'P'] }, ...o });
  it('hides every kind of warning when asked', () => { for (const v of ['illegal', 'revoked', 'mixed']) expect(placeFits(p({ verdict: v }), c({ legal: 'clean' }))).toBe(false); expect(placeFits(p({ verdict: 'plan' }), c({ legal: 'noc' }))).toBe(false); });
  it('uses distance limits', () => { expect(placeFits(p(), c({ near: ['park'] }))).toBe(true); expect(placeFits(p(), c({ near: ['school'] }))).toBe(false); });
  it('counts only homes that fit, and leaves out empty areas', () => {
    const places = [p(), p({ id: 'a2', name: 'Y' })], by = new Map([['a1', [home(), home({ id: '2', price: 4e7 })]], ['a2', [home({ place: 'a2', deal: 'r' })]]]);
    const r = search(places, by, c({ max: 3e7 }));
    expect(r.map((x) => [x.place.id, x.homes.length, x.mid])).toEqual([['a1', 1, 2e7]]);
  });
});
describe('findNames', () => {
  const items = ['Taj Residencia', 'Taj Residencia (Lotus Block)', 'Bahria Town Phase 8', 'Bahria Town Phase- VIII', 'Top City', 'G-11/2', 'G-11'].map((name) => ({ name }));
  const find = (q) => findNames(items, q).map((x) => x.name);
  it('puts the exact name first', () => { expect(find('taj residencia')[0]).toBe('Taj Residencia'); expect(find('g-11')[0]).toBe('G-11'); });
  it('reads Roman numbers', () => expect(find('bahria town phase 8')).toHaveLength(2));
  it('ignores missing spaces', () => expect(find('topcity')).toEqual(['Top City']));
  it('survives odd input', () => { expect(find('')).toEqual([]); expect(find('(((')).toEqual([]); expect(find('zzz')).toEqual([]); });
});
it('a link brings back the same search, and bad links fall back safely', () => {
  const q = c({ deal: 'r', beds: [2, 3], max: 100000, near: ['park'], legal: 'clean', city: 'Rawalpindi', projects: true, sort: 'cheap', types: ['flat'] });
  expect(fromQuery(toQuery(q))).toEqual(q);
  expect(toQuery(c())).toBe('');
  expect(fromQuery('deal=x&beds=99,a&max=-5&near=pub&city=Lahore&legal=<b>&sort=1')).toEqual(c());
});
