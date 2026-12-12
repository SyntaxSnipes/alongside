# Decision log

Short entries: date, decision, why, alternatives rejected.

## 2026-12-10 · M0 setup

**Package versions (checked on the npm registry on 2026-12-10, pinned exactly).**
react / react-dom 19.3.1, vite 8.4.2, @vitejs/plugin-react 6.3.1, vite-plugin-pwa 2.0.0 (Workbox 7.4.1),
typescript 6.0.3, zod 4.6.7, idb 8.0.4, @fontsource/atkinson-hyperlegible 5.3.1, tsx 4.23.15,
vitest 5.1.2, @playwright/test 1.65.2, @axe-core/playwright 4.14.1.
Changes from what the build prompt assumed: Vite is now on major 8 and Vitest on major 5, and both
need a newer Node (next entry).

**Node 24 LTS, pinned in `.nvmrc`.** Vite 8 needs Node ≥ 20.19; Vitest 5 and @axe-core/playwright need ≥ 22.12.
The machine had 20.18. Rejected: older Vite/Vitest majors (would work on Node 20, but we'd be starting on
outdated tools); Node 26 (newer LTS, but 24 has had more time in use).

**TypeScript 6.0.3, not 7.0.2.** 7.0 is the new native compiler and was only weeks old. typescript-eslint
(8.75) supports TypeScript only up to 6.0. 6.0 is the low-risk choice under a 2-day deadline.

**No ESLint for now.** typescript-eslint doesn't support TS 7, and eslint-plugin-jsx-a11y doesn't support ESLint 10.
Strict TypeScript, unit tests and axe checks cover the important ground. Can be added later if time allows.

**Hash routes (`#/owner`, `#/nav`, `#/audit`) with no router library.** Three routes don't justify a dependency.
Hash routes need no server rewrites, so the build works from any static host or folder and offline.
Rejected: react-router 8 (needs Node ≥ 22.22, and is far more than we need).

**Relative base (`base: './'`).** The built app runs from any path, which supports the
"another site can reuse this" claim.

**Service worker update mode `prompt`, not `autoUpdate`.** An automatic reload during a field audit would
interrupt the auditor. The shell will offer a "new version ready" button instead (M0 item 3).

**Core purity is checked by tools, not just by convention.** `tsconfig.core.json` compiles `src/core` with no DOM
library and no ambient types, and `tests/core/purity.test.ts` fails if core imports anything other than relative
files or `zod`. Both checks were tested with a deliberately bad file.

**Five tsconfigs.** Base options plus one per environment: core (pure), app (DOM), node (config, scripts, unit tests),
e2e (Playwright: Node runner plus browser callbacks). `tsconfig.json` is only for the editor.

**Font: Atkinson Hyperlegible (original), self-hosted via @fontsource, OFL-1.1.** Same family as the reference
prototype. Rejected: "Atkinson Hyperlegible Next" (looks different from the reference; no need to change);
Google Fonts (breaks offline, sends requests outside the app). The e2e test checks that no request leaves localhost.

**Dark mode via a `prefers-color-scheme` media query, not CSS `light-dark()`.** The reference used `light-dark()`,
which older phone browsers don't support.

**Schema and plan decisions approved on 2026-12-10** (detailed schemas in the M0 proposal; implemented in M1/M2):
- Edge ids are stable (`osm:w<way>:n<a>-n<b>`, `man:<id>`) so audit records survive a re-import; if an id
  disappears, `build-pack` re-snaps the record from its stored latitude and longitude and reports it.
- `containsSimulatedData`, audit coverage and per-profile confidence are computed on load and never read from
  the file, so a hand-edited pack can't claim "no simulated data".
- Every pack and audit export has a `siteId`; audits are stored per site; importing an audit for a different site
  is refused. This keeps the simulated sample from mixing with the real pilot.
- Confidence: "estimated" means *at least one* relevant fact is known (from tags or a partial check), not
  *all*. With "all", nearly every segment would be "unknown" before the audit.
- Missing campus paths are added with `manual-edges.geojson`, merged by `build-pack`, rather than an in-app
  edge editor (no UI work; geojson.io or JOSM can produce the file). The editor becomes a stretch goal.
- Order change: confirm the campus boundary and run the OSM import right after M0, before the `/audit` form, so
  auditors snap to the real network. `templates/audit.csv` lets the paper audit start regardless.
- Cut order if time runs short: speech → ranking Web Worker → audit photos → install icons and polish →
  brute-force ranking test limited to about 8 fixes.

## 2026-12-10 · M0 item 3: offline shell

**Focus moves to the new page's `<h1>` on every route change, and the title updates.** In a single-page app a hash
change is silent to screen readers; moving focus to the heading makes the new page get announced. Not done on first
load, where the browser's own page-load announcement applies. Rejected: an aria-live "navigated to…" message (can
be read twice alongside the focus change).

**The skip link moves focus with script instead of following `href="#main"`.** With hash routes, following the
link would change the hash to `#main` and show "Page not found". The `href` stays for semantics.

**Focus ring is yellow with a dark outer ring, not yellow alone as in the reference.** Measured: yellow is 1.55:1
on white (fails the 3:1 for focus indicators); the dark ring is 17.73:1 on white, yellow is 5.60:1 on the blue
header and 12.05:1 on the dark background. Either ring alone fails somewhere; together, one always passes.

**OSM attribution is in the footer of every page**, not only on map views. Simplest way to never miss a page
where OSM data appears; costs one line.

**Service worker states shown to the user:** "ready to work offline" after the first install, and "new version
ready" with Reload now / Later. In prompt mode the service worker does not control the page on the very first
visit, only from the next load, so the offline test waits for it to be ready and then reloads.

**Offline test has a control.** Run once by hand with service workers blocked: the offline reload fails with
`net::ERR_INTERNET_DISCONNECTED`. So the passing test really depends on the service worker cache.

**Axe runs on every route in both light and dark mode** (WCAG 2.0/2.1/2.2 A and AA tags).

## 2026-12-10 · Pilot area and OSM import (M2 item 1, pulled forward)

**Pilot bounding box 25.3027, 55.4832, 25.3193, 55.5007 (S, W, N, E)**, confirmed by the builder. It is the AUS campus
polygon (OSM way 205717627, found with one Nominatim lookup) plus ~150 m on each side. The polygon is also tagged
`barrier=fence`, so the margin takes in the roads outside each gate.

**OSM wiki pages read on 2026-12-10 for the tag mapping:** Key:kerb, Key:tactile_paving, Key:crossing,
Key:crossing:signals, Key:traffic_signals:sound, Key:incline, Key:smoothness, Key:wheelchair, Tag:highway=steps,
Key:width, Key:surface, Key:sidewalk, Key:access, Key:foot (its value list did not load; values taken from Key:access).

**The import records facts only; barriers are derived later** (`deriveOsmBarriers`, in build-pack). Some barriers
depend on thresholds in config, so changing a threshold must not need a re-import. Rejected: making barriers in
the import, as the build prompt suggested.

**Fragments are reported by the import, dropped by build-pack.** A fragment may be joined by a hand-added path.

**Schema changes forced by the wiki:** kerb moved to `Node.attrs` (kerbs and crossings are tagged on nodes);
crossing is `{kind, signals?, markings?}` because `crossing=traffic_signals|uncontrolled|marked|unmarked|zebra` are
deprecated in favour of `crossing:signals` and `crossing:markings` (both read, current tags win); audible signal is
`yes|no|locate|walk` (`locate` only helps find the pole); tactile paving adds `partial|contrasted|primitive`;
new edge attributes `wheelchair`, `ramp`, `rampWheelchair`, `handrail`, `stepCount`.

