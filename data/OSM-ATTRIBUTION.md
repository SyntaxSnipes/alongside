# OpenStreetMap data in this repository

Files in `data/raw/` and the `graph.json`, `coverage.json` and `osm-pois.json` files in `data/sites/*/`
contain or are derived from OpenStreetMap data.

**© OpenStreetMap contributors.** Available under the Open Database Licence (ODbL) 1.0:
https://www.openstreetmap.org/copyright

Any database derived from these files and shared publicly must also be offered under the ODbL. The ButterflyNAV
app shows "© OpenStreetMap contributors" on every page.

Each raw download has a `.meta.json` file (bounding box, site name, time fetched) and a `.overpassql` file (the
exact query), so the import can be repeated offline with `npm run import-osm -- --from-raw <file>`.
