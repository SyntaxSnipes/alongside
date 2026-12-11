# Alongside

A prototype decision aid for step-free and blind / low-vision travel on a university campus, built for the
WFEO World Engineering Day Hackathon 2027 (Challenge 1: Inclusive Mobility). The pilot site is the American
University of Sharjah.

**Alongside is a decision aid, not a guide for travelling alone.** Routes come from OpenStreetMap data and a partial
desk audit; parts marked "unknown" may hold barriers nobody has recorded.

## What it does

- **Owner dashboard** (`#/owner`): barriers found, trips blocked for wheelchair users and for blind or low-vision
  people (with an optimistic / pessimistic range), audit coverage, and a ranked plan of fixes within a budget.
- **Find a route** (`#/nav`): turn-by-turn steps for one person's group, each labelled verified, estimated or unknown,
  with a map. Step-by-step mode, live navigation with GPS (or a SIMULATED walk for demonstrations), automatic
  rerouting, read aloud, and "Blocked here" to avoid a path on that device.
- **Field audit** (`#/audit`): record barriers and checked stretches, export them as CSV.

Everything works offline after the first visit. The one optional online extra is satellite imagery behind the route
map (Esri World Imagery), offered only when the build has an API key.

## Run it

Needs Node 24 (`.nvmrc`).

```bash
nvm use
npm ci
npm run dev          # development server
npm run build        # type check and production build (offline-capable)
npm run preview      # serve the build
```

Checks: `npm test` (unit tests), `npm run e2e` (Playwright, including axe accessibility checks), `npm run contrast`
(WCAG colour contrast of every colour pair). Site figures: `npm run build-pack -- --site aus`, then
`npm run metrics -- --site aus`.

Optional satellite imagery: copy `.env.example` to `.env.local` and set `VITE_ESRI_KEY`. The key ends up in the
built JavaScript, so restrict it to the app's address in the Esri dashboard.

## Data and honesty

- Path data © OpenStreetMap contributors, ODbL (`data/OSM-ATTRIBUTION.md`).
- The bundled sample campus is invented and labelled SIMULATED wherever it appears.
- Every threshold and cost has a source or is labelled "placeholder: unsourced" in `data/sources.md`.
- The interactive map uses MapLibre GL JS (© MapLibre contributors, BSD-3-Clause), bundled with the app.
  It loads no map tiles: the paths come from the site pack. Satellite imagery is the one optional online extra.

## Documents

- `docs/METHOD.md`: how routes, confidence labels and figures are worked out.
- `docs/DECISIONS.md`: design decisions, with the alternatives rejected.
- `docs/OPEN_QUESTIONS.md`: what is not verified yet.
- `docs/AUDIT_GUIDE.md`: how to run the audit.
