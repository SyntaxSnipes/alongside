# ButterflyNAV: Claude Code build prompt

> The app was renamed **Alongside** on 2026-12-11. This brief keeps its original wording, including the old name,
> as a record of what was asked.

## How to use this file

1. Create an empty repo (for example `butterflynav`) and copy `step-free-fix-ranker.html` from the project files into `reference/` inside it.
2. Save the section **"Standing rules"** below as `CLAUDE.md` at the repo root, so Claude Code follows it in every session.
3. Paste everything from **"The task"** onwards into Claude Code as the first message.
4. Work milestone by milestone. Start a new Claude Code session per milestone if the context gets long; `CLAUDE.md` and `docs/DECISIONS.md` carry the state between sessions.

Nothing needs filling in. Claude Code looks up the campus boundary itself and asks you to confirm it.

---

## Standing rules (save as CLAUDE.md)

```markdown
# ButterflyNAV: rules for Claude Code

## Who is in control
This is a student team's entry to the WFEO World Engineering Day Hackathon 2027.
One team member builds the whole system with you and owns every decision. AI use is allowed
by the hackathon if it does not misrepresent feasibility, and the team's university
has its own academic integrity rules on AI. So:

- Work in small, reviewable steps. One milestone item at a time. Stop after each
  item, summarise what changed (files, why, what to test by hand) and wait.
- Before writing any module, propose the design in a few bullet points (data shapes,
  function signatures, algorithm, trade-offs) and wait for approval.
- Write code only for the item that was approved, explain how it works in plain terms,
  and point out anything the builder should understand well enough to explain to judges.
  If the builder says they will write a piece themselves, give the interface, tests
  and approach only, then review their code without rewriting it.
- Explain every non-obvious decision in docs/DECISIONS.md (date, decision, why,
  alternatives rejected). Keep entries short.
- Never commit or push unless asked.

## Honesty rules
- Never invent data and present it as real. Anything simulated carries
  `provenance: "simulated"` in the data and a visible SIMULATED label in the UI.
- Every unit cost, threshold or statistic needs a source in data/sources.md, or the
  label "placeholder: unsourced". Do not cite a standard, price or paper you have not
  actually read in this session. If you cannot verify something, say so plainly and
  add it to docs/OPEN_QUESTIONS.md.
- Do not claim the app is safe for unsupervised navigation. It is a decision aid.

## Technical rules
- Everything must work with no internet connection after the one-time data import.
  No CDNs, no hosted fonts, no map tile servers, no analytics, no backend.
- TypeScript strict mode. Core logic in src/core is pure (no DOM, no React) and
  fully unit tested.
- The UI must itself be accessible: keyboard operable, screen reader friendly,
  WCAG 2.2 AA contrast, no information carried by colour alone.
- Keep scope small. If a feature risks the deadline, say so and propose a cut.
- OpenStreetMap data is ODbL: show "© OpenStreetMap contributors" wherever OSM
  data is displayed or exported.
```

---

## The task

You are helping a team of five first-year university students (four computer science, one chemical engineering) build a hackathon prototype. Read `CLAUDE.md` first and follow it throughout. Then read `reference/step-free-fix-ranker.html`, which is the team's earlier single-file prototype, and reuse its ideas where they fit.

### 1. Context

**Competition.** WFEO World Engineering Day Hackathon 2027, theme "Engineering Sustainable Transport Solutions", Challenge 1: Inclusive Mobility. Submission deadline: 22:59 UTC on 12 Dec 2026 (02:59 on 13 Dec in the UAE). The team must also make a 5 minute video and a written submission, so code has to freeze well before the deadline.

**Judging weights.** Engineering design 20%, technical feasibility 20%, inclusiveness/scalability/impact 20%, innovation 15%, affordability/sustainability 15%, prototype 10%. The prototype is only 10%, so what matters most from the code is: one clear working flow on camera, numbers the written submission can quote, and a method that is easy to explain and obviously reusable elsewhere.

