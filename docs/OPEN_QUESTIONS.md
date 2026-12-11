# Open questions

Anything not verified in a working session: facts, prices, standards, behaviour on real devices.
Each entry says what is unknown, why it matters, and how to close it.

## Devices and platform

- **Is the app installable with only an SVG icon?** The manifest lists a single `icon.svg` (`sizes: any`).
  Not checked whether Android Chrome and iOS Safari offer "Install" / "Add to Home Screen" with an SVG-only icon,
  or need 192/512 px PNGs. Matters only for the "installable" claim; offline use works without installing.
  Close by trying on one Android and one iOS phone; if needed, add PNGs (cut list item 4).
- **Do the colour pairs meet WCAG 2.2 AA?** Partly closed (2026-12-10). The shell's text pairs were measured
  with the WCAG formula and all pass 4.5:1; the lowest is mute text on panel, 5.72:1 (light) and 7.15:1 (dark).
  axe passes on every route in light and dark mode. Still open: colours added later for barriers, confidence
  styling and routes on the map (must also pass 3:1 against the map background). Close in M3/M6.

## Data sources and usage policies

- **Exact usage limits of the main Overpass instance (overpass-api.de).** Its policy page
  (https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/) blocked automated fetching on
  2026-12-10, so it has not been read. The OSM wiki page "Overpass_API" (read 2026-12-10) says the main instance
  allows "one-off manual queries", gives no numeric limits, and calls use in apps "strongly discouraged".
  Alongside only queries Overpass from the one-time import script, never from the app. Close by reading the
  FOSSGIS page in a browser before running the import.
  The Nominatim policy (read 2026-12-10) requires at most 1 request per second, an identifying User-Agent and
  caching. Only one lookup was made.

## Audit method

- **Which app shows GPS coordinates offline on each teammate's phone?** Not tested. Each auditor should check
  one in airplane mode before the walk (docs/AUDIT_GUIDE.md "Before you go").
- **How far off is phone GPS near campus buildings?** Unknown; "several metres" is an assumption, not a measurement.
  The audit records `gps_accuracy_m` and a `location_note` for each row. Close by comparing a few recorded points
  with the mapped paths after the first walk.
- **Barrier type definitions are the team's own wording**, not taken from a standard or reviewed by disabled people.
  Close by asking a disability services office or a wheelchair user / BLV pedestrian to review the list.
- **Excel and Arabic text:** saving as plain "CSV" (not "CSV UTF-8") may lose non-Latin characters. Not tested on the
  team's Excel version. The guide tells auditors to use CSV UTF-8.
- **Maximum snap distance (25 m) and duplicate radius (10 m) are placeholders: unsourced.** Starting guesses, not
  measured. In a dry run with 300 random points inside the campus box, 67 were more than 25 m from any mapped path
  (buildings, open ground), as expected for random points. Close by looking at the warnings from the first real walk:
  real barriers flagged as "far from any path" mean either the radius is too small or OSM is missing a path.

## Profiles, thresholds and costs

- **Maximum ramp gradient 8.33 % (1:12) and minimum clear width 90 cm** are common reference values, **not verified
  as UAE requirements**. Candidate source to check: the Dubai Universal Design Code. Until read, both stay
  "placeholder: unsourced" in `data/profiles.json`.
- **Block gradient 12 %** is a placeholder with no source at all.
- **Penalty levels** (25 / 75 / 200 m added; ×1.25 / ×2 / ×3) and the unknown-segment penalty (low) are
  placeholders. They change which trips count as passable, so report results at both ends of a range.
- **Detour ratio 1.5** is carried over from the reference prototype; no source.
- **The effect matrix** is the build prompt's starting proposal and has not been reviewed by wheelchair users or
  blind or low-vision people. Each cell's note says so.
- **Unit costs:** six are the reference prototype's placeholders ("not quotes"). Five have no number yet and are
  left out of ranking: tactile paving, audible signal retrofit, head-height fix, shoreline guide (per metre),
  "other". The team needs a citable source for each before any cost is quoted.
- **Bent-stretch ratio (2×) is a placeholder: unsourced.** A checked or barrier stretch whose path is more than twice
  the straight-line distance between its ends is flagged. Tune after the first walk.
- **"Helps" threshold (10 % cost drop) is a placeholder: unsourced.** It decides which fixes count as helping a
  group when they do not unlock a trip outright.
- **Penalty sensitivity is not measured.** Trips blocked depend on the placeholder penalty sizes; halving and doubling
  them was planned and deferred (DECISIONS.md, M2 item 4).

## Desk audit (decided 2026-12-10: the pilot audit is done from a desk)

- **Terms of use of the imagery the team uses.** Not read in this session. Before the submission, check that the
  terms of each street-level or aerial imagery service allow noting barriers from it for this project, and never
  copy from it into OpenStreetMap unless that source is explicitly permitted for OSM.
