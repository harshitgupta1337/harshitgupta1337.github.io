/* Heard, Mama — top-level tabs (hash routes) and the content pages.
   Routes: #/home (default), #/community, #/search, #/upcoming.
   Page copy comes from data/site-content.json so it can be edited without touching code. */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const SITE = 'Heard, Mama';
  const ROUTES = {
    home: 'Care for mama, baby & family near you',
    community: 'WhatsApp Community',
    search: 'Search Your Care',
    upcoming: 'Upcoming',
  };

  function h(tag, props, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false || kid === '') continue;
      n.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return n;
  }

  const CHAT_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.8 7L4 20.5l1.5-4.9A8 8 0 1 1 21 12z"/></svg>';
  const icon = (svg) => { const s = document.createElement('span'); s.className = 'icon'; s.innerHTML = svg; return s; };

  // replaceChildren() would print a skipped (null) section as the text "null", so drop empties first.
  const fill = (sel, ...kids) => $(sel).replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== ''));

  /* ---------- content helpers ---------- */
  const isTodo = (s) => typeof s === 'string' && /\bTODO\b/.test(s);
  const isLink = (s) => typeof s === 'string' && /^(https:\/\/|mailto:)/.test(s);
  // Text node, or an outlined span when the text is still a placeholder.
  const t = (s) => (isTodo(s) ? h('span', { class: 'todo' }, s) : s);
  const paras = (list, cls) => (Array.isArray(list) ? list : [list || '']).filter(Boolean).map((s) => h('p', { class: cls }, t(s)));
  const placeholderTag = (item) => (item && item.sample ? h('span', { class: 'sample-tag' }, 'Placeholder') : null);

  // A button-styled link, or a clearly-not-a-link label if the target hasn't been filled in yet.
  function cta(url, label, cls = 'btn btn-primary') {
    if (isLink(url)) {
      const external = url.startsWith('https://');
      return h('a', { class: cls, href: url, target: external ? '_blank' : null, rel: external ? 'noopener noreferrer' : null },
        label, external ? h('span', { class: 'visually-hidden' }, ' (opens in a new tab)') : null);
    }
    return h('span', { class: 'btn btn-disabled', title: 'Link not set yet in data/site-content.json' }, 'Link coming soon');
  }

  function pageHead(c) {
    return h('header', { class: 'page-head' },
      c.eyebrow ? h('p', { class: 'eyebrow' }, c.eyebrow) : null,
      h('h1', {}, t(c.title)),
      c.intro ? paras(c.intro, 'lede') : null);
  }
  const section = (id, heading, ...kids) =>
    h('section', { class: 'page-section', 'aria-labelledby': id }, h('h2', { id }, t(heading)), ...kids);

  /* ---------- pages ---------- */
  function renderHome(c, links) {
    const q = c.quote || {};
    const cite = [q.attribution, q.source].filter(Boolean);
    fill('#home-root', 
      h('header', { class: 'page-head hero' },
        c.eyebrow ? h('p', { class: 'eyebrow' }, c.eyebrow) : null,
        h('h1', {}, t(c.title)),
        paras(c.welcome, 'lede'),
        h('div', { class: 'cta-row' }, (c.ctas || []).map((x, i) => {
          const cls = 'btn ' + (i === 0 ? 'btn-primary' : 'btn-outline');
          return x.link ? cta(links[x.link], x.label, cls) : h('a', { class: cls, href: '#/' + x.route }, x.label);
        }))),

      section('home-about', c.about.heading, paras(c.about.body),
        c.about.bullets && c.about.bullets.length
          ? [c.about.listHeading ? h('h3', { class: 'list-heading' }, t(c.about.listHeading)) : null,
             h('ul', { class: 'checklist' }, c.about.bullets.map((x) => h('li', {}, t(x))))]
          : null,
        paras(c.about.after)),
      section('home-vision', c.vision.heading, paras(c.vision.body)),
      section('home-origin', c.origin.heading, paras(c.origin.body),
        c.origin.milestones && c.origin.milestones.length
          ? h('ol', { class: 'timeline' }, c.origin.milestones.map((m) =>
              h('li', {}, h('span', { class: 'when' }, t(m.when)), h('span', {}, t(m.text)))))
          : null),

      h('figure', { class: 'pull-quote' + (q.sample ? ' is-sample' : '') },
        placeholderTag(q),
        h('blockquote', {}, h('p', {}, t(q.text))),
        cite.length ? h('figcaption', {}, '— ', cite.map((s, i) => [i ? ', ' : '', i ? h('cite', {}, t(s)) : t(s)])) : null),

      section('home-contact', c.contact.heading, paras(c.contact.body),
        c.contact.name || c.contact.email || c.contact.phone
          ? h('p', { class: 'contact-card' },
              [c.contact.name ? h('strong', {}, t(c.contact.name)) : null,
               c.contact.email ? t(c.contact.email) : null,
               c.contact.phone ? h('a', { href: 'tel:' + c.contact.phone.replace(/[^\d+]/g, '') }, c.contact.phone) : null]
                .filter(Boolean).flatMap((x, i) => (i ? [h('br'), x] : [x])))
          : null,
        h('div', { class: 'cta-row' }, cta(links.contactUrl, c.contact.linkLabel))));
  }

  function renderCommunity(c, links) {
    const tm = c.testimonials || { items: [] };
    const joinLabel = c.joinLabel || 'Join';
    const groupCard = (g) =>
      h('li', { class: 'card group' },
        g.approval || g.sample
          ? h('p', { class: 'group-flags' },
              g.approval ? h('span', { class: 'approval-tag' }, c.approvalLabel || 'Admin approval') : null,
              placeholderTag(g))
          : null,
        h('h4', {}, t(g.name)),
        g.tagline || g.description
          ? h('p', { class: 'blurb' }, g.tagline ? [h('strong', {}, t(g.tagline)), ' '] : null, t(g.description || ''))
          : null,
        // Only groups with their own invite link get a Join button; the rest are joined through the community.
        'inviteUrl' in g
          ? h('div', { class: 'group-action' }, (() => {
              const btn = cta(g.inviteUrl, joinLabel);
              if (btn.tagName === 'A') btn.setAttribute('aria-label', `${joinLabel} ${g.name} on WhatsApp (opens in a new tab)`);
              return btn;
            })())
          : null);

    fill('#community-root', 
      pageHead(c),
      c.joinCommunity ? h('div', { class: 'cta-row' }, cta(links.communityUrl, c.joinCommunity.label)) : null,
      c.botNote ? h('p', { class: 'note' }, icon(CHAT_ICON), h('span', {}, t(c.botNote))) : null,

      section('community-groups', c.groupsHeading,
        paras(c.groupsIntro),
        (c.groupSections || []).map((sec, i) => h('section', { class: 'group-section', 'aria-labelledby': 'group-sec-' + i },
          h('h3', { id: 'group-sec-' + i }, t(sec.heading)),
          h('ul', { class: 'group-list' }, (sec.groups || []).map(groupCard)))),
        c.groups && c.groups.length ? h('ul', { class: 'group-list' }, c.groups.map(groupCard)) : null,
        c.privacyNote ? h('p', { class: 'fine' }, c.privacyNote) : null),

      (tm.items || []).length
        ? section('community-testimonials', tm.heading,
            h('ul', { class: 'testimonials' }, tm.items.map((x) =>
              h('li', { class: 'card testimonial' },
                placeholderTag(x),
                h('figure', {},
                  h('blockquote', {}, h('p', {}, t(x.quote))),
                  h('figcaption', {}, '— ', h('strong', {}, t(x.name)), x.context ? [h('br'), h('span', {}, t(x.context))] : null))))))
        : null);
  }

  function renderUpcoming(c, links) {
    fill('#upcoming-root', 
      pageHead(c),
      ...(c.items || []).map((it, i) =>
        h('article', { class: 'soon', 'aria-labelledby': 'soon-' + i },
          h('div', { class: 'soon-top' },
            h('span', { class: 'soon-badge' }, it.badge || 'Coming soon'),
            it.status ? h('span', { class: 'soon-status' }, it.status) : null),
          h('h2', { id: 'soon-' + i }, t(it.name)),
          paras(it.body),
          it.steps && it.steps.length
            ? [it.stepsHeading ? h('h3', { class: 'list-heading' }, t(it.stepsHeading)) : null,
               h('ol', { class: 'steps' }, it.steps.map((st) => h('li', {}, h('strong', {}, t(st.title)), h('span', {}, t(st.text)))))]
            : null,
          it.survey ? survey(it.survey, links.plannerSurveyUrl, 'survey-' + i) : null,
          it.ctaLabel ? h('div', { class: 'cta-row' }, cta(links.feedbackUrl, it.ctaLabel, 'btn btn-outline')) : null)));
  }

  // Interest survey. The form lives on an outside form service (Google Forms, Tally, ...), so nothing
  // loads from it until the visitor asks: either a link that opens it in a new tab, or (embed: true)
  // a button that loads it into the page.
  function survey(sv, url, id) {
    const box = h('section', { class: 'survey', 'aria-labelledby': id },
      h('h3', { id }, t(sv.heading)),
      paras(sv.body));
    const row = h('div', { class: 'cta-row' });
    if (sv.embed && isLink(url) && url.startsWith('https://')) {
      let src = url;
      // Google Forms only allows being shown inside another page with embedded=true.
      if (/^https:\/\/docs\.google\.com\/forms\//.test(src) && !/[?&]embedded=true/.test(src)) src += (src.includes('?') ? '&' : '?') + 'embedded=true';
      row.append(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => {
        const frame = h('iframe', { src, title: sv.heading, class: 'survey-frame', loading: 'lazy' });
        row.replaceWith(frame,
          h('p', { class: 'fine' }, 'Trouble seeing the form? ', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, 'Open it in a new tab')));
        frame.focus();
      } }, sv.embedLabel || 'Answer it here'),
      cta(url, 'Open in a new tab', 'btn btn-outline'));
    } else {
      row.append(cta(url, sv.linkLabel || 'Take the survey'));
    }
    box.append(row);
    if (sv.note) box.append(h('p', { class: 'fine' }, sv.note));
    return box;
  }

  function renderSearchIntro(c) {
    fill('#search-intro', paras(c, 'lede why'));
  }



  async function loadContent() {
    try {
      const r = await fetch('data/site-content.json');
      if (!r.ok) throw new Error(r.status);
      const c = await r.json();
      const links = c.links || {};
      renderHome(c.home, links);
      renderCommunity(c.community, links);
      renderUpcoming(c.upcoming, links);
      window.HeardMamaLinks = links;   // read by js/app.js (e.g. "Share your experience" under reviews)
      renderSearchIntro(c.search.intro);
    } catch (e) {
      const msg = () => h('div', { class: 'notice warn' }, h('p', {},
        'We couldn’t load this page’s content. If you opened this file straight from your computer, serve the folder over http instead (for example: npm run serve).'));
      ['#home-root', '#community-root', '#upcoming-root'].forEach((s) => $(s).replaceChildren(h('h1', {}, ROUTES[s.slice(1, -5)] || SITE), msg()));
    }
  }

  /* ---------- routing ---------- */
  let current = null;
  const routeFromHash = () => { const m = location.hash.match(/^#\/([\w-]+)$/); return m && ROUTES[m[1]] ? m[1] : null; };

  function show(route, { focus }) {
    if (route === current) return;
    current = route;
    document.body.dataset.route = route;
    document.querySelectorAll('.view').forEach((v) => { v.hidden = v.dataset.view !== route; });
    document.querySelectorAll('.nav a[data-route]').forEach((a) => {
      if (a.dataset.route === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    // On phones the nav scrolls sideways; bring the active tab into view. (Adjust the strip's own scroll
    // rather than calling scrollIntoView, which would also move the browser's Tab starting point.)
    const active = $('.nav a[aria-current]'), strip = $('.nav');
    if (active && strip.scrollWidth > strip.clientWidth) {
      const a = active.getBoundingClientRect(), s = strip.getBoundingClientRect();
      if (a.left < s.left || a.right > s.right) strip.scrollLeft += a.left - s.left - 16;
    }
    document.title = route === 'home' ? `${SITE} · ${ROUTES.home}` : `${ROUTES[route]} · ${SITE}`;

    const view = $(`.view[data-view="${route}"]`);
    if (view.classList.contains('page')) view.scrollTop = 0;
    if (route === 'search' && window.HeardMamaSearch) window.HeardMamaSearch.activate();
    if (focus) {
      // Move focus to the new page's heading so screen readers announce the change.
      const target = view.querySelector('h1') || view;
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }
  }

  // Other in-page hashes (e.g. #main) are not routes; they leave the current tab alone.
  window.addEventListener('hashchange', () => { const r = routeFromHash(); if (r) show(r, { focus: true }); });

  $('#skip').addEventListener('click', (e) => {
    e.preventDefault();
    const view = $(`.view[data-view="${current}"]`);
    const target = view.querySelector('h1') || $('#main');
    target.setAttribute('tabindex', '-1');
    target.focus();
  });

  loadContent();
  show(routeFromHash() || 'home', { focus: false });
})();