**Problem.** WHO estimates 1.3 billion people live with a significant disability. Many routes are blocked by missing dropped kerbs, steps without ramps, broken paving, crossings with no audible signal, or obstacles in the path. Two problems follow: (1) the owner of a space does not know which fix to fund first, and (2) disabled people keep hitting barriers they could not know about in advance.

**Solution.** One offline system with two faces, sharing one data model:

1. **Audit and fix ranker (for space owners).** The team audits a pilot area for two groups, wheelchair users and blind or low-vision (BLV) pedestrians, tests key trips (for example dorm to classroom) and ranks every proposed fix by trips unlocked per dirham, highlighting fixes that help both groups. Outputs: how many barriers were found, how many trips are blocked, and how many more become possible for a given budget.
2. **ButterflyNAV (for disabled pedestrians).** The same audit data gives profile-specific routes with no internet connection, and labels every path segment as **verified**, **estimated** or **unknown**, so the user is never misled about what is known.

**Reusability claim.** Any place with OpenStreetMap coverage plus one on-foot audit can repeat the process. The code must make this true: nothing about the pilot site may be hard-coded.

**Pilot.** The university campus, trips between dorms, classroom buildings, library, gates, bus stops, parking and clinic. The pilot is the American University of Sharjah campus in University City, Sharjah. Find its boundary in OpenStreetMap (for example with Nominatim or an Overpass query for the campus area), propose a bounding box (south, west, north, east) that covers the dorms, academic buildings, gates and nearby bus stops, show it to the builder and wait for confirmation before importing.

**Known weaknesses to design around** (from an earlier critique of the concept):
- Navigation apps for wheelchair users already exist (Wheelmap, AccessNow, Google Maps wheelchair transit routes, AccessMap, Project Sidewalk). The differentiator is ranking specific fixes by trips unlocked per dirham, across two disability groups, with explicit data confidence. Keep that front and centre in the owner view.
- OSM accessibility tags are often missing, and campus footpaths may not be mapped at all. The tool must work when OSM is thin, which is why the team's own audit is the primary data source.
- Scope creep is the biggest risk. Crowd reports, AI photo detection and accelerometer sensing are roadmap items for the pitch, not things to build.

### 2. Architecture (propose changes before deviating)

- **One static PWA**, built with Vite + React + TypeScript, with three areas: `/owner` (dashboard), `/nav` (ButterflyNAV), `/audit` (field audit form). One build, one service worker, installable, works in airplane mode.
- **`src/core`**: pure TypeScript. Graph, profiles, routing, metrics, ranking, schema validation. No React imports. This is where the engineering lives and where the tests concentrate.
- **`scripts/`**: Node + TypeScript command-line tools for the one-time OSM import and for building a "site pack".
- **Site pack**: a single JSON file per area containing the graph, barriers, trips, unit costs and metadata. The app loads a bundled pack and can also open a pack from a local file, so another site can be used without rebuilding. This is the "any place with OSM + one audit" mechanism.
- **Storage**: IndexedDB (via the `idb` package or similar) for audit entries and user settings. Export and import as JSON and CSV.
- **Map rendering**: draw the network yourself in SVG from projected coordinates (as the reference prototype does). No tiles. Offline vector tiles (PMTiles, MapLibre) are a stretch goal only.
- **Validation**: zod schemas for every file the app reads.
- **Fonts**: self-host Atkinson Hyperlegible (OFL licensed). The reference prototype loads it from Google Fonts, which breaks offline.
- **Tests**: Vitest for core, Playwright for end-to-end including an offline run, `@axe-core/playwright` for automated accessibility checks.

Check current package versions and APIs yourself rather than relying on memory, and note anything that changed in `docs/DECISIONS.md`.

### 3. Data model

Propose the exact zod schemas for approval. They must cover at least the following.

**Node**: `id`, `lat`, `lon`, projected `x`/`y` in metres, optional `name`, `kind` (junction, entrance, place, crossing_point), OSM id if any.

