// Validates data/providers.src.json and writes the files the site loads:
//   data/providers.json  (home-visit radius expanded into a list of ZIPs)
//   data/zips.json       (ZIP -> [lat, lng, state], so no geocoding API is needed)
// Usage: npm install && npm run build:data
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import zipcodes from 'zipcodes';

const root = new URL('../', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, root), 'utf8'));

// --- ZIP table -------------------------------------------------------------
const zips = {};
for (const [zip, r] of Object.entries(zipcodes.codes)) {
  // Skip military mail ZIPs (AA/AE/AP): the dataset places them overseas, which breaks "nearest ZIP" matching.
  if (['AA', 'AE', 'AP'].includes(r.state)) continue;
  if (r.latitude && r.longitude) zips[zip] = [+r.latitude.toFixed(3), +r.longitude.toFixed(3), r.state];
}
writeFileSync(new URL('data/zips.json', root), JSON.stringify(zips));

// --- Providers ---------------------------------------------------------------
const services = new Set(read('data/services.json').services.map((s) => s.id));
const MODES = new Set(['in_person', 'home_visit', 'virtual']);
const src = read('data/providers.src.json');
const errors = [];
const seen = new Set();

const miles = (a, b) => {
  const R = 3958.8, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const providers = src.map((p) => {
  const where = `${p.id || '?'} (${p.name || 'no name'})`;
  const err = (m) => errors.push(`${where}: ${m}`);
  if (!p.id || seen.has(p.id)) err('missing or duplicate id'); seen.add(p.id);
  if (!p.name) err('name required');
  if (!Array.isArray(p.services) || !p.services.length) err('services required');
  for (const s of p.services || []) if (!services.has(s)) err(`unknown service "${s}"`);
  if (!Array.isArray(p.modes) || !p.modes.length) err('modes required');
  for (const m of p.modes || []) if (!MODES.has(m)) err(`unknown mode "${m}"`);
  const needsPlace = (p.modes || []).some((m) => m === 'in_person' || m === 'home_visit');
  if (needsPlace && !(Number.isFinite(p.lat) && Number.isFinite(p.lng))) err('lat/lng required for in_person or home_visit');
  if (p.website && !/^https:\/\//.test(p.website)) err('website must start with https://');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.lastVerified || '')) err('lastVerified must be YYYY-MM-DD');

  const rec = { ...p };

  // Prices: [{ item, amount, upTo?, unit?, service? }] in US dollars. amount 0 means free.
  if (p.prices !== undefined) {
    if (!Array.isArray(p.prices)) err('prices must be a list');
    for (const [i, x] of (Array.isArray(p.prices) ? p.prices : []).entries()) {
      const at = `prices[${i}]`;
      if (!x.item) err(`${at}: item required`);
      if (!(Number.isFinite(x.amount) && x.amount >= 0)) err(`${at}: amount must be a number >= 0`);
      if (x.upTo !== undefined && !(Number.isFinite(x.upTo) && x.upTo >= x.amount)) err(`${at}: upTo must be >= amount`);
      if (x.service && !(p.services || []).includes(x.service)) err(`${at}: service "${x.service}" is not one of this provider's services`);
    }
  }

  // Reviews: [{ rating 1-5, text, author?, date? (YYYY-MM) }]. The rating and count shown on the site
  // are worked out from these, so they always match the reviews people can read.
  if (p.reviews !== undefined) {
    if (!Array.isArray(p.reviews)) err('reviews must be a list');
    for (const [i, r] of (Array.isArray(p.reviews) ? p.reviews : []).entries()) {
      const at = `reviews[${i}]`;
      if (!(Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5)) err(`${at}: rating must be a whole number 1-5`);
      if (!r.text) err(`${at}: text required`);
      if (r.date && !/^\d{4}-\d{2}(-\d{2})?$/.test(r.date)) err(`${at}: date must be YYYY-MM or YYYY-MM-DD`);
    }
  }
  const revs = Array.isArray(p.reviews) ? p.reviews : [];
  rec.reviewCount = revs.length;
  rec.rating = revs.length ? Math.round((revs.reduce((t, r) => t + r.rating, 0) / revs.length) * 10) / 10 : null;

  // Price level for the filter: Free = 0, $ = 1, $$ = 2, $$$ = 3, otherwise unknown.
  rec.priceLevel = { Free: 0, $: 1, $$: 2, $$$: 3 }[p.cost] ?? null;
  for (const f of ['slidingScale', 'freeConsult']) if (p[f] !== undefined && typeof p[f] !== 'boolean') err(`${f} must be true or false`);
  rec.slidingScale = p.slidingScale ?? p.cost === 'Sliding scale';
  rec.freeConsult = p.freeConsult ?? p.cost === 'Free consult';

  if (p.homeVisit) {
    // Either list ZIPs yourself (homeVisit.zips) or give radiusMiles and we expand it.
    let list = p.homeVisit.zips;
    if (!list && p.homeVisit.radiusMiles && needsPlace) {
      list = Object.keys(zips).filter((z) => miles([p.lat, p.lng], zips[z]) <= p.homeVisit.radiusMiles);
    }
    if (!list || !list.length) err('homeVisit needs zips or radiusMiles');
    rec.homeZips = list || [];
    for (const z of rec.homeZips) if (!zips[z]) err(`unknown ZIP ${z}`);
    delete rec.homeVisit;
  }
  return rec;
});

// --- Site content (data/site-content.json) -----------------------------------
// Every field ending in "Url" must be a real https:// or mailto: link, or a TODO placeholder.
const content = read('data/site-content.json');
const todos = [];
(function walk(v, path) {
  if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
  if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => !k.startsWith('_') && walk(x, path ? `${path}.${k}` : k));
  if (typeof v !== 'string') return;
  if (/\bTODO\b/.test(v)) todos.push(path);
  else if (/Url$/.test(path) && !/^(https:\/\/\S+|mailto:\S+@\S+)$/.test(v)) errors.push(`site-content.json ${path}: must start with https:// or mailto: (or be a TODO placeholder)`);
})(content, '');
for (const k of ['home', 'community', 'search', 'upcoming']) if (!content[k]) errors.push(`site-content.json: missing "${k}" section`);

if (errors.length) {
  console.error('Data problems:\n - ' + errors.join('\n - '));
  process.exit(1);
}
providers.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(
  new URL('data/providers.json', root),
  JSON.stringify({ generated: new Date().toISOString().slice(0, 10), providers })
);
console.log(`ok: ${providers.length} providers, ${Object.keys(zips).length} ZIPs`);
if (todos.length) console.log(`note: ${todos.length} placeholders left in data/site-content.json:\n - ${todos.join('\n - ')}`);
