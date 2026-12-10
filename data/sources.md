# Sources

Every unit cost, threshold or statistic used by ButterflyNAV is listed here with its source, or with the label
"placeholder: unsourced". A source is only listed once someone on the team has read it. See also
docs/OPEN_QUESTIONS.md.

## Map data

| Data | Source | Read |
|---|---|---|
| Paths, crossings, steps and their tags | OpenStreetMap via the Overpass API, © OpenStreetMap contributors, ODbL-1.0. Extract timestamp in `data/sites/<site>/graph.json` | 2026-12-10 |
| Tag meanings (kerb, tactile_paving, crossing, crossing:signals, traffic_signals:sound, incline, smoothness, wheelchair, highway=steps, width, surface, sidewalk) | OpenStreetMap wiki pages for each key | 2026-12-10 |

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
| Walking speed for ButterflyNAV time estimates | 1.0 m/s | placeholder: unsourced (`src/core/directions.ts`); chosen slow on purpose, not measured for wheelchair users or blind or low-vision people |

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
