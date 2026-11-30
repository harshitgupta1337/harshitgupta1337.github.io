# Heard, Mama

A free, static site for pregnant and postpartum mothers and their families. No accounts, no backend,
no data collection.

The site has four tabs, each with its own link (hash routes, so the back button works):

| Tab | URL | What's on it |
|---|---|---|
| Home | `#/home` (default) | Welcome, what Heard, Mama is, vision, origin story, a featured quote, contact |
| WhatsApp Community | `#/community` | The WhatsApp groups with Join buttons, and testimonials |
| Search Your Care | `#/search` | Answer "Who are you?" and "What are you looking for?", enter a ZIP, then narrow by insurance, sliding scale, free consultation, rating, price level and language; sort by distance, rating, reviews or price; read reviews and price lists on each card; and compare up to 4 providers side by side |
| Upcoming | `#/upcoming` | Coming-soon features: the Prenatal & Postpartum Care Planner, with an interest survey |

## Edit the page text and links

All copy and links for Home, WhatsApp Community, Upcoming and the "Get in touch!" box on Search Your Care live in
`data/site-content.json`. No code changes are needed.

- Anything containing `TODO` is a placeholder. It shows on the site with a dashed outline until you replace it.
- `links.feedbackUrl` is the target for "Share your experience" under provider reviews (Search Your Care).
  `links.contactUrl` is the target for "Contact us" (Home). Each one is a form link (`https://...`) or `mailto:`.
- `links.plannerSurveyUrl` is the interest survey on the Upcoming tab. Make the form in Google Forms (or Tally,
  Microsoft Forms, ...) and paste its link. With `"embed": true` (in `upcoming.items[].survey`) visitors get an
  "Answer it here" button that loads the form into the page only when clicked, plus an "Open in a new tab" link;
  with `"embed": false` it's just a link. For Google Forms use the full `docs.google.com/forms/.../viewform` link
  (not a `forms.gle` short link) so it can be shown inside the page.
- Each WhatsApp group has `name`, `description` and `inviteUrl`. Testimonials have `quote`, `name` and an optional `context`.
- Set `"sample": false` (or delete it) once a group, testimonial or the quote is real. That removes its "Placeholder" tag.
- A link field still set to `TODO` shows a greyed "Link coming soon" label instead of a button.
- `npm run build:data` checks every `...Url` field (it must be `https://`, `mailto:` or a TODO) and lists the
  placeholders you still have to fill in.

## Run it locally

```bash
npm install            # only needed for the data build step
npm run build:data     # validates providers + regenerates data/providers.json and data/zips.json
npm run serve          # http://localhost:8080
```

Opening `index.html` directly from disk won't work: the page loads its data with `fetch`, which needs http.

## Host it

It's plain files. Publish the folder (without `node_modules/`, `tools/`, `package*.json`) on any static host:
GitHub Pages, Cloudflare Pages, Netlify, S3. The site loads nothing from third parties except the map
background tiles (see "Map tiles").

## Add or change providers

1. Edit `data/providers.src.json` (one object per provider; see fields below).
2. Run `npm run build:data`. It validates every record (unknown services, missing coordinates, non-https
   websites, bad dates) and expands `homeVisit.radiusMiles` into the list of ZIPs the provider serves.
3. Commit and deploy.

| Field | Notes |
|---|---|
| `id`, `name`, `blurb` | `id` must be unique and stable. |
| `services` | One or more ids from `data/services.json`. |
| `modes` | Any of `in_person`, `home_visit`, `virtual`. |
| `lat`, `lng`, `area` | Required for `in_person` and `home_visit`. `area` is shown on the card ("Newton, MA"); there is no street address on purpose. |
| `homeVisit` | `{ "radiusMiles": 10 }` or `{ "zips": ["02472", ...] }`. Only providers whose ZIP list contains the visitor's ZIP appear under "Comes to you". |
| `virtual` | `{}` = available everywhere, or `{ "states": ["MA","NH"] }` to restrict by state. |
| `insurance`, `cost`, `credentials`, `languages` | Shown on the card; `insurance` and `languages` drive the filters. |
| `phone`, `website` | `website` must start with `https://`. |
| `lastVerified` | `YYYY-MM-DD`. Older than `staleAfterDays` (config) shows "May be out of date". |
| `sample` | `true` shows a "Sample" tag. Remove it for real providers. |
| `prices` | `[{ "item": "Drop-in class", "amount": 25, "unit": "per class", "service": "yoga" }]` in US dollars. `amount: 0` shows "Free"; add `"upTo": 60` for a range. `service` (optional) lets "Lowest price" sorting and comparison look at the services the visitor picked. |
| `reviews` | `[{ "rating": 5, "text": "...", "author": "Priya S.", "date": "2026-09" }]`. The star rating and review count are worked out from these at build time, so they always match the reviews shown. Add only reviews people sent you with permission to publish (for example via the feedback form or the WhatsApp community). |
| `slidingScale`, `freeConsult` | `true`/`false`; drive the "Sliding scale" and "Free consultation" filters. If left out they're taken from `cost` ("Sliding scale", "Free consult"). |
| `cost` | `Free`, `$`, `$$` or `$$$` sets the price level used by the "Any price / $ or less / $$ or less" filter. Sliding-scale providers pass every price level. |

To change services, categories or the stage bundles ("Expecting", "Newborn", ...), edit `data/services.json`.

## Map tiles (privacy and cost)

`js/config.js` points at OpenStreetMap's public tile server, which is fine for a prototype. Tile requests
reveal the visitor's IP address and the area they're viewing to the tile host. Before real traffic, move to a
provider with a free tier or host tiles yourself, then change `tileUrl` and `attribution`.

Everything else is self-hosted: Leaflet, the fonts (Jost, Cormorant Garamond), and the ZIP-to-coordinates table
(`data/zips.json`, built from the `zipcodes` npm package), so a ZIP is never sent to a geocoding service.
"Use my location" uses the browser's own geolocation; the coordinates stay in the page.

**Known limitation:** `data/zips.json` comes from a general ZIP list, which includes PO-box-only and unique ZIPs.
"Use my location" picks the nearest ZIP centroid, so it can land on one of those (for example 02239 in Boston).
For production, swap in Census ZCTA centroids (which exclude PO-box-only ZIPs) using the same
`{ "ZIP": [lat, lng, "ST"] }` shape.

## Theme

Colors and type follow viksityoga.com: deep forest greens, warm cream, terracotta accents, Cormorant Garamond
headings and Jost body text. Buttons use the darker terracotta (#A35A3C) so cream text meets contrast guidelines.

## Layout of the repo

```
index.html          the one page: header nav, support bar, and a <section class="view"> per tab
css/styles.css      theme + layout
js/site.js          tab routing (#/home, #/community, #/search, #/upcoming) + renders data/site-content.json
js/app.js           the search + map (starts the first time the Search tab opens)
js/config.js        map start view, tile provider, staleness window
js/vendor/          Leaflet 1.9.4 (BSD-2)
fonts/              Jost + Cormorant Garamond (OFL), self-hosted
data/               site-content.json + services.json + providers.src.json (you edit),
                    providers.json + zips.json (generated)
tools/              build-data.mjs (validate + build, also checks site-content.json links),
                    seed-sample-data.mjs (one-off sample data)
```