**Walkability:** `foot=*` overrides `access=*`. Excluded: `foot=no|use_sidepath`, `access=no|use_sidepath` without
foot, roads whose sidewalks are all mapped separately (else they'd be counted twice), and primary/secondary/trunk
roads with no sidewalk and no foot access. **Kept: `access=private|permissive|customers|destination`.** A campus is
private land and its students and staff are the intended users. Every exclusion is counted in the report.

**`ramp=separate` on steps is read as "these steps have no ramp"**: the ramp is its own way in the graph, so routing
finds it and the steps themselves stay a barrier.

**Unreadable values are counted, never guessed.** For example `incline=yes` (a documented tagging mistake) and `width=0,6`
(decimal comma) appear in the report. `width=2km` (missing space) is accepted, because its meaning is unambiguous.

**Projection error measured, not assumed:** across the pilot box, local-metre distances differ from haversine by at
most 0.121 m (0.0069%) (`tests/core/geo.test.ts`).

**Overpass etiquette:** one request per import, identifying User-Agent, raw response saved so later runs are offline,
no automatic retries. On 2026-12-10 the first attempt and a retry after 90 s both got HTTP 502 ("at capacity", the server asks for
backoff); with the builder's OK, a further retry after 3 min succeeded (OSM data as of 2026-12-10T13:56:51Z).

**Indoor ways are out of scope for the pilot** (builder's decision, 2026-12-10). Excluded: `highway=corridor` and
any way with `indoor` other than `no` (reason `indoor_out_of_scope`). The AUS import had 81 such ways (one building's
floors 0–2), and none of them connected to the outdoor network. Routes end at building entrances; indoor routing
is a roadmap item.

**Quoted coverage uses the "campus network"**: edges in the largest connected network whose midpoint (average of
the two end nodes) lies inside the bbox. The whole import also counts the tails of roads that run past the bbox and
disconnected outside fragments, which would overstate the campus (111.8 km vs 80.5 km). Both views are in
`coverage.json`; the zero counts hold in both.

## 2026-12-10 · M1 item 1: audit template and barrier types

**Auditors record observations and measurements, not judgements.** For example "gradient 9%", not "too steep".
Thresholds and per-group effects are applied later from config, so correcting a threshold never needs a re-walk,
and auditors need no knowledge of standards.

**One CSV format (22 columns) for paper, spreadsheet and app exports.** `edge_id` is left blank on paper and filled
by the app. The template is the header row only, so example rows cannot leak into real data. Examples live in
`docs/AUDIT_GUIDE.md` with IDs starting `EX-`. Separate measurement columns rather than one generic `measure`
column: harder to fill in wrongly.

**"Checked" rows are a from → to stretch**; build-pack marks the shortest path between the two snapped ends.
Auditors record one row per straight stretch so the shortest path matches the walked one.

**Gradient by spirit level:** hold a 1 m level horizontal with one end on the slope; the gap in cm equals the
gradient in % (rise ÷ 100 cm run). Exact by definition (same rise/run as OSM `incline`), apart from measuring error.
Rejected for now: phone inclinometer apps (accuracy unknown).

**Tests keep template, guide and type list in step:** the template header must equal `AUDIT_CSV_COLUMNS`; the guide
must mention every barrier type and aspect; the example rows are parsed and each value is checked against its
column. A first version that only counted columns missed a row with one value too many and one too few; the
stricter check now catches it.

## 2026-12-10 · M1: CSV audit import

**Audit files hold observations, not Barriers** (approved). A CSV row becomes a `BarrierObservation` or
`CheckObservation`: what was seen, where, measured values, who and when. build-pack adds the per-group effect, fix
and cost from config, and resolves checked stretches to edges. `AuditFile` replaces `AuditExport`. Pack-level
`Barrier.observationId` links each barrier back to its CSV row.

**Own CSV parser (`src/core/csv.ts`), not papaparse** (approved). ~60 lines, no dependency, tested on: byte-order
mark, CRLF and CR line ends, quoted commas, line breaks and `""` inside quotes, `;` delimiter (some Excel locales),
Arabic text, and an unclosed quote.

**Blank `verification` is an error, not a default of "verified".** Defaulting would inflate the share of verified
segments, which is the number the uncertainty range rests on. Checked rows must be `verified` (you walked it).

**Rows with errors are left out and listed by file, row, record id and column; nothing is dropped silently.**
Common mistakes get a hint: `kerb` → `kerb_not_dropped`, `14 cm` → `14`, `0,6` → `0.6`, swapped lat/lon.
In the report, a warning repeated on many rows prints three times plus a count, so errors stay visible.

**Merging:** an identical record in two files is kept once; the same `record_id` with different content is left
out with an error naming both files; same-type observations within 10 m are listed as possible duplicates and never
deleted automatically (approved). Files from different sites, or simulated mixed with real, are refused.

**CSV carries what paper can; JSON is the lossless format.** Desk-time `affectsOverride` and the coordinates'
capture method are not CSV columns. Rows imported from CSV get `method: "csv"`. `CheckObservation` keeps
`locationNote` and `notes` apart so CSV → JSON → CSV is lossless (tested).

**Snapping checks every segment (no spatial index).** Measured on the AUS graph: 307 points against 2,712 edges in
about 60 ms. Not worth the complexity of an index.

**Placeholders:** maximum snap distance 25 m, duplicate radius 10 m (`src/core/audit-config.ts`, labelled
"placeholder: unsourced"; see OPEN_QUESTIONS.md).

## 2026-12-10 · M2 item 2: profiles config and barrier effects

**Point barriers add metres; stretch barriers multiply length** (approved; changes the build prompt's
length × multiplier rule). Measured on the AUS graph: median edge 18.1 m, 10th percentile 5.6 m, outdoor steps
4–18 m, edges next to crossings 0.8–1,382 m. Under a multiplier, a "high" ×3 kerb on a 5 m edge adds 10 m and the
same kerb on a 300 m edge adds 600 m: the penalty depended on how the map was split. Penalties are now named levels
(`low`, `medium`, `high`), each with an added distance and a multiplier in `data/profiles.json`. All six numbers are
placeholders. Rejected: node costs only (a stretch of broken paving is not a point), and keeping multipliers.

**Penalty sizes change which trips count as passable**, not only which route is chosen, because passable means
cost ≤ 1.5 × baseline. A test shows a 300 m trip with one point barrier: medium → 375 (passable), high → 500
(blocked). Report results at the low and high ends of the penalty values in the uncertainty range.

**Where barriers attach.** Audit points: the snapped edge and position. Audit stretches: both end edges, marked
unresolved until routing fills in the path between them. OSM kerbs and crossings: the node itself, paid once when
a route arrives there (151 of the 154 AUS crossing points have a footpath meeting them). OSM steps: the middle of
the steps edge. OSM incline and smoothness: the whole edge.

**Measurements refine the matrix, through rules named in the config** (`rule: gradient | clear_width |
handrail_and_tactile`), so the team can see and remove them. Boundaries: a gradient exactly at the maximum ramp
value counts as too steep; a width exactly at the minimum passes. Downhill counts the same as uphill.

**OSM rules create a barrier only from a known fact.** Untagged signals, kerbs or tactile paving create nothing,
so those places stay "unknown" instead of guessed. `ramp=yes` on steps is not enough (it may be a bicycle or pram
channel); only `ramp:wheelchair=yes` removes the steps barrier. Width is not checked on roads (carriageway width).
`traffic_signals:sound=locate` is not treated as "no audible signal". On AUS: 20 barriers (10 steps, 10 crossings
tagged without signals).

**An audit barrier of the same type within 10 m replaces the OSM estimate** (same placeholder radius as duplicates).

**Fixes with no known cost have `costAED: null` ("needs a cost")** and are left out of ranking, rather than given a
made-up number. Six costs are carried over from the reference prototype, still labelled placeholders. A closure has
no capital fix (`fix: null`). Per-metre fixes use the measured length, then the end-to-end distance, else 1 with
`quantityAssumed: true`.

**The per-profile confidence rule moves to the routing item**: it needs checked stretches resolved to edges first.

## 2026-12-10 · M2 item 3: routing and confidence

**Dijkstra with a binary heap and lazy deletion**, over a compact copy of the graph (typed arrays, adjacency in
compressed rows). Walking is undirected; the gradient rule uses the absolute value, so direction does not matter.
Checked against a plain linear-scan Dijkstra on 200 seeded random graphs with random barriers.

**Node costs are paid on arrival; the start node's own cost is not.** A trip starting at a kerb is not charged for it.

**Three unknown-segment modes** (approved): `passable` (headline), `penalty` (×1.25, the route page's "avoid
unknown"), `blocked` (pessimistic end of the range).

**The passable test leaves out the unknown penalty** (decision 1, approved): barrier cost ≤ detour ratio × baseline.
The penalty steers the route towards known paths; it should not on its own make a trip count as blocked. Before the
walk, about 98 % of the AUS campus network is unknown, so counting it would put nearly every route at 1.25× before any
barrier. A floating-point tolerance of 1e-9 m lets exactly 1.5× count as passable.

**Confidence rule** (decision 2, approved): see docs/METHOD.md. `crossing_signal` only applies on crossing edges and
edges touching a crossing point. A profile with nothing relevant on an edge is verified only if the edge was checked.

**Explaining a blocked trip** (decision 3, approved with the builder's change): a second search where each block
costs the total length of the graph plus 1 m (1,040 m + 1 on the toy graph; about 111.8 km + 1 on AUS), instead of a
fixed 10 km. That search measures paths by **length only, without penalties**: a path without repeated nodes is
shorter than the whole graph, so one extra block always costs more than any detour. With penalties included, a
penalised route could cost more than the total length and the guarantee would break. A test shows a 10 km constant
choosing a two-block route on a graph scaled to 104 km, where total + 1 m correctly chooses the one-block route.
In "blocked" mode, unknown edges count as blocks and are named.

**Stretches resolve by the shortest path by length** between the two snapped points, including the partial end
edges. A path longer than 2× the straight-line distance is flagged as "bent" (decision 4; placeholder: unsourced).

**No routing speed-up yet.** On AUS, one trip takes 0.15–0.25 ms (200 random campus pairs per profile and mode,
`npm run bench-route -- --site aus`). The per-origin and Web Worker options are left to the ranking item, to be
decided from its own timings.

## 2026-12-10 · M2 item 4: metrics

**Entrances** (approved): wheelchair users can use any entrance not marked `accessibleEntrance: false`; an entrance
marked `null` is allowed but the trip is flagged "entrance accessibility unknown" when its route uses it (or, with no
route, when one is usable). If every entrance of a place is `false`, wheelchair trips to or from it are blocked
("no usable entrance"). Blind and low-vision users can use every entrance. Steps at an entrance that could be fixed
should be recorded as a barrier, so ranking can fund the fix.

**One barrier = one fix** (approved). Not ranking candidates, and listed by "barriers found" instead: no fix
(closure), no cost ("needs a cost"), unresolved stretch. Trips unlocked = trips going from blocked to passable,
counted as trip weight × group weight (both default 1), summed over groups: the same objective the ranking will use.
"Blocked for both" and "for at least one group" are counted by trip weight only.

**A fix "helps" a group** (approved) if it makes a trip passable for that group, or lowers the cost of a trip
passable before and after by at least 10 % (`thresholds.helpsCostDropPct`, placeholder: unsourced; exactly 10 %
counts). Each fix is compared with today, nothing else fixed; the ranking adds per-step gains.

**Headline = optimistic** (unknown paths passable: known barriers only); **pessimistic** (unknown paths blocked)
is computed for every trip-based figure and shown beside it (approved).

**Penalty sensitivity runs: dropped for now, future item** (builder's decision). The plan was to report trips blocked
with every penalty halved and doubled, since penalty sizes decide which trips count as passable (see M2 item 2).
Not built; until it is, METHOD.md says the penalty sizes are untested placeholders that affect the counts.

**Coverage = edges with at least one "checked" row** (approved), by count and by length, plus the verified share per
group from the confidence rule. Measured over the edges in the site pack.

**References are checked before any metric runs:** every trip's places, every entrance node and every trip set's
trips must exist; all problems are listed at once. Every result carries `simulated`, computed from the barriers,
checks, places and trip estimates actually used.

## 2026-12-10 · M2 item 5: fix ranking

**Greedy as in the reference prototype**, extended to two groups: each step takes the fix with the most weighted
trips unlocked per dirham that fits in the budget left; if no single fix unlocks anything, the best pair (pair
check). Objective = metrics' "unlocked" (trip weight × group weight, summed over groups). Ties: higher gain, then
lower cost, then candidate order, so the plan is deterministic. After the budget is spent, greedy continues with no
budget to give "next if the budget grows" and the curve of trips unlocked against cost.

**Ranked in the headline (optimistic) mode**, following the approved headline; every step also reports the
cumulative pessimistic figure. `mode: "pessimistic"` is a parameter if the builder wants to rank on it.

**Exact speed-up, not a heuristic.** A fix can only unlock a trip if some route through it fits the trip's limit
with every candidate fixed. That lower bound is computed once per trip and group (two searches), so each candidate
re-routes only the blocked trips it could open. Fixes are applied to the cost model incrementally (`withFixes`).
Both are tested against full re-evaluation on 60 random sites, and every plan step is re-checked by evaluating all
trips; a mismatch throws.

**Timing on AUS** (whole graph, 20 OSM-derived candidates, 40 simulated trips × 2 groups): 171 ms for the plan,
about half of it the per-step re-checks. **No Web Worker needed for speed**; it stays on the cut list.

**Greedy vs brute force** (`npm run bench-rank`): on 200 random sites with 12 candidate fixes, greedy matched the best
plan on 151 of 165 (91.5 %), averaged 97.3 % of the best, worst 25.0 % (the classic case: a cheap fix with the best
ratio uses budget a bigger fix needed). Reported in METHOD.md. Known limit: trips that need three or more fixes
together are only unlocked if the earlier fixes are chosen for other trips.

**Found while benchmarking:** the campus-network subset (edges whose midpoint is in the box) is not itself
connected, so trips between its pieces come out "disconnected". build-pack must keep whole connected paths (to do
there).

## 2026-12-10 · M1 item 2: /audit form

**Slim form, as agreed:** barrier and "checked, no barrier" records, location from the phone (GNSS) or typed, a
location note when there is no fix, optional photo, saved on the phone, CSV/JSON export and import. **No map tap
yet**: there is no offline map component until the owner dashboard; typed coordinates or a location note cover it.

**Same rules as the CSV import.** The form's checks live in `src/core/audit-entry.ts` (pure, unit tested) and
mirror `audit-csv.ts`; a record entered in the app, exported to CSV and imported back is unchanged (tested).

**New location method `manual`** for coordinates typed into the app, kept apart from `csv` (typed into a
spreadsheet) and `gnss` (the phone's location).

**Merging ignores the capture method.** An app record exported to CSV comes back with method `csv`; comparing it
as different content would have dropped both copies as a conflict on re-import. Found while building the import.

**Import never removes the phone's own records:** if merging reports any error (e.g. a conflicting record id), the
import is refused and the problems are listed; nothing is saved.

**Storage:** IndexedDB, one audit file per site; the auditor's initials are remembered. If stored records ever fail
to validate (e.g. after a schema change), they are copied to a backup key before a fresh list starts, so a new
record never overwrites them silently. **Photos stay on the phone** (IndexedDB blob, key `photo:<site>:<id>`);
exports carry the key, not the image.

**Record ids** are `<initials>-NNN`, one more than the highest used by those initials on the phone. Two teammates
with different initials never collide; the merge catches the rest.

**Accessibility:** labelled fields, hints tied with `aria-describedby`, an error summary that takes focus and links
to each field (links move focus themselves, since a `#id` href would change the hash route), errors marked with
"Error:" text and a thick border (not colour alone), 44 px targets, a two-step delete, status messages in live
regions. axe passes on the page with each form open (light and dark).

**The campus path data is a separate cached file** (`?url` import, 1.1 MB, gzip 179 kB), not bundled into the
JavaScript; the offline test now checks it loads with no network.

## 2026-12-10: Site packs, the simulated sample site and the metrics command (Cut line A)

**`build-pack` turns a site's facts into one pack** (`src/core/build-pack.ts`, pure and unit tested;
`npm run build-pack -- --site <id>`). Steps: OSM-derived barriers; audit observations → barriers; each stretch
resolved to the shortest mapped path between its ends (a warning if the path is more than 2× the straight line, as
for checks); each checked stretch → one checked record per path segment; audit records replace OSM estimates of the
same type within 10 m; place entrances given as coordinates snap to the nearest path node. Every reference is
checked before a pack is written. Alternatives rejected: doing this in the app on load (slower start, and the
numbers would depend on the app version rather than one reproducible file).

**What is refused, not warned about:** files for another site; simulated records in an OSM site (unless
`--allow-simulated`, and the pack is then labelled simulated); an entrance more than 25 m from every path node
(almost always wrong coordinates); a trip naming a place that does not exist. A stretch whose ends are not connected
is kept but left unplaced, so it is listed and never ranked.

**The pack keeps every path from the import, not only the campus network.** Cutting it to the campus outline would
break routes (the campus subset is not connected; found in the ranking benchmark). This also means coverage is
currently counted over all 2,712 imported segments, including city roads outside the fence: see the open question
in the M1 summary.

**Packs are committed** (`data/sites/<site>/pack.json`) so the app builds without running the scripts. They are
regenerated, never hand-edited.

**Places file:** the team writes `data/sites/<site>/places.json` with entrances as coordinates (or a node id when
picked from `osm-pois.json`), plus trips and trip sets. Without it the pack still builds, with no trip figures.

**The simulated sample site** (`src/core/sample-site.ts`, `npm run make-sample-site`): 14 junctions in a 100 m grid,
7 places, 12 trips in 3 sets, 12 barriers and 3 checked stretches. Everything is invented and marked simulated, and
the graph has no OSM metadata. It sits at 0° N 0° E (in the sea) so it can never be mistaken for a real place. It is
built through the same `build-pack` as the pilot, so the demo exercises the real pipeline. A test pins its figures,
so an engine or config change that moves them is noticed.

**`npm run metrics -- --site <id> [--budget AED]`** prints the six figures and writes them to
`data/sites/<site>/metrics.json` so every quoted number can be reproduced. With no budget it lists every fix in
ranked order. Simulated sites print a SIMULATED banner first; OSM sites end with the attribution line.

## 2026-12-10: Coverage is measured over the campus network; new figure: coverage along key trip routes

**Decided by the builder.** Audit coverage uses the campus network as its denominator: the largest connected
network, counting segments whose midpoint is inside the site box (AUS: 2,507 segments, 80.5 km, the same view
as the OSM coverage figures). Routing still uses every imported path. Rejected: all imported paths (111.8 km
including city roads outside the fence, which would make any walk look like a tiny share).

**New figure: coverage along key trip routes**, the one that matters for the walk. For each group, it is the share of
key-route length that is verified, estimated or unknown, weighted by trip weight and given for all trips and for each
trip set. Choices made:
- **Which route:** the headline route (unknown paths passable), so this figure describes the same routes as "trips
  blocked". A blocked trip uses the route crossing the fewest blocks, the one a fix would open.
- **Trips with no route** (disconnected, or no usable entrance) are listed, not counted.
- **Overlap:** a segment used by two trips counts in both, because each trip's traveller walks it.
- **The walk plan:** the distinct segments on key routes not yet verified for either group, most-used first.
  `npm run metrics` writes them to `data/sites/<site>/to-walk.geojson`, which opens in offline map apps. Every
  feature is OSM geometry, so the file carries the ODbL attribution.

## 2026-12-10: Owner dashboard (M3)

**One pure module computes the page** (`src/core/dashboard.ts`): headline figures, trip table, before/after
routes, map geometry, barrier numbering and both exports. `npm run metrics` writes its JSON through the same
`metricsJson`, so the page and the command cannot disagree (tested on the sample).

**One file per site.** The app loads each site's `pack.json`, including the audit page, which used to load
`graph.json`. Phones cache one copy of the paths, not two. The sample pack is bundled too (28 kB). A pack can also
be opened from a file; it is validated and kept in memory only.

**Default site: the simulated sample**, until the pilot pack has places and trips (`DEFAULT_SITE_ID` in
`src/app/sites.ts`). The choice is remembered on the device. The SIMULATED banner follows the loaded pack, not the
site's name: a pack is simulated if any record in it is, or if its paths are not from OSM.

**Default budget 100,000 AED, capped at the cost of every rankable fix.** This is an example starting position for
the slider, not a recommendation; the print view states the budget used.

**Group weights are inputs (0–5), not stored settings.** They change only the ranking objective. Every per-group
figure is still shown, so a weight of 0 hides nothing.

**"Cost per trip unlocked"** = plan cost ÷ trips unlocked summed over both groups (each group counted with its
weight). This is the inverse of the "trips per dirham" the ranking maximises, so a trip unlocked for both groups
counts twice; the page says so next to the figure.

**Map: hand-drawn SVG, no tiles** (as planned). Paths are drawn as three SVG paths (verified solid, estimated dashed,
unknown dotted), so 2,700 segments stay fast. Barriers are numbered in pack order (the same numbers appear in the
fix list, the trip text and the CSV) and shaped by kind in five groups: level change, surface or space, crossing,
tactile or guidance, other. Fixed-by-plan markers get a thick outline. The selected trip is drawn today (wide,
dashed) and with the plan (solid), and described in text above the map. Colours are at least 3:1 against the
background in both schemes; the dark marker outline carries the shape on white, where the yellow fill is 1.55:1.

**Speed:** one full recomputation (ranking, four trip evaluations, route coverage) takes 234 ms on the AUS graph
with 40 simulated trips on a desktop; expect about 1 s on a slow phone. The page recomputes 200 ms after the
controls stop moving and says "Updating the plan…". A Web Worker remains the second item in the cut order and is
not built.

**Accessibility:** every figure is text; the map has a title and description and its content is repeated in the
fix list, trip table and trip text. The slider announces its value in AED and has a number box beside it. Labels are
unique (the weight boxes were first labelled like the map's radio buttons; renamed after the tests caught the
ambiguity). axe passes on the loaded dashboard in both schemes.

## 2026-12-10: The pilot audit is a desk audit

**Decided by the builder:** the team cannot walk the campus, so it audits from street-level imagery, aerial imagery
and memory. Changes so the data stays honest:
- **New estimate basis `desk_audit`** for barriers and checked stretches.
- **Checks have a status.** A checked stretch can now be `estimated` (with a basis) as well as `verified`. An
  estimated check counts towards "estimated" and never makes a path verified. Before this, every checked row was
  verified by definition.
- **Coverage separates "walked" (on foot) from "checked from the desk".**
- **No default in the audit forms.** Both forms used to start on "verified"; now the auditor must choose, so a desk
  record is never saved as verified by accident.
- Rejected: a separate "desk" confidence level between verified and estimated. It would add a fourth label to every
  figure and map for little gain; estimated with a named basis says the same thing.

## 2026-12-10: the route page (M4)

**Text first, map second.** The answer is the numbered list of steps; the map shows the same route and is described
in text (title, description, legend, barrier list). The summary gives length, minutes, crossings and the share of the
route that is verified, estimated and unknown.

**One confidence label per step.** A step ends where the path type changes, at a real turn (25° or more), at a
crossing or steps, and where the confidence label changes, so each step can say "Verified on foot 11 Dec 2026",
"Estimated from a desk audit" or "Unknown: nobody has checked this part" without mixing them. Very short legs
(under 8 m) are merged into the step before. The turn bands (25° / 60° / 135° / 170°) and the 8 m merge are
presentation choices, not measured; they can be tuned once someone tests the wording.

**Route colours by confidence.** On the map the route is solid (verified), dashed (estimated) or dotted (unknown),
over a pale network. Colours are #0b6b35 / #8a4b00 / #b42318 in light mode (6.6, 6.8 and 6.6:1 on white) and
#4cc27a / #f0a24a / #ff8a80 in dark mode (7.6:1 or more on the dark background and panel); WCAG 2.2 needs 3:1 for graphics.
Numbered circles mark where each step starts, matching the list. "Highlight step n" draws that step on the map.

**A blocked trip still shows its best route**, clearly labelled "shown so you can judge it, not as a
recommendation", with the reason in words and a link from each blocking barrier to its fix on the owner dashboard
(`#/owner?barrier=<id>`). The dashboard focuses the fix, or says why the barrier is not in the ranked list.
Rejected: showing nothing for blocked trips. The person loses the information they need to decide for themselves.

**Route options.** "Paths nobody has checked": prefer checked paths (default, the routing penalty), shortest route,
or checked paths only. "Longest detour I accept": 1.25 / 1.5 (default, the placeholder threshold) / 2 / 3 times.
The page only re-routes when "Find route" is pressed and says when the shown route is out of date, so a screen
reader user is not interrupted by a re-route on every change.

**"Use my location"** snaps the location to the nearest path within 25 m (the audit's snap distance) and starts
at the nearer end of that segment, saying how far that is. No location is stored or sent anywhere.

**Read aloud** uses the browser's built-in speech when it exists; the button is hidden otherwise. The written steps
stay the main output.

**Shared pieces.** The site picker and the SVG drawing helpers moved to `src/app` so both pages use them. The shell
no longer moves focus to the page heading when the page has already focused a linked item inside the main area.

**Walking speed** for the time estimate is 1.0 m/s, a placeholder chosen slow on purpose (data/sources.md).

## 2026-12-10: "Blocked here" on route steps

**Decided by the builder:** each route step gets a "Blocked here" button. It blocks that step for this user only,
re-routes from the current step, and offers to save the obstacle as an audit record (source "user report", status
estimated).

- **The whole step is blocked, not one segment.** The person knows the obstacle is on this step, not on which of its
  segments, and a step is what the page shows them. Blocking only the first segment could route them back onto the
  obstacle further along. The cost is that a long step blocks more path than needed; the person can remove the
  block from "Paths you marked blocked".
- **How routing treats it:** the step's segments get infinite cost for this person (in every mode), and count as one
  block each when explaining a trip with no usable route ("it uses 1 path segment you marked blocked"). The cost
  model carries a separate `personalBlocked` flag, which the figures never set.
- **The "too long" test leaves the person's blocked paths out of the shortest path too.** Otherwise the detour their
  own block forces would be blamed on a barrier ("too long because of barrier #12"), which the first screenshot
  showed. If no path exists without their blocks, the trip has no usable route and the page says it is their block.
- **Re-route from the start of the blocked step**, labelled "the junction before the blockage", to the same
  destination with the same options. The person is assumed to be at or near that step; the page says where the new
  route starts.
- **Stored in localStorage**, one list per site, on this device only; nothing is sent anywhere. Unreadable or
  other-site data starts an empty list. Rejected: IndexedDB, which is asynchronous and gains nothing for a short list.
- **The report is optional and separate.** It uses new estimate basis `user_report`, auditor "USR" and record ids
  USR-001, USR-002 …, in the same on-device audit store as the field audit (so the team's audit export includes
  it). The audit forms do not offer `user_report`. Its point is the start of the step with accuracy = the step's
  length, and stretch types also get the step's end. On the simulated sample, reports are marked simulated.
  "Download my reports (CSV)" exports them in the audit CSV format.
- **build-pack warns** when user reports are included, so they are reviewed before any figure is quoted.
- Rejected: letting a user report change the person's figures or the shared pack directly. An unchecked report from
  one person should not move a headline number.

## 2026-12-10: AUS places and trips from the team's researched file (Prompt B)

- **The team's file `docs/aus-places-trips.json` replaces my OSM-candidate draft** (approved diff). Names, ids and
  trip sets are the team's; my draft's unnamed buildings and the two unnamed gates are left out (the team chose to
  skip them). Where they conflicted, the team's file won: OSM node 2150172382 is the Sports Complex entrance, not an
  ESB door.
- **ESB gets three entrances** (Entrance Lobby 02, Entrance Lobby 01, EXIT-02), from the note in the team's file, at
  the team's request.
- **"Reported" step-free entrances count as unknown in every figure** (approved: changes what the numbers mean).
  `places.json` now records `stepFreeEntrance` (unknown / reported / verified / not_step_free) instead of a yes/no/null
  flag, and build-pack derives the figures' flag from it, so the two cannot disagree. Rejected: counting the
  university's claim as step-free, which would make residence trips look better than anything checked.
- **The 25 m entrance limit is measured to the nearest path** (as the team's Prompt B asks), not to the nearest
  junction. The place is then joined at the nearest junction, because routes run between junctions; build-pack prints
  both distances. Rejected: refusing entrances more than 25 m from a junction, which would drop the men's halls (24.6
  m from a road, 37.6 m from a junction) instead of flagging it.
- **Location info is kept per place** (`aka`, `coordConfidence`, `source`, `note`). Assigned or estimated locations
  are shown as "Location to confirm" in /owner (trip rows and a new Places table) and on the route page; the ±100 m
  guess is shown as "Location is a guess".
- **"No step-free route found"** labels trips not passable for wheelchair users in the headline (unknown paths
  passable), the same rule as the headline count. Not stored in the data: computed, so it updates with the audit.
- **Three new place categories:** services, sports, prayer. The team's "academic" maps to classroom and "residence"
  to dorm. Trip labels from the file are not stored: the app builds them from place names.
- **Trip set ids** were not in the file: `residence-to-class`, `gate-bus-to-buildings`, `daily-services`.
- **AUS is now the default site** for the dashboard and the route page. The end-to-end tests for the sample choose it
  explicitly.

## 2026-12-10: restyle to the team's design spec (Prompt A), page 1: shell and /owner

- **Tokens** from `docs/design-spec-and-prompts.md` in one file, `src/styles/tokens.css`: light by default, dark from
  the system setting or `[data-theme='dark']` on `<html>`. Old variable names (`--mute`, `--line`, `--panel` …) are
  kept as aliases so /nav and /audit keep working until their turn.
- **`npm run contrast`** (scripts/contrast.ts) reads tokens.css and checks 40 colour pairs per theme against WCAG
  (text 4.5:1, UI parts 3:1, route lines 6.5:1), and that the two dark blocks are identical; a unit test runs the
  same check. A two-colour shape (yellow barrier marker with a dark outline) passes if either colour stands out
  from the map: the outline does on the light map, the fill on the dark one.
- **Font: Atkinson Hyperlegible stays** (the team's decision on review), with the spec's sizes, line heights and
  letter spacing. It has two weights, so the spec's 500 is drawn at 400 and its 600 at 700; the CSS uses no other
  weights, so the browser never fakes one. Rejected: Inter (the spec's choice), and Atkinson Hyperlegible Next
  (more weights, but it looks different).
- **Shell:** a 224 px dark sidebar (lime logo tile, nav with icons, site card) that becomes a top bar under
  900 px. The current page is a filled pill **plus bold text and a lime bar**, because the light-mode pill is only
  1.3:1 against the sidebar. The focus ring is 2 px, offset 2 px: purple in light, lime in dark and in the sidebar.
- **Page header** (breadcrumb, eyebrow "AUS CAMPUS / ACCESS AUDIT", h1, one-line description) is drawn by the
  shell from route metadata, so the h1 stays the focus target after navigation.
- **The SIMULATED banner moved inside `<main>`**: axe flagged it outside any landmark. It is still the first thing
  read after "Skip to main content".
- **Deviations from the spec, on purpose:** no date-range button (the dashboard has no date range, and a control
  that does nothing would mislead), so the toolbar offers "Print report" and "Export" (which jumps to the exports).
  The primary button is 44 px tall on desktop, not 40, to keep the 44 px touch-target rule.
- **New at-a-glance row:** the plan as a bar list (trips unlocked per 10,000 AED, darkest = first funded, every bar
  with its number) and "What needs attention" (barriers by type, trips with no step-free route, locations to
  confirm, fixes needing a cost, unknown key-route length). Both repeat figures shown in detail below; nothing new
  is computed.
- **Stat cards** keep every label and number of the headline; values naming both groups use a smaller size.
  Outcomes in the trip table are worded badges ("Passable", "Blocked: detour too long"); the word is the meaning.
- **axe "needs review" items** (not violations) are text on the SVG map and text clipped in the scrolling tables,
  where axe cannot find the background. Their colours are token pairs checked by `npm run contrast`.

## 2026-12-10: Prompt A, pages 2 and 3: /nav and /audit

- **One route colour.** Our three route colours (green, amber, red) measured 5.6–5.8:1 on the new light map
  (`#EBEDF0`), under the spec's 6.5:1 for route lines. The route is now one colour, `--primary-route` (`#5335A9`
  light, 7.3:1; `#B9A6FF` dark, 6.9:1), as the spec suggests. How well each part is known was never carried by
  colour alone: the line pattern (solid / dashed / dotted), the legend and the words in each step carry it, and
  they are unchanged. Rejected: darkening the three colours (they would also have needed red and green to be told
  apart, which many colour-blind people cannot do).
- **Map paths:** white on the light map; in dark mode they are darker than the land (`#1A1436`), because a lighter
  path under the route measured only 5.05:1 against the route line. Paths are decoration; the route is what must
  stand out. Both route-on-path pairs are in `npm run contrast` (now 94 pairs).
- **Destination as the heading, still read as one sentence.** The h2 shows the destination large, then ", for
  wheelchair users" smaller on the same line; "Route from <start> to" is hidden text at its start, so screen
  readers hear the same sentence as before and it still takes focus. The "From <start>" line under it is hidden
  from screen readers (they already heard it). The page h1 stays "Find a route", the menu label, so every page's
  h1 matches its link.
- **Route summary card:** big time plus a distance pill (hidden from screen readers: the first row says the same
  with the placeholder speed it assumes), then rows for confidence, the first step, crossings, and red alert rows
  for recorded barriers the route passes and for paths the person marked blocked. The check icon appears only when
  every part is verified; otherwise an info icon.
- **"Step-free route" pill** on the map only when every part is verified for the chosen group, no recorded barrier
  is passed and the route is usable. Its words say it was checked on foot. With today's data it never appears.
- **"Start step by step" and the turn banner.** The spec's turn banner shows "IN 80 METERS", which needs live
  position tracking; we do not track position, and a decision aid should not pretend to. The banner shows "Step 2
  of 14 · 15 m", the step's words and its confidence, and says it "moves on only when you press Next step". It
  uses the same selected step as "Highlight step n", so the map and the list follow it. Focus goes to the
  instruction on start; later steps are announced by a polite live region, and focus stays on "Next step".
  "Previous step" on the first step is `aria-disabled` rather than `disabled`, so focus is not lost.
- **Start and end on the map** are filled pills (on-primary text on primary) with a dot on the path, drawn last so
  they sit above the step numbers and clamped inside the map. SVG cannot measure text, so pill width is estimated
  from the number of characters.
- **/audit: what each spec part became.** Location card → the site being audited and the path-data status (no
  "Change" link: the audit page records for one fixed site). Two choice tiles → the existing "Record a barrier" and
  "Record a checked stretch" buttons, as tiles with icon, title and one-line description; they open a form, so they
  have no selected state. Category chips → the "what was checked" boxes: a real checkbox spread invisibly over each
  chip, and a ticked chip shows a check mark as well as the fill. The barrier type stays a select (13 types, and
  each shows its definition). Privacy note → what is true: records and photos stay on the phone until exported,
  photos never leave it, no names in notes. Save bar → "Save barrier" / "Save checked stretch" with Cancel and
  "Saves on this phone. No connection needed."; on phones it stays at the bottom while the form scrolls, and
  `scroll-padding-bottom` keeps a focused field from hiding under it (WCAG 2.4.11).
- **The audit h1 stays "Field audit"**, not the spec's "Audit a place": it matches the menu link, and the page
  records stretches as well as places.
- **Radio buttons and checkboxes keep 24 px** when their label wraps (they were shrinking).

## 2026-12-11: eight named residential halls from the team's screenshot

- **Halls located by matching, not by reading coordinates off Google.** A transform fitted to two OSM roundabouts
  (1.166 px/m, rotation −89.5°; the screenshot is rotated) put OSM roads on the screenshot's roads everywhere. Each
  labelled hall then matched one OSM residence building (`building=residential`, `residential=university`)
  within a few pixels. Coordinates come from OSM only, so the places stay ODbL-clean; the screenshot just says which
  building is which. Two extra Overpass queries fetched the outlines and doors (OSM data 2026-12-11 10:43 UTC).
- **Door point:** an OSM `entrance=*` node on the building when there is one (AB, CD and GH Women: `osm_node_assigned`).
  Otherwise the point on the outline nearest a footpath junction (`osm_building_no_door`, a new confidence value
  that says the door may be on another side). First tried: the outline point nearest any footpath. That put GH Men
  54.6 m and KL Men 38.4 m from the junction where routes join, so routes would have ended that far along the
  path. Now every hall joins within 1.4–7.8 m.
- **Trips:** the old hall-1 point turned out to be on an unlabelled fifth complex, and the men's guess was 259 m off,
  so all 14 hall trips were reassigned, two per hall. Each kept its destination and trip set. Two were added (Dorm MN
  to SBA, Dorm MN to Student Center) so each men's hall has two, as asked: 27 trips instead of 25.
- **Effect on the figures:** trips with no step-free route went from 5 of 25 to 8 of 27 for wheelchair users, and
  from 4 to 6 for blind or low-vision people. The 3 new ones all start at Dorm MN or Dorms PQ and are blocked by
  one uncontrolled road crossing (barrier #7) between the men's halls and the main campus. The old guess sat on the
  campus side of that road. The ranked plan now unlocks 14 weighted trips for 165,000 AED (was 9 for 140,000 AED).
- **Step-free:** every hall is "unknown", as the team asked. The AUS claim of a ramp at each hall is kept in the note;
  "reported" already counted as unknown, so this changes no figure.

## 2026-12-11: screenshot source kept as a description, file removed from the repository

- **Source of the hall identities:** a Google Maps screenshot (satellite view of the AUS residence area, with the
  labels GH Men Dorm, KL Mens Dorms, Dorms PQ, Dorm MN, AB Women Dorm, CD Women Dorm, AUS women Dorm GH and IJ
  Women's Dorm), supplied by the team on 2026-12-11. Only its labels were used; every coordinate is from OSM.
- **The file was removed from the repository and its whole history** (`git filter-repo`, then a force-push).
  Why: Google's terms and the imagery copyright (Airbus/Maxar) do not allow redistributing it, and the places no
  longer depend on it. Rejected: deleting it in a new commit only, which would leave it in the pushed history.
- **The unlabelled fifth complex stays unnamed and excluded**; E & F Men Dorm, AB Dorms and Block L2 are skipped
  for now (team decisions). Door and identity checks are to be done by desk audit (Street View), since the team
  cannot visit campus.

## 2026-12-11: live navigation (team request)

- **Where you are on the route is pure, tested code** (`src/core/live-nav.ts`). The route becomes one line with the
  distance where each step starts. A fix is placed on that line, looking back at most 30 m, so a fix near an
  earlier part of the route (a route that doubles back) cannot pull you back. Steps only move forward: GPS jitter
  cannot send you back a step.
- **Off the route = more than 20 m away on 2 fixes in a row,** and fixes less accurate than 30 m are ignored for
  steps and rerouting. Why: one bad reading should not reroute. Rejected: rerouting on the first fix (too jumpy
  with phone GPS between buildings).
- **The reroute uses the same profile, route options and personal blocks,** from the junction nearest the person.
  It is at most every 10 s. The walk from the person to that junction is added to the start of the route as a
  "lead-in", or the new route would also count as off-route at once and reroute again in a loop.
- **The banner gives the next instruction and the distance to it in large type** ("In 60 m: Turn right..."), with
  the current step under it. A polite live region announces only changes (new step, 20 m before the next one,
  off route, new route, arrival), not the distance every second, which would swamp a screen reader. "Read aloud"
  speaks the same announcements; it is on by default for the blind or low-vision profile.
- **Not offered for a blocked route.** Live navigation is only offered when the route is usable for the profile;
  step by step stays available to read a blocked route.
- **Simulate walk** moves a simulated position along the route at the placeholder walking speed (1 m/s), with
  faster speeds for demos (5× and 20×), labelled SIMULATED in the banner and the map legend. "Simulate a wrong
  turn" moves it onto the nearest path that is clearly off the route, so rerouting can be shown off campus.
- **The map is north up and follows the position;** dragging turns following off, "Follow my position" turns it
  back on. Rejected: heading-up rotation (labels and the step list's compass words would turn with it).

## 2026-12-11: satellite imagery behind the route (team request)

- **Esri World Imagery, online only, off by default.** Tiles are requested straight from Esri; the service worker
  has no runtime caching, so nothing is stored for offline use (the service says it is not for offline export).
  With no connection the page says so and shows the plain map; if a tile fails, the layer is hidden and the page
  says why. No error either way (tested).
- **CLAUDE.md now allows it as the one optional online extra** (team decision, 2026-12-11); everything else must
  work fully offline, and every feature works without it.
- **Lines stay readable on any imagery:** over imagery a dark halo (light in dark mode) is drawn outside the light
  route casing. For any background colour, one of the two contrasts with it by at least the square root of their
  contrast with each other (4.35:1 light, 4.19:1 dark), so the route stands out whatever the ground looks like. The
  contrast script now checks this "any colour" case for the route, the position dot, step circles, barrier
  markers and the start and end dots.
- **The privacy line changes** when imagery is on: "map tiles for the area shown are downloaded from Esri, which can
  see which area was requested".
- **Placement:** tiles are Web Mercator; they are placed by their corner coordinates in the pack's local projection.
  Over one tile (about 140 m at zoom 18) the difference is far below a pixel.

## 2026-12-11: imagery key from VITE_ESRI_KEY; screen kept on while navigating

- **The satellite layer needs an API key set at build time** (VITE_ESRI_KEY, for example in `.env.local`, which git
  ignores; `.env.example` shows the name). Without a key the checkbox and its note are not shown and nothing is
  requested from Esri (tested on a second build with no key). Why at build time: the app has no backend to hold a
  secret, so the key is in the JavaScript either way; Esri's mitigation is a referrer-restricted key.
- **Tile URL:** `ibasemaps-api.arcgis.com/.../World_Imagery/MapServer/tile/{z}/{y}/{x}?token=KEY`. That host requires
  a token; Esri's pages read today document no keyed template for World Imagery (OPEN_QUESTIONS.md). Rejected:
  keeping `server.arcgisonline.com`, since no page read says it takes a key; the Static Basemap Tiles service, whose
  style list read today has imagery only with labels.
- **Tests never use a real key:** Playwright builds with a stand-in key set in its own environment, which takes
  priority over any `.env` file, and intercepts every tile request.
- **Screen Wake Lock API while navigating:** requested on start, released on "End navigation", on arrival, and when
  navigation stops for any reason; asked for again when the page becomes visible (browsers drop it when hidden).
  The banner says whether the screen will stay on. Rejected: a silent video loop (the usual workaround), which
  costs battery and is a hack.

## 2026-12-11: renamed from ButterflyNAV to Alongside (team decision)

- **Renamed everywhere people see it:** page titles, headings, the installed-app name (PWA manifest name and short
  name), on-screen text, download file names (`alongside-...csv`), the README, the docs and code comments. Where
  the old name meant the route page rather than the whole app, the text now says "the route page".
- **Kept on purpose, because renaming would break existing files or data saved on devices:** the file-format kinds
  (`butterflynav-graph`, `-places`, `-audit`, `-site-pack`, `-personal-blocks`) inside every pack, audit export and
  saved block list; the browser storage keys (`butterflynav:site`, `butterflynav:blocked:<site>`); and the IndexedDB
  database `butterflynav` that holds audit records. Rejected: renaming them with a migration, which risks losing
  audit records on the team's phones the day before the deadline.
- **Also kept:** the repository and folder name `butterflynav` (renaming the GitHub repository is the team's call),
  and the original briefs (`docs/BUILD_PROMPT.md`, `docs/design-spec-and-prompts.md`), which now carry a note.

## 2026-12-11: official building names from the AUS campus map

- **Names come from the official campus map** (`aus_aerial_shot_r4.pdf`, supplied by the team, not kept in the
  repository); **coordinates still come only from OSM.** The map was read as an oblique view from the south-east,
  its "up" pointing east-north-east; checks: the Library is north-east of building 1, the Student Center group is
  west-south-west of it, 7 to 11 south-south-east, 2 and 3 north of the mosque, 12 is the far north-west outline
  OSM names "Engeineering and Science Building". OSM's unnamed restaurant and pharmacy points lie in the Student
  Center outline, where the map has its Food Court and Pharmacy symbols.
- **Renames keep the trips;** place ids changed where the old id described a guess (as-east-1/2/3 became
  arts-building, chemistry and physics; caad became aad-1). Language Building (9) was already a place (lan), so it
  was renamed, not added twice; Physics (7) and Chemistry (8) are the old "plaza east row" 3 and 2.
- **Five places added** (Architecture, Art and Design 2; Food Court; New Academic Building; College of Engineering
  1 / Humanities & Sciences Building; College of Engineering 2) with `osm_building_no_door` points, and 15 trips
  from the halls, 1 or 2 for each new or renamed building.
- **Building 1 keeps the name "Main Building"** (team decision), with the map's "Main Building Auditorium" as another
  name, because the place is the building, not only its auditorium.


## 2026-12-11: one combobox each for start and destination
- **Decision:** the route page's search box plus native select is replaced by one combobox per end, following the
  WAI-ARIA Authoring Practices combobox pattern, "list autocomplete without automatic selection". Typing filters a
  listbox under the input; Up and Down move (wrapping), Enter picks, Escape closes the list and a second Escape clears
  the field, Tab leaves without picking. The input keeps focus and names the highlighted option with
  `aria-activedescendant`. This reverses the M4 choice of native controls, at the team's request.
- **Matching:** every typed word must begin a word of the place's name, one of its other names, or its category label
  or synonyms ("lib" finds Library, "bus" finds bus stops and also Business Administration). Matching the start of
  words, not any substring, stops one letter from matching nearly everything. The synonym list (residence, hall,
  mosque, health and so on) is ours. Within a category, names starting with the query come first, then other-name
  matches; categories are always in the same order so screen reader users meet them predictably. The logic is pure
  and unit tested (`src/core/place-search.ts`).
- **Announcing results:** a polite status says how many places match once typing pauses for 0.4 s, so a screen
  reader is not interrupted on every key.
- **"Use my location"** is always the first option in the start list, whatever is typed. It replaces the separate
  button.
- **A full name typed and left** ("library", "ESB") is taken as the choice, so typing without using the list works.
- **No native select fallback.** The app is rendered by JavaScript: without it nothing on the page renders, and
  `index.html` already says "Alongside needs JavaScript to run". A select inside the React page would only ever
  appear when JavaScript runs, so it could not be a no-JavaScript fallback. Rejected: pre-rendering a plain form,
  because routing itself runs in JavaScript on the device, so a form without it could not give a route.

## 2026-12-11: the Figma screens in docs/design are the visual source of truth
- **Colours:** every text colour in the screens was sampled pixel by pixel and matches an existing token; all
  pass 4.5:1 (lowest 7.1:1, the pink "High" pill and alert banner). Two non-text cues fall short and are not
  copied as the only cue: the active tab's tint is 1.1:1 against white (the current tab is also bold and has a
  bar under its label), and unselected chips keep our darker control border so they read as controls.
- **Light is the default whatever the device says;** dark is a choice under "Colour theme" (Light, Dark, Match
  this device), stored on the device. Before, dark followed the device setting.
- **Phones get the design's bottom tab bar** with Route, Offline and Report (the route page, a new Offline page and
  Field audit). The owner dashboard and the theme are behind a Menu button. The tab bar hides during live
  navigation, which has its own buttons. Fixed bars leave room for focused fields (WCAG 2.4.11).
- **Offline page:** in the style of "03 · Offline maps", but it reports only what this device's cache holds
  (read through the Cache API), not a download flow we do not have.
- Not copied: the "Waymark" name, invented figures, log-in, accounts, welcome screens, Explore.
- **Owner dashboard (design 05):** Print and Export sit beside the breadcrumb; then eyebrow, heading, four stat
  cards (barriers found, trips blocked for each group, trips unlocked by the plan), the provenance line, the map
  beside "Top fixes in the plan" and "What needs attention", and a barrier table with Priority and Status pills.
  The other headline figures follow in "More figures"; budget, detail lists and the site picker come after.
- **Priority pills restate the ranked plan and change no figure:** High = funded within the current budget,
  Medium = ranked next if the budget grows, Low = not ranked (unlocks no further key trip, or has no cost or no
  fix). **Status pills** are the barrier's verification (Verified, Estimated, Unknown). The design's
  New / In review / Fixed statuses are not used: we have no report workflow. **Location** is the nearest place
  entrance, by straight-line distance.
- **Route page (designs 02, B2, B5, B6):** big destination heading, the map card, large time and distance,
  a white route summary, pink alert banners for barriers on the route, and a full-width Start navigation
  button. The map key folds into a "Map key" disclosure; the OSM credit stays visible. B3 (place details) is
  not a separate screen: its facts are pills under the route (entrance status, "Location to confirm").
  - **Search (B2):** search icon, a clear button, and result rows with a category tile and a sub-line
    ("Dorm · Step-free entrance not known"). The sub-line is the option's description, so the name a screen
    reader hears stays "Dorm A (dorm)". The clear button is out of the Tab order; keyboard users clear with
    Escape, as the hint now says. No distances in results: we only know the person's position if they ask.
  - **Live (B5):** a deep purple turn banner (its own `--banner` token, because white text on the dark
    theme's lavender primary fails), the map, then the time left and arrival time (1 m/s placeholder speed).
    "Report a barrier here" reuses the Blocked-here flow for the current step.
  - **Arrival (B6):** "You've arrived" with the entrance's status and "Was the entrance accessible?";
    "Report an issue" opens Field audit. We do not ask for a star rating: nothing would use it.
  - The destination pills now read the entrance status the same way as the figures (`placeStepFree`), which
    also fixes the sample site, whose packs carry only the yes/no/unknown flag.
- **Field audit (design 04):** the site card is lavender with a white pin tile, with no "Change" link: the page
  records for one fixed site. "What did you find?" offers two cards side by side, a checked stretch (clear)
  first and a barrier second in pink, each named in words. The design's "What others will see" becomes "What
  an export contains", because records are shared only by export. Initials and date stay first: every record
  needs them. Nothing is "sent when you reconnect": there is no server.

## 2026-12-11: interactive map with MapLibre GL JS (team request)
- **What:** the route page, live navigation and the owner dashboard draw their maps with MapLibre GL JS
  6.22.0 (BSD-3-Clause), bundled by Vite and loaded only when a map is shown. Its web worker is emitted
  as its own file and precached with the rest of the app, so the map works fully offline (tested).
- **No tiles, glyphs or sprites:** the style is a plain background plus the pack's paths, routes and
  barriers as GeoJSON layers (built by the pure, unit-tested `src/core/map-features.ts`). Numbers and
  labels are small HTML markers, because text layers would need glyph files from a server. Markers are
  hidden from screen readers; the text steps, trip summaries and tables stay the main answer.
- **Same meanings as before:** route solid / dashed / dotted for verified / estimated / unknown, on a
  light casing, with a dark halo over imagery; owner paths by confidence; route today wide and dashed,
  with the plan solid. Colours still come from the design tokens, so the contrast check covers them.
- **Controls:** Zoom in, a "Zoom level" slider, Zoom out, turn left/right 15°, and a compass button that
  turns north back up. On touch screens the slider and turn buttons are left out (pinch and twist do the
  same); on small maps the slider is left out. The map area itself is focusable and named: arrows pan,
  + and − zoom, Shift with left or right arrow turns it (MapLibre's own keyboard handler). Tilting is off.
- **Live navigation:** following moves the map without animation as the position updates (less battery,
  no motion). Dragging or panning with the arrow keys stops following; "Recenter and follow" starts it again,
  and a line under the buttons says which mode is on.
- **Esri imagery** is a raster layer under the paths, added only with a key and a connection, as before.
- **Fallback:** a browser without WebGL gets the previous SVG map, with a line saying why. Rejected:
  dropping the SVG maps (a projector laptop or old phone without WebGL would show no map at all).
- **Tests:** the canvas cannot be inspected, so the map element states what it was asked to draw
  (`data-sources`, `data-layers`), and one test decodes a screenshot of the canvas to check the route
  colour is really drawn (online and offline).
- **Cost:** about 1.1 MB of JavaScript plus a 0.5 MB worker (about 0.3 MB + 0.15 MB compressed), loaded
  only with a map; the offline cache grows from about 1.8 MB to 3.5 MB.

## 2026-12-11: a much bigger map (team request)
- **Phones (route view):** the map sits at the top at 60% of the screen height and stays there; the
  heading, summary and steps are a sheet over its lower edge. "Dragging the sheet up" is the page
  scrolling over the map, so it needs no custom gesture code and works with touch, mouse, keyboard
  and screen readers alike. Rejected: a gesture-driven sheet with snap points (custom touch handling,
  a focus trap problem, and more to go wrong on real phones before the deadline).
- **Wide screens:** the steps are a left column (320–440 px) and the map fills the rest of the width at
  full screen height, staying in view as the steps scroll. The route page uses the full width beside
  the sidebar; the form above it stays at the old width.
- **Order in the page:** the steps column (heading, notices, summary, steps) comes before the map, so
  screen readers and Tab reach the words first; on phones the map is moved above them visually only.
  The map's key, how-to text and the © OpenStreetMap credit are now drawn over the map's corners, so the
  credit stays visible when the map covers the page.
- **"Full screen map":** a toggle button (`aria-pressed`) on the map. The map then covers the page,
  everything else is made inert (as a modal dialog does), Esc or the button leave, and a strip under the
  map shows the chosen step with Previous and Next, so the text stays available. Rejected: the browser
  Fullscreen API (iPhones support it only for video).
- **Live navigation:** full screen on every size, like a car navigation app: the instruction banner on top,
  a compact bar at the bottom (time left, distance, arrival time, "More", "Report a barrier here", "End
  navigation"), and the map behind both. The page behind is inert. "More" opens above the bar with the
  status pills, the step after next, the simulation controls and every step as text (the current one
  marked `aria-current="step"`). In the page the order is banner, bar, then map: the words and the two
  main buttons come before the map. The map centres the position in the space between banner and bar
  (MapLibre view padding, measured from the two panels).
- **Owner dashboard:** the map is at least 520 px tall (up to 820 px on tall screens).
- **Fixed on the way:** changing a map marker's class (the highlighted step) replaced MapLibre's own
  classes, which position the marker, so numbered markers jumped off the line. Only our classes are
  swapped now (tested). Start and end labels now lean away from the route's middle, so they stay clear
  of the controls, and fitted routes leave room for the corner buttons.

## 2026-12-11: smooth drawing of the live position (team request)
- **What:** navigation (steps, off-route checks, announcements, reroutes) still runs once a second.
  A separate `requestAnimationFrame` loop moves only the dot, its accuracy circle and the following
  camera (`jumpTo`), without re-rendering React.
- **Simulator:** the dot is interpolated along the route from the last tick towards the next, so it is
  never behind the instructions and never more than one tick ahead. Rejected: gliding from the previous
  tick to the current one (the dot would trail the banner by up to 20 m at 20×).
- **GPS:** the dot glides from where it is drawn to each new reading over 1 s, so it trails a real
  reading by up to that. It never guesses ahead of GPS.
- **Heading** turns the short way with a 0.15 s time constant.
- **Camera** holds still while a finger or the mouse is on the map, or a zoom or turn is running;
  without this the per-frame move cancels drags and zoom buttons (tested).
- **Reduced motion:** no interpolation; the dot and camera jump once a tick, as before.
- **Not smoothed:** the fallback SVG map (no WebGL).

## 2026-12-11: this device's reports on the route map (team request)
- **What:** barrier records saved on this device that nobody has verified (route-page reports and
  estimates from Field audit) are drawn on the route and live maps as "Your report (unverified)": a
  dashed hexagon with a "?", a shape no barrier uses (triangle, square, diamond, circle, pentagon).
  Records the team verified on site are left out (they are not "unverified"; they reach the map
  through the rebuild). Records with only a location note are listed in text, not drawn.
- **Accessible:** each marker is an image with a name ("Your report (unverified): steps with no ramp,
  record USR-001. Not used in routes or figures until the team imports it."); the same reports are
  listed under the steps ("Your saved reports"), and the map key explains the shape. Other markers stay
  hidden from screen readers, because there are many and the text says the same.
- **Display only:** routing, the pack's barriers and the owner figures never read them (tested: after
  saving a report and removing the block, the route and the owner stat cards are unchanged).
- **Owner dashboard:** a short "How reports reach this dashboard" note: export, import-audit, review
  duplicates, rebuild.
- **Also in the SVG fallback map** (no WebGL).

## 2026-12-11: a reroute lives only inside the navigation session (bug fix)
- **Bug:** after a simulated walk with wrong turns, "End navigation" left the route page showing the
  reroute ("From your position", a simulated spot) while the Start field still said the planned place.
- **Rule:** the route planned before navigation began is kept for the session. A reroute replaces what is
  on show only while navigating. When it ends: a **simulated** session restores the planned route (a
  simulated position is never "your position" outside the simulation); a **real GPS** session keeps the
  reroute and sets Start to "My location", so the form and the route always match. The map is rebuilt
  when navigation ends and fits whichever route is on show (tested).
- Wording: the start field's own-location text is now "My location (about N m from the nearest
  junction)" (was "Your location").

## 2026-12-12: new logo and favicons
- **What:** the builder's new mark replaces the butterfly icon, in the sidebar tile and as favicon,
  Apple touch icon and install icons. `favicon.svg`, the 96 px PNG and the 180 px PNG are the builder's
  files; `favicon.ico`, the 192/512 px icons and the maskable one were rendered from that SVG (the
  maskable one adds a dark surround so the pin survives a round crop).
- **Manifest:** kept the one `vite-plugin-pwa` generates and added the icons to it, instead of shipping a
  second `site.webmanifest`. Paths are relative, so the app still works from any folder.
- The SVG is a wrapper around a JPEG (72 kB), so it does not get sharper when scaled up.

## 2026-12-12: "AUS (demo data)" pack, for the video only
- **What:** a second bundled pack, generated by `npm run make-aus-demo` from the real AUS pack. Only its
  name and 35 path checks differ: verified, estimated or nothing, along Arts Building to Engineering
  Sciences Building and on paths branching off it. The real pack is read, never written.
- **Labels:** every invented check is `provenance: "simulated"`, basis `illustrative_demo`, note
  "illustrative demo data". While it is loaded, "Demo data, not surveyed" shows on every page, on the map
  and over the full-screen and live maps. Wording that would claim a walk ("verified on foot") is changed,
  and exports get the SIMULATED prefix and warning.
- **Why a separate pack:** the real figures must stay what the team actually knows (nothing walked yet).
  A switch inside the real pack would risk demo labels being quoted as real.
- **Not allowed in audits:** the CSV import and the audit form cannot use `illustrative_demo`.
- **Open:** it ships in the public build, so anyone can pick it. Remove it from `SITES` after filming if
  the submitted app should not carry it. After rebuilding the AUS pack, rerun the generator (a unit test
  fails otherwise). Video footage of it must say it is demo data.
