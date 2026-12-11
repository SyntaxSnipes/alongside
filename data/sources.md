# Sources

Every unit cost, threshold or statistic used by Alongside is listed here with its source, or with the label
"placeholder: unsourced". A source is only listed once someone on the team has read it. See also
docs/OPEN_QUESTIONS.md.

## Map data

| Data | Source | Read |
|---|---|---|
| Paths, crossings, steps and their tags | OpenStreetMap via the Overpass API, © OpenStreetMap contributors, ODbL-1.0. Extract timestamp in `data/sites/<site>/graph.json` | 2026-12-10 |
| Tag meanings (kerb, tactile_paving, crossing, crossing:signals, traffic_signals:sound, incline, smoothness, wheelchair, highway=steps, width, surface, sidewalk) | OpenStreetMap wiki pages for each key | 2026-12-10 |

## Place names (AUS)

| Data | Source | Read |
|---|---|---|
| Official building names and numbers (1 Main Building Auditorium to 12 Engineering Sciences Building; Library, Food Court, Health Center, Student Center, Mosque, Sport Complex, gates) | Official AUS campus map, `aus_aerial_shot_r4.pdf` (an oblique aerial drawing with a numbered legend), supplied by the team on 2026-12-11. Used **for names only**; it is not to scale and is not kept in the repository. Every coordinate still comes from OpenStreetMap: each numbered building was matched to its OSM outline by the map's layout (see `compiledFrom.names` and each place's `source` in `data/sites/aus/places.json`) | 2026-12-11 |

## Satellite imagery (optional, online only)

| Data | Source | Read |
|---|---|---|
| Esri World Imagery tiles, `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=<VITE_ESRI_KEY>` (the host answers "Token Required." without a key; no Esri page read documents this template for API keys, see docs/OPEN_QUESTIONS.md). Esri's API key page says browser keys are visible to users and recommends referrer restrictions. Esri's Basemap Styles page gives 2 million free basemap tiles a month, then $0.15 per 1,000 | Credit shown on the map: "Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community" (the service's own copyright text). The service's item page says it is licensed under the Esri Master License Agreement and "is not intended to be used to export tiles for offline". The agreement itself has **not** been read (docs/OPEN_QUESTIONS.md) | 2026-12-11 |

## Thresholds (`data/profiles.json`)

| Threshold | Value | Source |
|---|---|---|
| Maximum ramp gradient | 8.33 % | placeholder: unsourced (common reference value, not verified) |
| Block gradient | 12 % | placeholder: unsourced |
| Minimum clear width | 90 cm | placeholder: unsourced (common reference value, not verified) |
| Detour ratio | 1.5 | placeholder: unsourced (reference prototype) |
| A fix "helps" a group: cost drop on a passable trip | 10 % | placeholder: unsourced |
| Penalty levels | 25 / 75 / 200 m; ×1.25 / ×2 / ×3 | placeholder: unsourced |
| Unknown-segment penalty | low | placeholder: unsourced |
| Maximum snap distance | 25 m | placeholder: unsourced (`src/core/audit-config.ts`) |
| Duplicate radius | 10 m | placeholder: unsourced (`src/core/audit-config.ts`) |
| Walking speed for route time estimates | 1.0 m/s | placeholder: unsourced (`src/core/directions.ts`); chosen slow on purpose, not measured for wheelchair users or blind or low-vision people |
| Live navigation: off the route | more than 20 m from the route line on 2 fixes in a row | placeholder: unsourced (`src/core/live-nav.ts`; the team asked for about 20 m) |
| Live navigation: fixes ignored as too inaccurate | accuracy worse than 30 m | placeholder: unsourced (`src/core/live-nav.ts`) |
| Live navigation: a step counts as reached | 8 m before its start | placeholder: unsourced (`src/core/live-nav.ts`) |
| Live navigation: arrived | within 10 m of the end | placeholder: unsourced (`src/core/live-nav.ts`) |
| Live navigation: furthest a fix can pull progress back | 30 m | placeholder: unsourced (`src/core/live-nav.ts`) |
| Live navigation: shortest time between automatic reroutes | 10 s | placeholder: unsourced (`src/core/live-nav.ts`) |
| Live navigation: next instruction announced ahead | 20 m | placeholder: unsourced (`src/core/live-nav.ts`) |

## Unit costs (`data/unit-costs.json`, AED)

| Key | Cost | Source |
|---|---|---|
| dropped_kerb | 6,000 each | placeholder: unsourced (reference prototype: "placeholders, not quotes") |
| ramp | 45,000 each | placeholder: unsourced (reference prototype) |
| resurface | 15,000 each | placeholder: unsourced (reference prototype) |
| regrade | 60,000 each | placeholder: unsourced (reference prototype) |
| raised_crossing | 25,000 each | placeholder: unsourced (reference prototype) |
| relocate_obstruction | 2,000 each | placeholder: unsourced (reference prototype) |
| tactile_paving | none | needs a cost |
| audible_signal | none | needs a cost |
| head_height_fix | none | needs a cost |
| shoreline_guide | none (per m) | needs a cost |
| other_fix | none | needs a cost |