- **How accurate a desk audit is.** Unknown. Kerb heights, gradients, audible signals and head-height hazards are
  mostly not visible from imagery; the dates of the imagery used should be noted per record. If anyone can visit
  even one stretch, comparing desk and on-foot records there would give a first measure.

## Route page (M4)

- **Step wording has not been tested with blind or low-vision people or wheelchair users.** Turn words, compass
  directions, distances rounded to 5 or 10 m and the confidence sentences are the team's guesses at what is useful.
- **Walking speed (1.0 m/s) is a placeholder,** not measured for either group.
- **Read aloud offline:** the Web Speech API's voices depend on the device. Some voices need a network connection;
  whether a phone with no connection can read the steps aloud is not tested.
- **"Use my location" accuracy on campus** is not measured. A location more than 25 m from any path is refused.
- **Tested only in desktop Chromium** (Playwright and axe). Not yet tried with VoiceOver on iOS or TalkBack on Android.
- **"Blocked here" granularity:** the whole step is blocked. Whether people would rather mark a point on the map is
  untested.
- **User reports and privacy:** the notes box asks for no names or personal details, but nothing enforces it. The
  team should read reports before sharing an audit file.
- **False or stale reports:** anyone using the app can save one. They stay out of the figures until the team reviews
  and imports them, but there is no way yet to tell how many reports are wrong.

## AUS places (from docs/aus-places-trips.json, 2026-12-10)

- **Resolved 2026-12-11: the men's halls guess.** It was 259 m from the nearest men's hall (by the Sports Complex,
  across the road from the halls). It is replaced by four named men's halls; see the next section.
- **20 of 28 entrance locations to confirm**: assigned to a building from the schematic campus map or a screenshot,
  or estimated (±20–40 m). See the Places table in /owner.
- **Residential hall ramps:** the AUS Residential Halls page says each hall has a ramp at its entrance (a university
  claim). The team set every hall to "unknown" on 2026-12-11; the claim is kept in each hall's note. Either way it
  counts as not known in the figures.

## Residential halls (from the team's Google Maps screenshot, 2026-12-11)

The team cannot visit campus, so every check below is a desk audit, logged as estimated.

- **Which building is which comes from a Google Maps screenshot's labels**; every coordinate is from OSM. Google's
  terms limit using Maps content to make other data, and its imagery is © Airbus/Maxar, so never copy anything
  from it into OpenStreetMap. The screenshot was removed from the repository and its history on 2026-12-11.
  **Confirm via desk audit (Street View):** that each of the eight halls is the building its label suggests.
- **Five halls have no door mapped** (GH Men, KL Men, PQ, MN, IJ Women): the point is on the building where it is
  nearest a footpath junction, and the main door may be on another side. **Confirm via desk audit (Street View):**
  where each main door is.
- **Three mapped doors** (AB, CD and GH Women, OSM `entrance=yes`). **Confirm via desk audit (Street View):** that
  each is the main door.
- **The unlabelled fifth residence complex** (OSM relation 2763533, south of AB Women, beside the Sharjah Co-op)
  stays unnamed and has no place or trips (team decision, 2026-12-11).
- **Skipped for now** (team decision, 2026-12-11): "E & F Men Dorm", "AB Dorms" and "Block L2", which the screenshot
  also labels on the men's side. They have no places or trips.
- **Two trips were added** so each men's hall has two: Dorm MN to SBA (residence to class) and Dorm MN to Student
  Center (daily services). The team should confirm they are trips that matter.

## Restyle (Prompt A)

- **Screenshots and axe ran in desktop Chromium only** (390 × 844 and 1336 × 904 viewports), not on real phones.
- **Step-by-step mode is untested with screen readers.** It relies on a polite live region for each new step;
  NVDA, VoiceOver and TalkBack may read it differently. Try it with at least one before the demo.
- **The sticky save bar on /audit is untested on a real phone keyboard.** With the on-screen keyboard open, the bar
  and the keyboard together may cover the field being typed in, even with the scroll padding.
- **The single route colour relies on line patterns** to show verified / estimated / unknown. Nobody with low
  vision has said whether the dotted and dashed patterns are easy to tell apart at phone size.

## Live navigation and satellite imagery (2026-12-11)

- **Esri licence not read.** The World Imagery item page says the layer is under the Esri Master License Agreement.
  I have not read that agreement. Read it (or use a basemap whose terms the team has read) before the imagery is
  shown to judges. The layer is offered only when the build has a key (VITE_ESRI_KEY) and is off by default.
- **The keyed tile URL is not confirmed.** Esri's developer pages read on 2026-12-11 document API keys for the Static
  Basemap Tiles and Basemap Styles services, but give no World Imagery raster tile template for a key. The app
  uses `ibasemaps-api.arcgis.com/.../World_Imagery/MapServer/tile/{z}/{y}/{x}?token=KEY`; that host answers
  "Token Required." without a key, but it has not been tried with a real key. If it fails, the page shows the plain
  map and says the imagery could not be loaded. Try it once with the team's key before the demo.