**Edge (path segment)**: `id`, `from`, `to`, `lengthM`, `geometry` (list of points), `kind` (footway, path, steps, crossing, service road, ramp, other), OSM tags kept as-is, derived attributes (surface, smoothness, width, incline, kerb, tactile paving, crossing type, audible signal), and for each attribute where it came from: `osm`, `audit`, `manual`, `simulated`.

**Barrier**:
- `id`, `edgeId` (and optional `nodeId` for barriers at a point such as a kerb)
- `type` from a fixed list (see section 4), plus free-text notes
- `location` (lat/lon as recorded, and the snapped position on the edge)
- `affects`: per profile effect, derived from type but overridable: `block`, `penalty` with a multiplier, or `none`
- `fix`: description, unit, quantity, `costAED`, `costSource` (a key into `data/sources.md` or `"placeholder"`)
- `verification`: `verified` (seen on site during the audit, with date and auditor initials, photo optional), `estimated` (inferred from OSM tags, imagery or a teammate's memory, without an on-site check), or `unknown`
- `provenance`: `audit`, `osm`, `simulated`
- `photo` (optional, stored as a reference to an IndexedDB blob, not embedded in the site pack by default)

**Segment confidence**, per profile: for each edge and each profile, derive `verified`, `estimated` or `unknown` from whether the attributes that profile cares about are known and how. For example, a segment is `verified` for the wheelchair profile only if it was walked in the audit and checked for kerbs, steps, slope, surface and width. Document the rule in `docs/METHOD.md`. Keep the rule simple enough to say in one sentence on the video.

**Place and trip**:
- `Place`: `id`, `name`, `category` (dorm, classroom, library, gate, bus_stop, parking, clinic, other), one or more entrance node ids, with an `accessibleEntrance` flag per entrance where known.
- `Trip`: `id`, `from` place, `to` place, `weight` (default 1, meaning "one key trip"), optional `dailyEstimate` with source and `provenance`. Use unit weights unless the team has a defensible source for daily counts; never present an invented count as measured.
- A trip set is a named list of trips, for example "dorm to classroom", "gate and bus stop to buildings".

**Site pack metadata**: area name, bounding box, OSM extract timestamp, OSM attribution, audit dates, audit coverage (share of edges walked), profile definitions version, thresholds used, and a top-level `containsSimulatedData` boolean computed on load.

### 4. Profiles and barrier effects

Put the barrier-to-effect matrix in a config file (`src/core/profiles.ts` or `data/profiles.json`), not in code, with a comment on each default saying where it came from. Starting proposal for the team to review and correct:

| Barrier type | Wheelchair | Blind / low vision |
|---|---|---|
| Kerb not dropped at crossing | block | none |
| Dropped kerb without tactile paving | none | penalty (road edge not detectable) |
| Steps with no ramp | block | penalty (small, if no tactile warning or handrail) |
| Slope steeper than threshold | penalty, or block above a second threshold | none |
| Broken or uneven paving | penalty | penalty (trip hazard) |
| Path narrower than clear-width threshold, or obstruction | block | penalty (collision) |
| Head-height obstruction | none | penalty, high |
| Signalised crossing without audible or tactile signal | none | penalty, high |
| Uncontrolled crossing of a vehicle road | penalty | penalty, high |
| Open area with no guiding edge (no shoreline) | none | penalty |
| Missing or damaged tactile paving at hazard | none | penalty |
| Construction or temporary closure | block | block |

Thresholds (maximum ramp gradient, minimum clear width, maximum acceptable detour ratio) must be configurable. Common reference values are a 1:12 ramp gradient and roughly 90 cm clear width, but do not state these as UAE requirements unless you have verified them against a source the team can cite (for example the Dubai Universal Design Code). Put them in `docs/OPEN_QUESTIONS.md` until verified.

Also handle what OSM already says: map OSM tags such as `highway=steps`, `kerb=*`, `tactile_paving=*`, `crossing=*`, `traffic_signals:sound=*`, `incline=*`, `surface=*`, `smoothness=*`, `width=*` and `wheelchair=*` to barriers or attributes with `verification: "estimated"` and `provenance: "osm"`. Check the OSM wiki for current tag meanings before writing the mapping, and list the tags you used.

### 5. OSM import (any area)

`scripts/import-osm.ts --bbox s,w,n,e --name "Area"`:

1. Query the Overpass API for walkable ways in the bounding box (footways, paths, pedestrian areas, steps, crossings, sidewalks, service roads and residential roads where walking is allowed) plus the nodes they use. Respect the Overpass usage policy; check it first.
2. Save the raw response to `data/raw/` so the import is reproducible offline afterwards.
3. Build the graph: split ways at shared nodes, compute lengths with haversine, project to local metres around the bounding box centre, drop disconnected fragments below a size threshold, and report what was dropped.
4. Convert OSM accessibility tags into estimated barriers and attributes (section 4).
5. Print a coverage report: number of walkable edges, total length, share of edges with each accessibility tag. The team will quote this in the written submission to show how thin OSM data is before the audit.
6. Write `data/sites/<name>/graph.json`.

Campus footpaths may be missing from OSM. Provide a simple way to add missing segments: either an edge editor in `/audit` (tap two points) or a `manual-edges.json` file merged at build time. Propose which is quicker.

`scripts/build-pack.ts` merges graph, audit export, places, trips, costs and config into one validated site pack.

Write one test fixture: a tiny Overpass JSON response checked into `tests/fixtures/` so the import is testable without the network.

### 6. Audit (field use, offline)

`/audit` is used on a phone while walking the site with no signal:

- Pick a barrier type, the app suggests the default fix and effect, the auditor adjusts.
- Location from the phone's GNSS (works offline, accuracy shown), snapped to the nearest edge, with a manual "tap on the map" fallback because GPS near buildings is often off by several metres.
- Optional photo, stored locally.
- Mark each walked segment as "checked, no barrier" too. Without this, "no barrier recorded" and "never looked" look the same, and the verified/unknown labels become meaningless.
- Export audit as JSON and CSV; import other teammates' exports and merge them, with duplicate detection by type and distance.
- Provide `templates/audit.csv` too, so the team can audit on paper or in a spreadsheet if the app is not ready in time.

This milestone comes early because the real audit walk must happen in parallel with the rest of the build.

### 7. Routing (offline, profile-specific)

- Dijkstra with a binary heap in `src/core/route.ts`. The reference prototype uses a linear scan; replace it.
- Edge cost for a profile = length × product of penalty multipliers of unfixed barriers on it. A `block` removes the edge.
- Unknown segments: a user setting, "avoid unknown segments" (adds a penalty) or "treat unknown as passable". Default to a moderate penalty, and always show the user when a route uses unknown segments.
- Baseline: the shortest walking route ignoring all barriers.
- A trip is **passable** for a profile if a route exists and its cost is at most `detourRatio × baseline length` (default 1.5, configurable). Otherwise it is **blocked**. Explain this choice in `docs/METHOD.md`.
- Return for each route: node path, length, cost, the list of segments with their confidence label per profile, the barriers passed (penalties) and the crossings used.

### 8. Metrics (the numbers the submission quotes)

Implement in `src/core/metrics.ts`, each with a unit test on a hand-computed toy graph:

1. **Barriers found**: total, by type, by profile affected, by verification status, and how many affect both groups.
2. **Trips blocked**: per profile and combined, count and weighted, for each trip set.
3. **Trips unlocked per dirham**: for a fix or a plan, (weighted trips that become passable) ÷ cost in AED. Also show per 10,000 AED, which reads better.
4. **Fixes helping both groups**: a fix that makes at least one trip passable, or measurably shorter, for both profiles. Flag these in every list and count them.
5. **Uncertainty range**: compute metrics twice, with unknown segments treated as passable (optimistic) and as blocked (pessimistic), and show both. This is what makes the verified/estimated/unknown labels mean something to the owner, and judges will like the honesty.
6. **Audit coverage**: share of edges walked and checked.

### 9. Fix ranking

- Starting point: the reference prototype's greedy ranking (best gain per AED, with a pair check when no single fix helps on its own), extended to two profiles.
- Objective: weighted passable trips summed over profiles, with profile weights in config (default equal). Also show each step's gain per profile separately, so a fix helping only one group is visible.
- Budget slider: produce the ranked plan within the budget and the curve of trips unlocked versus cumulative cost.
- Performance: the campus graph may have a few thousand edges and dozens of barriers. Re-routing every trip for every candidate fix may be slow. Measure first. If needed, run single-source Dijkstra once per distinct origin, only re-score trips whose route could change, and move ranking into a Web Worker. Report timings.
- Correctness: greedy is a heuristic for a budgeted selection problem. Add a test that compares greedy to brute force on a small instance (up to about 12 candidate fixes) and report the gap honestly in `docs/METHOD.md`.

### 10. Owner dashboard (`/owner`)

The screen the video demo is built around. Keep it to one page:

- Headline numbers: barriers found, trips blocked (per profile), trips unlocked by the plan, plan cost, AED per trip unlocked, fixes helping both groups, the uncertainty range.
- Budget slider and profile weights.
- Map: network, barriers numbered and shaped by type, colour and line style for verified/estimated/unknown, a selected trip shown before and after the plan for each profile.
- Ranked fix list with "helps both groups" badges, cost, cost source and verification status.
- Trip table: each trip, passable today and with plan, per profile.
- Exports: CSV of the ranked plan, JSON of all metrics, and a print stylesheet so the page prints as a clean report for a facilities manager.
- A persistent SIMULATED banner whenever the loaded pack contains simulated data.

Reuse the reference prototype's visual language (access-sign blue, tactile-paving yellow for barriers, Atkinson Hyperlegible) unless there is a reason not to.

### 11. ButterflyNAV (`/nav`)

Designed for both profiles, and usable without looking at the map:

- Choose profile (wheelchair, BLV) and preferences (avoid unknown segments, maximum detour).
- Choose start and destination from a searchable list of places. "Use my location" is a helper, not the main input, because GPS accuracy on campus is limited.
- Route summary first, in text: length, estimated time, number of crossings, and "X% of this route is verified, Y% estimated, Z% unknown".
- Step-by-step directions as a list, each step with distance, turn, landmark if any, and the segment label, for example "Cross the service road at the signalised crossing. No audible signal. Verified 11 Dec."
- For BLV: everything reachable by screen reader (VoiceOver, TalkBack), aria-live updates, large touch targets, optional speech via the Web Speech API. Speech availability offline depends on the device's installed voices, so detect it and fall back to text; note this in `docs/OPEN_QUESTIONS.md`. Vibration is not available on iOS Safari; do not rely on it.
- The map is secondary for BLV users and primary for wheelchair users; both views show the same route.
- If no passable route exists, say so clearly, show the best partial option and which barrier blocks it, and link to the fix that would unlock it (this is the bridge between the two halves of the product).
- A short, visible note that this is a prototype decision aid and does not replace a cane, guide dog, orientation and mobility training or personal judgement.

### 12. Seed and sample data

- Create a small **simulated** sample site (it can adapt the reference prototype's invented campus) so the app runs before the real audit exists. Mark it with `provenance: "simulated"` at every level and show the SIMULATED banner.
- Unit costs: create `data/unit-costs.json` with each fix type, unit, cost in AED and a `source` field. Start every entry as `"placeholder: unsourced"`. The team will research real figures; do not fill them from memory.
- When the real audit is loaded, the simulated pack must not mix into it.

### 13. Tests

Must have:
- Schema validation accepts the sample pack and rejects broken ones with readable errors.
- OSM import from the fixture: correct node and edge counts, lengths, tag-derived barriers.
- Routing: known shortest paths on a toy graph; block and penalty behave as specified; unknown-segment setting changes the route as expected.
- Metrics: every metric in section 8 against hand-computed values.
- Ranking: greedy versus brute force on a small instance; "helps both groups" flag correct.
- End to end (Playwright): load the app, go offline, reload, compute a route and a ranked plan.
- Accessibility: axe checks on `/owner`, `/nav` and `/audit` with no serious violations.

Should have:
- A manual screen reader checklist in `docs/A11Y_CHECKLIST.md` for the team to run on a real phone.

### 14. Documentation the team will reuse in the written submission

- `docs/METHOD.md`: data sources, profile matrix, confidence rule, passable definition, metrics, ranking algorithm and its limits.
- `docs/DECISIONS.md`: decision log.
- `docs/OPEN_QUESTIONS.md`: everything unverified (costs, thresholds, standards, device capabilities).
- `docs/REUSE.md`: how another campus or city runs the process: import OSM, audit, build pack, open the app. This backs the scalability claim.
- `README.md`: how to install, run, test, build and load a different site. Include an "AI use" section stating which tools were used and for what, which the team can adapt for the submission.

### 15. Milestones

Work through these in order. Each item ends with a summary and a pause for review. Items marked **Cut line** are where to stop if time runs short: everything above a cut line must be finished and demoable before anything below it starts.

**M0. Setup**
- [ ] Propose repo structure, packages and the zod schemas; wait for approval
- [ ] Scaffold Vite + React + TS + PWA, Vitest, Playwright; self-hosted font
- [ ] App loads and shows an empty shell offline after first load

**M1. Audit can start (do this first, the walk depends on it)**
- [ ] `templates/audit.csv` and the barrier type list
- [ ] `/audit` form with GNSS, snapping fallback, "checked, no barrier", photo, export/import
- [ ] Simulated sample site pack

**M2. Core engine**
- [ ] OSM import script with fixture test and coverage report, run on the pilot bounding box
- [ ] Profiles config and barrier effect matrix
- [ ] Heap-based routing with profile costs and unknown handling
- [ ] Metrics with unit tests
- [ ] Two-profile greedy ranking with brute-force test and timings

**Cut line A: minimum submittable engine.** Metrics can be printed from the command line for the sample and the pilot.

**M3. Owner dashboard**
- [ ] Headline numbers, budget slider, ranked list with both-groups badges
- [ ] Map with confidence styling and before/after route
- [ ] Trip table, CSV/JSON export, print view, SIMULATED banner

**Cut line B: demo-ready for the video.** The owner flow works end to end on real audit data.

**M4. ButterflyNAV**
- [ ] Profile and preference selection, place search
- [ ] Text-first route summary with verified/estimated/unknown shares
- [ ] Step list with segment labels; no-route explanation linked to the unlocking fix
- [ ] Screen reader pass; optional speech with fallback

**M5. Real data**
- [ ] Merge all teammates' audit exports, resolve duplicates
- [ ] Add missing campus paths
- [ ] Sourced unit costs replace placeholders where found; the rest stay labelled
- [ ] Build the real pilot pack; record final metrics, including the uncertainty range, in `docs/RESULTS.md`

**M6. Hardening and freeze**
- [ ] Playwright offline test and axe checks pass
- [ ] Docs complete (METHOD, REUSE, OPEN_QUESTIONS, README with AI use)
- [ ] Code freeze by 12:00 UAE time on 12 Dec, leaving time for the video and written submission

**Stretch (only if everything above is done)**
- [ ] Offline vector basemap (PMTiles)
- [ ] Export audit as OSM-compatible tags for contribution back to OpenStreetMap (following OSM's import guidelines)

### 16. What to flag

At the end of each milestone, list:
- anything you could not verify (facts, prices, standards, API behaviour on real devices)
- any assumption that changes the headline numbers
- any risk to the deadline, with a proposed cut

Start now with M0: read `CLAUDE.md` and the reference prototype, then propose the repo structure, packages and schemas, and wait for approval.
