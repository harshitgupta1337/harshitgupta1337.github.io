/* Heard, Mama — static prototype.
   Everything runs in the browser: ZIP lookup, location, filtering and the map.
   Nothing the visitor types or shares is sent anywhere. */
(() => {
  'use strict';

  const CFG = window.HEARD_MAMA_CONFIG;
  const $ = (sel, root = document) => root.querySelector(sel);
  const RAD = Math.PI / 180;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- tiny helpers ---------- */
  function h(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'style') n.style.cssText = v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return n;
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const miles = (a, b) => {
    const dLat = (b[0] - a[0]) * RAD, dLng = (b[1] - a[1]) * RAD;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLng / 2) ** 2;
    return 2 * 3958.8 * Math.asin(Math.sqrt(x));
  };
  const fmtMiles = (d) => (d < 0.1 ? '<0.1' : d.toFixed(1)) + ' mi';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  /* ---------- state ---------- */
  const S = {
    categories: [], services: [], stages: [], providers: [], zips: {},
    svcById: {}, catById: {},
    selected: new Set(), stage: null,
    anchor: null,            // [lat, lng] the visitor searched from
    zip: null, state: null,  // ZIP + US state of that point
    insurance: false, language: '',
    minRating: 0, maxPriceLevel: null, sliding: false, freeConsult: false, sort: 'near',
    compare: new Set(),      // provider ids picked for side-by-side comparison
    tab: 'map', activeId: null,
  };
  const MAX_COMPARE = 4;
  const markers = {};        // provider id -> Leaflet marker
  let map, pins, youMarker;

  /* ---------- load ---------- */
  async function load() {
    const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
    try {
      const [sv, pv, zp] = await Promise.all([get('data/services.json'), get('data/providers.json'), get('data/zips.json')]);
      S.categories = sv.categories; S.services = sv.services; S.stages = sv.stages;
      S.providers = pv.providers; S.zips = zp;
      S.categories.forEach((c) => (S.catById[c.id] = c));
      S.services.forEach((s) => (S.svcById[s.id] = s));
    } catch (e) {
      $('#results').replaceChildren(h('div', { class: 'notice warn' }, h('p', {},
        'We couldn’t load the listings. If you opened this file straight from your computer, serve the folder over http instead (for example: npm run serve).')));
      return;
    }
    initMap();
    buildPicker();
    buildLegend();
    buildLanguages();
    wire();
    refresh();
  }

  /* ---------- map ---------- */
  function initMap() {
    map = L.map('map', { zoomControl: false, worldCopyJump: false }).setView(CFG.defaultCenter, CFG.defaultZoom);
    L.control.zoom({ position: 'topright' }).addTo(map);
    map.attributionControl.setPrefix(false);
    if (CFG.tileUrl) {
      const tiles = L.tileLayer(CFG.tileUrl, { attribution: CFG.attribution, maxZoom: 19, detectRetina: true });
      let failed = 0;
      tiles.on('tileerror', () => {
        if (++failed >= 2) { $('.map-wrap').classList.add('no-tiles'); $('#map-note').hidden = false; }
      });
      tiles.on('tileload', () => { failed = 0; $('.map-wrap').classList.remove('no-tiles'); $('#map-note').hidden = true; });
      tiles.addTo(map);
    } else {
      $('.map-wrap').classList.add('no-tiles');
    }
    pins = L.layerGroup().addTo(map);
    map.on('moveend', debounce(updateLists, 150));

    for (const p of S.providers) {
      if (!p.modes.includes('in_person')) continue;
      const color = S.catById[S.svcById[p.services[0]].category].color;
      const m = L.marker([p.lat, p.lng], {
        title: p.name, keyboard: true, riseOnHover: true,
        icon: L.divIcon({ className: 'pin-wrap', html: `<span class="pin" style="--c:${color}"></span>`, iconSize: [30, 30], iconAnchor: [15, 30], popupAnchor: [0, -28] }),
      });
      m.bindPopup(() => popupFor(p), { closeButton: true, autoPanPadding: [30, 30] });
      m.on('click', () => { setActive(p.id, { fromMap: true }); });
      markers[p.id] = m;
    }
  }

  function popupFor(p) {
    const labels = p.services.map((s) => S.svcById[s].label).join(' · ');
    return h('div', {},
      h('p', { class: 'pop-name' }, p.website ? h('a', { href: p.website, target: '_blank', rel: 'noopener noreferrer' }, p.name) : p.name),
      h('p', { class: 'pop-svc' }, labels),
      h('p', { class: 'pop-links' },
        h('a', { href: mapsUrl(p), target: '_blank', rel: 'noopener noreferrer' }, 'Google Maps'),
        p.phone ? h('a', { href: 'tel:' + p.phone.replace(/[^\d+]/g, '') }, 'Call') : null));
  }
  const mapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

  function buildLegend() {
    $('#legend').replaceChildren(...S.categories.map((c) => h('div', {}, h('span', { class: 'dot', style: `--c:${c.color}` }), c.label)));
  }

  function setYouMarker() {
    if (!S.anchor) return;
    if (!youMarker) {
      youMarker = L.marker(S.anchor, {
        interactive: false, keyboard: false, zIndexOffset: -100,
        icon: L.divIcon({ className: 'you-wrap', html: '<span class="you"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      }).addTo(map);
    } else youMarker.setLatLng(S.anchor);
  }

  /* ---------- picker (journey + services + filters) ---------- */
  function buildPicker() {
    $('#stages').replaceChildren(...S.stages.map((st) =>
      h('button', { type: 'button', class: 'stage', 'aria-pressed': 'false', 'data-stage': st.id, onclick: () => toggleStage(st.id) },
        h('b', {}, st.label), h('span', {}, st.hint))));

    $('#services').replaceChildren(...S.categories.map((c) =>
      h('div', { class: 'cat' },
        h('p', { class: 'cat-title' }, h('span', { class: 'dot', style: `--c:${c.color}` }), c.label),
        h('div', { class: 'chips' }, S.services.filter((s) => s.category === c.id).map((s) =>
          h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', 'data-svc': s.id, onclick: () => toggleService(s.id) }, s.label))))));
  }

  function buildLanguages() {
    const langs = [...new Set(S.providers.flatMap((p) => p.languages || []))].sort((a, b) =>
      a === 'English' ? -1 : b === 'English' ? 1 : a.localeCompare(b));
    const sel = $('#f-language');
    langs.forEach((l) => sel.append(h('option', { value: l }, l)));
  }

  function toggleService(id) {
    S.selected.has(id) ? S.selected.delete(id) : S.selected.add(id);
    // A stage stays highlighted only while the selection still matches it exactly.
    const st = S.stages.find((x) => x.id === S.stage);
    if (st && !(st.services.length === S.selected.size && st.services.every((s) => S.selected.has(s)))) S.stage = null;
    syncPicker(); refresh();
  }
  function toggleStage(id) {
    if (S.stage === id) { S.stage = null; S.selected.clear(); }
    else { S.stage = id; S.selected = new Set(S.stages.find((x) => x.id === id).services); }
    syncPicker(); refresh();
  }
  function syncPicker() {
    document.querySelectorAll('[data-svc]').forEach((b) => b.setAttribute('aria-pressed', S.selected.has(b.dataset.svc)));
    document.querySelectorAll('[data-stage]').forEach((b) => b.setAttribute('aria-pressed', S.stage === b.dataset.stage));
    const n = S.selected.size, badge = $('#picker-count');
    badge.hidden = n === 0; badge.textContent = `${n} selected`;
    $('#clear-services').hidden = n === 0;
    $('#f-insurance').setAttribute('aria-pressed', S.insurance);
    $('#f-sliding').setAttribute('aria-pressed', S.sliding);
    $('#f-consult').setAttribute('aria-pressed', S.freeConsult);
    syncNext();
  }
  // The picker sits above the ZIP step, so its button leads to the ZIP until a location is set.
  function syncNext() { $('#see-results').textContent = S.anchor ? 'See results ↓' : 'Next: where are you? ↓'; }

  /* ---------- search ---------- */
  function say(text, kind = '') { const m = $('#loc-msg'); m.textContent = text; m.className = 'msg ' + kind; }

  function setLocation(latlng, zip, state, text) {
    S.anchor = latlng; S.zip = zip; S.state = state;
    setYouMarker();
    map.setView(latlng, 12, { animate: !reduceMotion });
    say(text, 'ok');
    $('#zip').removeAttribute('aria-invalid');
    syncNext();
    refresh();
  }

  function nearestZip(ll) {
    let best = null, bd = Infinity;
    for (const z in S.zips) {
      const c = S.zips[z], d = (c[0] - ll[0]) ** 2 + ((c[1] - ll[1]) * Math.cos(ll[0] * RAD)) ** 2;
      if (d < bd) { bd = d; best = z; }
    }
    return best ? { zip: best, state: S.zips[best][2], dist: miles(ll, S.zips[best]) } : null;
  }

  function onSearch(e) {
    e.preventDefault();
    const input = $('#zip'), v = input.value.trim();
    const bad = (m) => { input.setAttribute('aria-invalid', 'true'); say(m, 'error'); };
    if (!/^\d{5}$/.test(v)) return bad('Please enter a 5-digit ZIP code.');
    const z = S.zips[v];
    if (!z) return bad('We couldn’t find that ZIP code. Please check it and try again.');
    setLocation([z[0], z[1]], v, z[2], `Showing care near ${v}. Your ZIP stays in your browser.`);
    // Move to the results on small screens so the search feels like it did something.
    $('#tabs').scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function onGeo() {
    if (!navigator.geolocation) return say('Your browser can’t share a location. Please type your ZIP code instead.', 'error');
    say('Finding your location…');
    navigator.geolocation.getCurrentPosition((pos) => {
      const ll = [pos.coords.latitude, pos.coords.longitude], nz = nearestZip(ll);
      if (!nz || nz.dist > CFG.maxZipMatchMiles) return say('We couldn’t match your location to a US ZIP code. Please type your ZIP instead.', 'error');
      $('#zip').value = nz.zip;
      setLocation(ll, nz.zip, nz.state, `Using your device’s location (near ZIP ${nz.zip}). It stays in your browser.`);
    }, () => say('Location is turned off or unavailable. Type your ZIP code instead. It works just as well.', 'error'),
    { timeout: 10000, maximumAge: 600000 });
  }

  /* ---------- filtering ---------- */
  const passes = (p) =>
    (S.selected.size === 0 || p.services.some((s) => S.selected.has(s))) &&
    (!S.insurance || p.insurance) &&
    (!S.language || (p.languages || []).includes(S.language)) &&
    (!S.minRating || (p.reviewCount > 0 && p.rating >= S.minRating)) &&
    // Sliding-scale providers adjust to what you can pay, so they pass any price level.
    (S.maxPriceLevel == null || p.slidingScale || (p.priceLevel != null && p.priceLevel <= S.maxPriceLevel)) &&
    (!S.sliding || p.slidingScale) &&
    (!S.freeConsult || p.freeConsult);

  /* ---------- sorting ---------- */
  // Cheapest listed price, looking only at the services the visitor picked when the provider lists prices for them.
  function lowestPrice(p) {
    const all = p.prices || [];
    const picked = all.filter((x) => x.service && S.selected.has(x.service));
    const list = picked.length ? picked : all;
    return list.length ? Math.min(...list.map((x) => x.amount)) : null;
  }
  const nullsLast = (a, b, dir) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : dir * (a - b));
  // 'near' keeps the original order (distance, or name for online). Other sorts fall back to that order on ties.
  function sortList(list, fallback) {
    const by = {
      rating: (x, y) => nullsLast(x.p.rating, y.p.rating, -1) || y.p.reviewCount - x.p.reviewCount,
      reviews: (x, y) => y.p.reviewCount - x.p.reviewCount || nullsLast(x.p.rating, y.p.rating, -1),
      price: (x, y) => nullsLast(lowestPrice(x.p), lowestPrice(y.p), 1),
    }[S.sort];
    return list.sort((x, y) => (by ? by(x, y) : 0) || fallback(x, y));
  }
  const byDist = (x, y) => x.d - y.d;
  const byName = (x, y) => x.p.name.localeCompare(y.p.name);

  function refresh() { updatePins(); updateLists(); }

  function updatePins() {
    pins.clearLayers();
    for (const p of S.providers) if (markers[p.id] && passes(p)) pins.addLayer(markers[p.id]);
    paintActive();
  }

  function computeLists() {
    const ok = S.providers.filter(passes);
    const c = map.getCenter(), anchor = S.anchor || [c.lat, c.lng], b = map.getBounds();

    const nearby = ok.filter((p) => p.modes.includes('in_person') && b.contains([p.lat, p.lng]))
      .map((p) => ({ p, d: miles(anchor, [p.lat, p.lng]) }));
    sortList(nearby, byDist);

    const home = S.zip
      ? ok.filter((p) => p.homeZips && p.homeZips.includes(S.zip))
          .map((p) => ({ p, d: miles(S.anchor, [p.lat, p.lng]) }))
      : null;
    if (home) sortList(home, byDist);

    const virt = ok.filter((p) => p.modes.includes('virtual'));
    const online = virt.filter((p) => !p.virtual.states || !S.state || p.virtual.states.includes(S.state))
      .map((p) => ({ p }));
    sortList(online, byName);

    const anyNearAnchor = !S.anchor || ok.some((p) => p.modes.includes('in_person') && miles(S.anchor, [p.lat, p.lng]) <= 40);
    return { nearby, home, online, hiddenOnline: virt.length - online.length, anyNearAnchor };
  }

  let LISTS = null;
  function updateLists() {
    if (!map) return;
    LISTS = computeLists();
    $('#count-map').textContent = LISTS.nearby.length;
    $('#count-home').textContent = LISTS.home ? LISTS.home.length : '–';
    $('#count-online').textContent = LISTS.online.length;
    renderTab();
    const n = { map: LISTS.nearby.length, home: LISTS.home ? LISTS.home.length : 0, online: LISTS.online.length }[S.tab];
    $('#live').textContent = `${plural(n, 'result', 'results')} in this tab.`;
  }

  /* ---------- rendering ---------- */
  const HELP = {
    map: 'In-person care inside the part of the map you’re looking at. Move or zoom the map to change the list.',
    home: 'Providers who travel to your home. Based on your ZIP code, not on the map.',
    online: 'Telehealth and online programs. Not tied to the map.',
  };

  function renderTab() {
    document.querySelectorAll('.tabs [role=tab]').forEach((t) => {
      const on = t.dataset.tab === S.tab;
      t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
    });
    $('#results').setAttribute('aria-labelledby', 'tab-' + S.tab);
    $('#tab-help').textContent = HELP[S.tab];
    const box = $('#results'), L_ = LISTS, out = [];

    if (S.tab === 'map') {
      if (!L_.anyNearAnchor) out.push(h('div', { class: 'notice warn' }, h('p', {}, 'This prototype only has sample listings around Greater Boston. Real listings will be added area by area.')));
      if (!L_.nearby.length) {
        out.push(h('div', { class: 'notice' },
          h('p', {}, 'Nothing in this part of the map yet. Zoom out or move the map, or look at the “Comes to you” and “Online” tabs.'),
          h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => map.zoomOut() }, 'Zoom out')));
      }
      L_.nearby.forEach(({ p, d }) => out.push(card(p, { dist: d })));
    }

    if (S.tab === 'home') {
      if (!L_.home) out.push(h('div', { class: 'notice' }, h('p', {}, 'Enter your ZIP code above to see providers who come to your home.')));
      else if (!L_.home.length) out.push(h('div', { class: 'notice' }, h('p', {}, `No home-visit providers listed for ${S.zip} yet. Online providers may still be able to help.`),
        h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => setTab('online') }, 'See online options')));
      else L_.home.forEach(({ p, d }) => out.push(card(p, { home: true, dist: d })));
    }

    if (S.tab === 'online') {
      if (!S.state) out.push(h('div', { class: 'notice' }, h('p', {}, 'Some online providers only serve certain states. Enter your ZIP code and we’ll hide the ones that can’t see you.')));
      if (!L_.online.length) out.push(h('div', { class: 'notice' }, h('p', {}, 'No online providers match these choices. Try clearing a filter.')));
      L_.online.forEach(({ p }) => out.push(card(p, { online: true })));
      if (S.state && L_.hiddenOnline > 0) out.push(h('p', { class: 'tab-help' }, `${plural(L_.hiddenOnline, 'online provider is', 'online providers are')} hidden because they don’t serve ${S.state}.`));
    }
    box.replaceChildren(...out);
    paintActive();
  }

  /* ---------- ratings, prices, reviews ---------- */
  const fmtMoney = (n) => '$' + n.toLocaleString('en-US');
  function fmtPrice(x) {
    if (x.amount === 0 && !x.upTo) return 'Free';
    return (x.upTo ? `${fmtMoney(x.amount)}–${fmtMoney(x.upTo)}` : fmtMoney(x.amount)) + (x.unit ? ' ' + x.unit : '');
  }
  const stars = (r, cls = '') =>
    h('span', { class: 'stars ' + cls, style: `--pct:${(r / 5) * 100}%`, 'aria-hidden': 'true' }, '★★★★★');
  function ratingLine(p) {
    if (!p.reviewCount) return h('p', { class: 'rating none' }, 'No reviews yet');
    return h('p', { class: 'rating' },
      stars(p.rating), h('strong', {}, p.rating.toFixed(1)),
      h('span', { class: 'muted' }, ` (${plural(p.reviewCount, 'review', 'reviews')})`),
      h('span', { class: 'visually-hidden' }, `, rated ${p.rating.toFixed(1)} out of 5`));
  }
  function priceList(p) {
    if (!p.prices || !p.prices.length) return null;
    return h('ul', { class: 'prices', 'aria-label': 'Prices' }, p.prices.map((x) =>
      h('li', { class: x.service && S.selected.has(x.service) ? 'match' : null },
        h('span', {}, x.item), h('strong', {}, fmtPrice(x)))));
  }
  function reviewList(p) {
    if (!p.reviews || !p.reviews.length) return null;
    const when = (d) => new Date(d.length === 7 ? d + '-01T00:00:00Z' : d + 'T00:00:00Z')
      .toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    const share = window.HeardMamaLinks && /^(https:\/\/|mailto:)/.test(window.HeardMamaLinks.feedbackUrl || '')
      ? window.HeardMamaLinks.feedbackUrl : null;
    return h('details', { class: 'reviews' },
      h('summary', {}, `Read ${plural(p.reviews.length, 'review', 'reviews')}`),
      h('ul', {}, [...p.reviews].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((r) =>
        h('li', {},
          h('p', { class: 'rating' }, stars(r.rating, 'sm'), h('span', { class: 'visually-hidden' }, `${r.rating} out of 5. `)),
          h('p', { class: 'review-text' }, r.text),
          h('p', { class: 'review-by' }, '— ', r.author || 'Anonymous', r.date ? `, ${when(r.date)}` : '')))),
      share ? h('p', { class: 'review-by' }, 'Been here? ',
        h('a', { href: share, target: share.startsWith('https') ? '_blank' : null, rel: 'noopener noreferrer' }, 'Share your experience')) : null);
  }

  function card(p, ctx) {
    const sample = p.sample ? h('span', { class: 'sample-tag' }, 'Sample') : null;
    const title = p.website
      ? h('a', { href: p.website, target: '_blank', rel: 'noopener noreferrer' }, p.name)
      : p.name;

    const svcs = [...p.services].sort((a, b) => S.selected.has(b) - S.selected.has(a));
    const shown = svcs.slice(0, 3);
    const tags = h('ul', { class: 'tags' },
      shown.map((s) => h('li', { class: 'tag' + (S.selected.has(s) ? ' match' : '') },
        h('span', { class: 'dot', style: `--c:${S.catById[S.svcById[s].category].color}` }), S.svcById[s].label)),
      svcs.length > 3 ? h('li', { class: 'tag' }, `+${svcs.length - 3} more`) : null);

    let meta;
    if (ctx.online) {
      const where = p.virtual && p.virtual.states ? `For people in ${p.virtual.states.join(', ')}` : 'Available anywhere';
      meta = h('p', { class: 'meta' }, h('strong', {}, 'Online'), ' · ', where);
    } else if (ctx.home) {
      meta = h('p', { class: 'meta' }, h('strong', {}, 'Comes to ' + S.zip), ' · based in ', p.area, ` (${fmtMiles(ctx.dist)} away)`);
    } else {
      const extra = [p.modes.includes('home_visit') && 'home visits', p.modes.includes('virtual') && 'online'].filter(Boolean);
      meta = h('p', { class: 'meta' }, h('strong', {}, fmtMiles(ctx.dist)), ' · ', p.area, extra.length ? ` · also ${extra.join(' & ')}` : '');
    }

    const bits = [
      p.insurance ? h('span', { class: 'yes' }, 'Takes insurance') : null,
      p.slidingScale ? h('span', { class: 'yes' }, 'Sliding scale') : null,
      p.freeConsult ? h('span', { class: 'yes' }, 'Free consultation') : null,
      p.cost && !['Sliding scale', 'Free consult'].includes(p.cost) ? p.cost : null,
      p.credentials || null,
      p.languages && p.languages.length ? p.languages.join(', ') : null,
    ].filter(Boolean);
    const facts = h('p', { class: 'facts' }, bits.flatMap((b, i) => (i ? [h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'), b] : [b])));

    const d = new Date(p.lastVerified + 'T00:00:00Z');
    const stale = (Date.now() - d.getTime()) / 864e5 > CFG.staleAfterDays;
    const when = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    const verified = h('p', { class: 'verified' + (stale ? ' stale' : '') }, stale ? `Last verified ${when}. May be out of date.` : `Verified ${when}`);

    const actions = h('div', { class: 'actions' },
      p.website ? h('a', { href: p.website, target: '_blank', rel: 'noopener noreferrer' }, 'Website ↗') : null,
      p.modes.includes('in_person') ? h('a', { href: mapsUrl(p), target: '_blank', rel: 'noopener noreferrer' }, 'Google Maps ↗') : null,
      p.phone ? h('a', { href: 'tel:' + p.phone.replace(/[^\d+]/g, '') }, 'Call ' + p.phone) : null,
      ctx.dist != null && !ctx.online && !ctx.home && markers[p.id]
        ? h('button', { type: 'button', onclick: (e) => { e.stopPropagation(); focusOnMap(p.id); } }, 'Show on map') : null,
      h('button', { type: 'button', class: 'compare-btn', 'data-compare': p.id, 'aria-pressed': S.compare.has(p.id),
        onclick: (e) => { e.stopPropagation(); toggleCompare(p.id); } }, S.compare.has(p.id) ? '✓ Comparing' : '+ Compare'));

    const el = h('article', { class: 'card', 'data-id': p.id },
      sample, h('h3', {}, title), ratingLine(p), tags, meta, p.blurb ? h('p', { class: 'blurb' }, p.blurb) : null,
      priceList(p), facts, reviewList(p), verified, actions);

    if (markers[p.id] && !ctx.online && !ctx.home) {
      el.addEventListener('click', (e) => { if (!e.target.closest('a,button,details')) focusOnMap(p.id); });
      el.addEventListener('mouseenter', () => hoverPin(p.id, true));
      el.addEventListener('mouseleave', () => hoverPin(p.id, false));
    }
    return el;
  }

  /* ---------- compare ---------- */
  function toggleCompare(id) {
    if (S.compare.has(id)) S.compare.delete(id);
    else if (S.compare.size >= MAX_COMPARE) { $('#live').textContent = `You can compare up to ${MAX_COMPARE} providers. Remove one first.`; syncCompare(true); return; }
    else S.compare.add(id);
    syncCompare();
  }
  function syncCompare(full = false) {
    document.querySelectorAll('[data-compare]').forEach((b) => {
      const on = S.compare.has(b.dataset.compare);
      b.setAttribute('aria-pressed', on); b.textContent = on ? '✓ Comparing' : '+ Compare';
    });
    const n = S.compare.size;
    $('#compare-bar').hidden = n === 0;
    $('#compare-count').textContent = full ? `Up to ${MAX_COMPARE} at a time` : `${plural(n, 'provider', 'providers')} selected`;
    $('#compare-open').disabled = n < 2;
    $('#compare-open').textContent = n < 2 ? 'Pick one more to compare' : `Compare ${n}`;
    if ($('#compare-dialog').open) n ? renderCompare() : $('#compare-dialog').close();
  }

  const MODE_LABEL = { in_person: 'In person', home_visit: 'Comes to you', virtual: 'Online' };
  function renderCompare() {
    const ps = [...S.compare].map((id) => S.providers.find((p) => p.id === id)).filter(Boolean);
    const yes = (v) => (v ? h('span', { class: 'yes' }, 'Yes') : h('span', { class: 'muted' }, 'No'));
    const best = (vals, dir) => { const v = vals.filter((x) => x != null); return v.length > 1 ? (dir > 0 ? Math.max(...v) : Math.min(...v)) : null; };
    const topRating = best(ps.map((p) => p.rating), 1);
    // "Lowest price" only means something when everyone offers the same service, so compare those prices only.
    const shared = ps.length ? ps[0].services.filter((sv) => ps.every((p) => p.services.includes(sv))) : [];
    const sharedMin = (p) => { const xs = (p.prices || []).filter((x) => shared.includes(x.service)); return xs.length ? Math.min(...xs.map((x) => x.amount)) : null; };
    const lows = ps.map(sharedMin), lowPrice = shared.length ? best(lows, -1) : null;
    const rows = [
      ['Rating', (p) => (p.reviewCount ? [stars(p.rating), ' ', h('strong', {}, p.rating.toFixed(1)), h('span', { class: 'muted' }, ` (${p.reviewCount})`),
        p.rating === topRating ? h('span', { class: 'best' }, 'Highest rated') : null] : h('span', { class: 'muted' }, 'No reviews yet'))],
      ['Services', (p) => p.services.map((s) => S.svcById[s].label).join(', ')],
      ['Prices', (p, i) => [priceList(p) || h('span', { class: 'muted' }, 'Not listed'),
        lowPrice != null && lows[i] === lowPrice ? h('span', { class: 'best' }, `Lowest price for ${S.svcById[shared[0]].label.toLowerCase()}`) : null]],
      ['Price level', (p) => (p.priceLevel == null ? h('span', { class: 'muted' }, '—') : p.cost)],
      ['Takes insurance', (p) => yes(p.insurance)],
      ['Sliding scale', (p) => yes(p.slidingScale)],
      ['Free consultation', (p) => yes(p.freeConsult)],
      ['How you get care', (p) => p.modes.map((m) => MODE_LABEL[m]).join(', ')],
      ['Distance', (p) => (p.modes.includes('in_person') && S.anchor ? fmtMiles(miles(S.anchor, [p.lat, p.lng])) : h('span', { class: 'muted' }, '—'))],
      ['Area', (p) => p.area || (p.virtual && p.virtual.states ? 'Online: ' + p.virtual.states.join(', ') : 'Online')],
      ['Languages', (p) => (p.languages || []).join(', ')],
      ['Credentials', (p) => p.credentials || h('span', { class: 'muted' }, '—')],
      ['Last verified', (p) => new Date(p.lastVerified + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })],
      ['Contact', (p) => [p.website ? h('a', { href: p.website, target: '_blank', rel: 'noopener noreferrer' }, 'Website ↗') : null,
        p.website && p.phone ? h('br') : null, p.phone ? h('a', { href: 'tel:' + p.phone.replace(/[^\d+]/g, '') }, p.phone) : null]],
    ];
    $('#compare-table').replaceChildren(
      h('thead', {}, h('tr', {}, h('td', {}),
        ps.map((p) => h('th', { scope: 'col' }, h('span', { class: 'cmp-name' }, p.name), p.sample ? h('span', { class: 'sample-tag' }, 'Sample') : null,
          h('button', { type: 'button', class: 'link', onclick: () => toggleCompare(p.id) }, 'Remove', h('span', { class: 'visually-hidden' }, ' ' + p.name)))))),
      h('tbody', {}, rows.map(([label, f]) => h('tr', {}, h('th', { scope: 'row' }, label), ps.map((p, i) => h('td', {}, f(p, i)))))));
  }

  /* ---------- list <-> map sync ---------- */
  function pinEl(id) { return markers[id] && markers[id].getElement && markers[id].getElement(); }
  function hoverPin(id, on) { const e = pinEl(id); if (e) e.classList.toggle('is-hover', on); }
  function paintActive() {
    for (const id in markers) { const e = pinEl(id); if (e) e.classList.toggle('is-active', id === S.activeId); }
    document.querySelectorAll('.card').forEach((c) => c.classList.toggle('is-active', c.dataset.id === S.activeId));
  }
  function setActive(id, { fromMap = false } = {}) {
    S.activeId = id;
    if (fromMap && S.tab !== 'map') setTab('map');
    paintActive();
    if (fromMap) {
      const c = document.querySelector(`.card[data-id="${id}"]`);
      if (c) c.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }
  function focusOnMap(id) {
    const m = markers[id]; if (!m) return;
    S.activeId = id;
    document.body.classList.add('show-map'); syncToggle();
    map.invalidateSize();
    if (!pins.hasLayer(m)) pins.addLayer(m);
    map.panTo(m.getLatLng(), { animate: !reduceMotion });
    m.openPopup();
    paintActive();
  }

  /* ---------- tabs + mobile toggle ---------- */
  function setTab(t) { S.tab = t; renderTab(); }
  function syncToggle() {
    const showMap = document.body.classList.contains('show-map');
    const b = $('#view-toggle'); b.textContent = showMap ? 'Show list' : 'Show map'; b.setAttribute('aria-pressed', showMap);
  }

  function wire() {
    $('#search').addEventListener('submit', onSearch);
    $('#geo').addEventListener('click', onGeo);
    $('#clear-services').addEventListener('click', () => { S.selected.clear(); S.stage = null; syncPicker(); refresh(); });
    $('#f-insurance').addEventListener('click', () => { S.insurance = !S.insurance; syncPicker(); refresh(); });
    $('#f-language').addEventListener('change', (e) => { S.language = e.target.value; refresh(); });
    $('#f-rating').addEventListener('change', (e) => { S.minRating = +e.target.value; refresh(); });
    $('#f-price').addEventListener('change', (e) => { S.maxPriceLevel = e.target.value === '' ? null : +e.target.value; refresh(); });
    $('#f-sliding').addEventListener('click', () => { S.sliding = !S.sliding; syncPicker(); refresh(); });
    $('#f-consult').addEventListener('click', () => { S.freeConsult = !S.freeConsult; syncPicker(); refresh(); });
    $('#sort').addEventListener('change', (e) => { S.sort = e.target.value; updateLists(); });
    $('#compare-open').addEventListener('click', () => { renderCompare(); $('#compare-dialog').showModal(); });
    $('#compare-clear').addEventListener('click', () => { S.compare.clear(); syncCompare(); });
    $('#compare-close').addEventListener('click', () => $('#compare-dialog').close());
    $('#compare-dialog').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
    $('#see-results').addEventListener('click', () => {
      $('#picker').open = false;
      const behavior = reduceMotion ? 'auto' : 'smooth';
      if (S.anchor) $('#tabs').scrollIntoView({ block: 'start', behavior });
      else { $('#search').scrollIntoView({ block: 'start', behavior }); $('#zip').focus({ preventScroll: true }); }
    });
    $('#view-toggle').addEventListener('click', () => {
      document.body.classList.toggle('show-map'); syncToggle(); map.invalidateSize();
    });

    const tabs = [...document.querySelectorAll('.tabs [role=tab]')];
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => setTab(t.dataset.tab));
      t.addEventListener('keydown', (e) => {
        const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : -1;
        if (j < 0) return;
        e.preventDefault(); setTab(tabs[j].dataset.tab); tabs[j].focus();
      });
    });
    window.addEventListener('resize', debounce(() => { if (document.body.dataset.route === 'search') map.invalidateSize(); }, 150));
    syncPicker(); syncToggle(); syncCompare();
  }

  // The search lives on its own tab (see js/site.js). Load data and build the map the first time the tab
  // is shown, so the map measures a visible container; afterwards just let Leaflet re-measure.
  let started = false;
  window.HeardMamaSearch = {
    activate() {
      if (!started) { started = true; load(); }
      else if (map) map.invalidateSize();
    },
  };
})();