- **The key is public once built.** Vite puts VITE_ESRI_KEY into the JavaScript, so anyone using the app can read
  it. Esri recommends referrer restrictions; set them, and give the key basemap access only. Usage beyond the free
  tiles (2 million a month on Esri's Basemap Styles page) is charged to the key's account.
- **Esri attribution wording** beyond the service's own credit line (for example "Powered by Esri") could not be
  confirmed: the attribution page came back empty.
- **Privacy with imagery on:** tile requests tell Esri which area is being viewed, which while following is roughly
  where the person is. The page says so when the layer is on. Whether that is acceptable for disabled users' trips
  is the team's call.
- **GPS accuracy on campus is not measured.** Every live-navigation threshold (20 m off route, 2 fixes, 30 m
  accuracy, 8 m step reach, 10 m arrival, 10 s between reroutes, 20 m announcement) is a placeholder. On a real
  phone between buildings, 20 m may reroute too often or too late; nobody has walked it.
- **Live navigation is untested on real phones**, with real GPS, with a screen lock, or with VoiceOver or TalkBack.
  It ran in desktop Chromium only, with stand-ins for the GPS, the imagery and the screen wake lock. The wake lock
  (Screen Wake Lock API) is requested while navigating; browsers without it, or that refuse it (for example in
  low-power mode), may still lock the screen, and the banner says so. Not checked on iOS Safari.
- **The map is north up,** not turned to the direction of travel as many navigation apps do. Nobody has said which
  is easier for low-vision users.
- **Rerouting starts from the nearest junction,** reached along the path the person is on. On a long path segment
  that junction can be behind them; the lead-in to it is drawn as unknown (dotted) and counted in step 1.
- **Contrast over imagery is checked against any colour,** using the two-colour outline rule in `npm run contrast`.
  The barrier markers (3.30:1) and the start and end dots in dark mode (3.08:1) pass with little margin.
- **Map panning is by drag only.** Keyboard users have Follow, Show whole route and Zoom, and the banner says
  everything in words, but cannot move the map by keyboard.

## Official building names (from the AUS campus map, 2026-12-11)

- **OSM maps several numbered buildings as one outline.** Buildings 7, 8, 10 and 11 share one outline, and so do
  the Student Center, Food Court, 4, 5 and 9. Which door belongs to which numbered building was matched from the
  official map's layout, which is an oblique drawing, not to scale. The least certain matches: Physics (7) and
  Chemistry (8), which could be swapped, and Architecture, Art and Design 2 (5), whose point may be on building 4
  or 9. Confirm by desk audit (Street View).
- **No doors are mapped** for Architecture, Art and Design 2, the Food Court, the New Academic Building or College of
  Engineering 1 and 2 (one shared outline). Their points are on the right outline, near a path junction, but may be
  on the wrong side or on the neighbouring building.
- **Building 1 is named "Main Building"** (team decision); the map's label "Main Building Auditorium" is kept as
  another name.
- **Not added as a place:** the Chemical Store.


## Place comboboxes on the route page (2026-12-11)
- **Not tried with a real screen reader** (VoiceOver on iPhone or Mac, TalkBack, NVDA, JAWS). Tested only with
  automated checks (axe, roles and states in Playwright) in desktop Chromium. Support for `aria-activedescendant`
  and for group labels inside a listbox differs between screen readers and browsers; check that the highlighted
  option and the result count are read out on the team's phones.
- **The category synonyms** (residence, hall, mosque, health, food…) are our guess at what people type. Check them
  with users.
- **On a phone the open list can run below the screen edge**; the page scrolls to show it. Check this with the
  on-screen keyboard open.

## Interactive map (MapLibre), added 2026-12-11
- **Not tried on real phones:** pinch, twist and drag were tested only with a desktop mouse in Chromium.
  Check on the team's iPhone and Android phones, including how the map scrolls with the page.
- **WebGL on older or low-end phones:** those without it get the SVG map; how many of the team's
  target users that affects is unknown.
- **Screen readers with the map area:** the map is a focusable region with a name and description. It has
  not been tried with VoiceOver, TalkBack or NVDA, which may read it differently.
- **The big map layouts on real phones (added with the bigger map):** the 60% map with the sheet, full
  screen and full-screen live navigation were checked in desktop Chromium at phone size only. On iPhone,
  check that the sheet scrolls smoothly over the map, that the browser's own toolbars do not hide the
  bottom bar (the layout uses `dvh` units and safe-area insets), and that dragging the map does not also
  scroll the page.
- **Screen readers in full screen:** the rest of the page is made inert while the map or live navigation
  covers it. Not yet tried with VoiceOver or TalkBack.
- **Smooth live position:** frame rate and battery use on real phones are not measured, and pinch
  while the camera is following has not been tried on a touch screen.
