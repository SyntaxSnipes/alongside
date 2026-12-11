# ButterflyNAV: design spec from the reference + Claude Code prompts

> The app was renamed **Alongside** on 2026-12-11. This brief keeps its original wording, including the old name,
> as a record of what was asked.

Source: 18 PNG mockups (mobile 390x844, desktop 1336x904). Hex values below were sampled from the image pixels, not guessed. The reference shows a light theme only; the dark theme here is derived and checked.

## 1. Colour tokens (light, sampled)

| Token | Hex | Used for in the reference |
|---|---|---|
| `--bg` | `#F8F7FC` | Page background (very light lavender) |
| `--surface` | `#FFFFFF` | Cards, inputs, table rows |
| `--ink` | `#1D1932` | Headings, body text |
| `--ink-muted` | `#555169` | Subtitles, helper text, table headers, footers |
| `--primary` | `#38277B` | Primary buttons, active chips, eyebrow labels, links, icons |
| `--primary-route` | `#5335A9` | Route line on the map |
| `--primary-tint` | `#EDE8FF` | Icon tiles, soft chips, info notices, selected nav pill |
| `--primary-tint-2` | `#F0EDF4` | "In review" badge background |
| `--nav-dark` | `#231849` | Desktop sidebar, dark hero banner |
| `--nav-dark-2` | `#34265B` | Sidebar footer card |
| `--nav-label` | `#DCD4F6` | Sidebar section label text |
| `--accent-lime` | `#DAF88C` | Logo tile, "Step-free route" pill, step numbers, eyebrow on dark |
| `--success` | `#34521A` on `--success-bg` `#EEF7DB` | "Fixed" badge, verified icon tiles |
| `--danger` | `#8C254B` on `--danger-bg` `#FBE6ED` | "High" priority, barrier alerts, "Needs improvement" |
| `--border` | `#E4E0EC` | Card and divider borders (decorative) |
| `--map-land` | `#EBEDF0` | Map blocks |
| `--map-park` | `#DCEBCD` | Map parks |
| `--map-water` | `#D4E5F5` | Map water |
| Chart ramp | `#38277B`, `#6247A5`, `#785EB8`, `#8A73C4` | Bars, darkest = largest |

## 2. Contrast check (WCAG 2.x)

Passes (text >= 4.5:1): ink on bg 15.9, muted on bg 7.1, muted on white 7.6, primary on bg 11.3, primary on tint 10.1, white on primary 12.0, white on nav-dark 16.2, nav-label on nav-dark 11.4, lime on nav-dark 13.7, nav-dark on lime 13.7, danger on danger-bg 7.1, success on success-bg 8.0.

Route line: `#5335A9` is 7.3:1 on `#EBEDF0` and 8.6:1 on white, so it clears the 6.5:1 route rule. `#38277B` is 10.3:1 if you want more.

Fails, with fixes:

| Colour | Problem | Ratio | Fix |
|---|---|---|---|
| `#E4E0EC` border | Fails 3:1 for inputs, toggles, checkboxes (WCAG 1.4.11) | 1.3 | Keep for card dividers only. Form-control borders: `#7D7A90` (4.2) |
| `#D4CFDE` toggle "off" track | Fails 3:1 | 1.5 | `#8A8897` track (3.5) or keep light track plus a `#7D7A90` 1px border, and show "On"/"Off" text |
| `#8A8897` placeholder text | Fails 4.5:1 | 3.5 | `#6A677C` (5.5 on white). Never put required info in placeholders |
| `#9B93BD` on `#38277B` (button icon/secondary text) | Fails 4.5:1 | 4.2 | `#C9C2E8` (7.1) |
| `#8A73C4` lightest chart bar vs tint track | OK for graphics (3.3) but too weak for a route line | 3.3 | Never use the ramp for route lines. Bars must always have the number label next to them (they do in the reference) |
| `#DAF88C` lime | 1.1:1 on light backgrounds | 1.1 | Only as a background with `#231849`/`#38277B`/`#34521A` text, or as text on `--nav-dark`. Never as text or a line on light surfaces |

## 3. Dark theme (derived, checked)

| Token | Hex | Check |
|---|---|---|
| `--bg` | `#16112C` | |
| `--surface` | `#1F1840` | |
| `--ink` | `#EDE8FF` | 15.3 on bg |
| `--ink-muted` | `#B4AECD` | 7.8 on surface |
| `--primary` (text/links) | `#C4B5FD` | 9.0 on surface |
| primary button | bg `#C4B5FD`, text `#1D1932` | 9.2 |
| `--primary-tint` | `#2E2560` with `#C4B5FD` text | 7.3 |
| `--danger` / bg | `#F4A6C0` on `#3D1528` | 8.3 |
| `--success` / bg | `#B8E07A` on `#1F2E10` | 9.6 |
| `--accent-lime` | `#DAF88C` | 14.1 on surface |
| route line | `#B9A6FF` | 6.9 on map `#2A2350`, 7.9 on surface |
| form borders | `#8A84AD` | 4.7 on surface |
| card borders | `#4A4180` (decorative only) | |

## 4. Typography

The mockups use a geometric grotesque that looks like Inter. No external fonts or CDN are allowed, so either bundle Inter locally (OFL licence, e.g. the `@fontsource-variable/inter` package so the files ship in the build, no network) or use this stack: `Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`.

| Role | Size / line height | Weight | Notes |
|---|---|---|---|
| Page title (desktop) | 36/44 | 700 | letter-spacing -0.02em |
| Screen title (mobile) | 32/38 | 700 | -0.02em |
| Big number (stat, ETA) | 30/36 | 700 | tabular numbers |
| Section title | 20/28 | 700 | |
| Card title | 16/22 | 600 | |
| Body | 15/22 | 400 | |
| Helper / table cell | 13/18 | 400-500 | |
| Eyebrow | 11/16 | 700 | uppercase, letter-spacing 0.06em, `--primary` |
| Table header | 11/16 | 600 | uppercase, `--ink-muted` |
| Badge | 12/16 | 600 | |

## 5. Spacing, radius, elevation

- 4 px base grid. Common gaps: 8, 12, 16, 20, 24, 32.
- Page padding: 20 px mobile, 28 px desktop content area. Sidebar 224 px wide, padding 20.
- Card padding 16 (stat cards, list rows) to 20-24 (panels). Gap between cards 12-16.
- Radius: cards 12-14, inputs and secondary buttons 12, primary buttons 14-16 (56 px tall on mobile, 40 px on desktop), chips and badges 999 (pill), icon tiles 8-10.
- Elevation: almost flat. Cards are white on `--bg` with a 1px `--border`. No heavy shadows; optional `0 1px 2px rgba(29,25,50,.04)`.
- Touch targets 44 px minimum (the reference uses 44-56).

## 6. Components

- **Sidebar (desktop)**: `--nav-dark` background. Logo tile (lime square, dark icon) + wordmark in white. Uppercase section label in `--nav-label`. Nav items white text with outline icon; active item is a `--primary` filled pill. Workspace card pinned at the bottom on `--nav-dark-2`.
- **Top bar (desktop)**: breadcrumb (muted, chevron, current in ink bold) on the left; secondary button (white, bordered, calendar icon, chevron) and primary button (filled `--primary`, white text, icon) on the right.
- **Page header**: eyebrow ("AREA / SECTION") then H1 then one-line muted description.
- **Stat card**: white card, label top-left, round-cornered icon tile top-right (tint background, icon in the matching strong colour), big number, muted caption. Icon tile colours carry meaning only alongside the label text.
- **Bar list**: label column, bar on a `--primary-tint` track, numeric value right-aligned. Pill tag "AGGREGATE VIEW" top-right. Info notice below: tint background, shield icon, primary text.
- **Category list** ("What needs attention"): rows on `--bg`, icon tile, title + subtitle, count right-aligned bold.
- **Table**: header row on `--bg` with uppercase muted headers, rows separated by 1px `--border`, badges for priority and status (text always says the value, e.g. "High", "Fixed").
- **Badges**: pill, 12 px semibold. High = danger pair, Medium = primary on tint, New = primary on tint, In review = primary on `#F0EDF4`, Fixed = success pair.
- **Chips / filters**: pill, selected = `--primary` fill with check icon and white text; unselected = tint fill with primary text and icon.
- **Segmented choice** (Accessible / Needs improvement): two large bordered tiles; selected state uses the danger or success pair plus an icon and a 1.5px border, not colour alone.
- **Map card**: radius 16, land `#EBEDF0`, white roads, park green, water blue. Floating labels are white pills with icon; destination and start markers are `--primary` pills with white text and icon. A lime "Step-free route" pill top-left.
- **Route summary**: big ETA ("8 min") + distance pill on tint; a white card with check row ("Step-free, curb cuts along route") and next-turn row; a danger-pair alert row for barriers avoided; a muted line with a download icon for offline status; full-width primary button.
- **Turn banner** (active nav): `--nav-dark`/`--primary` card, lime icon tile with the arrow, lime eyebrow "IN 80 METERS", big white instruction.
- **Form**: label 16/600 ink, white input with 12 radius, muted helper text; privacy notice in tint box with shield icon; sticky bottom primary button with a muted line under it ("Offline? Your report will send when you reconnect.").
- **Bottom tab bar** (mobile only): 4 tabs, outline icons with labels; active tab has a tint pill behind icon+label.
- **Footer** (desktop): muted small text left ("Illustrative data, no individual profiles shown"), primary link right.

## 7. Layout patterns

- Desktop dashboard: fixed left sidebar + fluid content max ~1080 px. Row of 4 stat cards, then a 2-column row (wide chart card ~60%, side list ~40%), then a full-width table card.
- Mobile: single column, 20 px gutters, sticky bottom primary action, bottom tab bar.
- Screen flow banner: dark hero card with lime eyebrow; numbered rows with lime number tiles and step chips (first step filled primary, others tint) joined by arrows.

---

## Prompt A: paste into Claude Code (restyle /owner, /nav, /audit)

```
Restyle ButterflyNAV's three pages to match a new visual reference: the owner dashboard (/owner), the route page (/nav) and the audit form (/audit). Keep all behaviour, data flow, routes and tests. This is a visual change only.

Design spec: read wed-hackathon/butterflynav/design-spec-and-prompts.md (sections 1 to 7) if I have copied it into the repo; otherwise use the tokens below.

1. Tokens. Create or replace one CSS variables file (light + dark via prefers-color-scheme and a [data-theme] override) with these exact values.
   Light: --bg #F8F7FC; --surface #FFFFFF; --ink #1D1932; --ink-muted #555169; --primary #38277B; --primary-tint #EDE8FF; --primary-tint-2 #F0EDF4; --nav-dark #231849; --nav-dark-2 #34265B; --nav-label #DCD4F6; --accent-lime #DAF88C; --success #34521A; --success-bg #EEF7DB; --danger #8C254B; --danger-bg #FBE6ED; --border #E4E0EC (decorative only); --control-border #7D7A90; --placeholder #6A677C; --map-land #EBEDF0; --map-park #DCEBCD; --map-water #D4E5F5; chart ramp #38277B #6247A5 #785EB8 #8A73C4.
   Dark: --bg #16112C; --surface #1F1840; --ink #EDE8FF; --ink-muted #B4AECD; --primary #C4B5FD (primary button: bg #C4B5FD, text #1D1932); --primary-tint #2E2560; --danger #F4A6C0 on #3D1528; --success #B8E07A on #1F2E10; --accent-lime #DAF88C; --control-border #8A84AD; --border #4A4180; --nav-dark #120D26.
   Route line colours: keep our current route colours if they already meet 6.5:1 against the map background in both themes; if you switch to the reference, use #5335A9 (light, 7.3:1 on #EBEDF0) and #B9A6FF (dark, 6.9:1 on #2A2350). Verify with a contrast script and print the ratios.
   Never use #DAF88C as text or a line on light surfaces (1.1:1). Only as a background behind dark text, or as text on --nav-dark.

2. Type. No external fonts or CDN. Bundle Inter locally (e.g. @fontsource-variable/inter, imported so the font files ship in the build) or fall back to: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif. Scale: H1 36/44 700 (-0.02em) desktop, 32/38 mobile; big numbers 30/36 700 tabular-nums; section 20/28 700; card title 16/22 600; body 15/22; helper 13/18; eyebrow 11/16 700 uppercase 0.06em in --primary; badge 12/16 600.

3. Shape and spacing. 4 px grid. Cards: white on --bg, 1px --border, radius 12-14, padding 16-24, gaps 12-16, no heavy shadows. Pills/chips/badges radius 999. Primary button filled --primary with white text, radius 14, 56 px tall on mobile and 40 px on desktop. Touch targets >= 44 px. Form controls use --control-border (3:1+) and --placeholder; never put required info in placeholders. Toggles show On/Off text, not colour alone.

4. /owner (desktop dashboard). Left sidebar 224 px on --nav-dark: lime logo tile + "ButterflyNAV" wordmark in white, uppercase section label in --nav-label, nav items with outline icons, active item as a --primary pill, workspace card at the bottom on --nav-dark-2. Content: breadcrumb top-left; date-range secondary button and "Export" primary button top-right; eyebrow "AUS CAMPUS / ACCESS AUDIT", H1, one-line muted description. Row of 4 stat cards (label, icon tile top-right, big number, muted caption). Then a 2-column row: left the fix ranking as a labelled bar list (bars on a tint track, value right-aligned, darkest bar = top rank, every bar has its number), right a "What needs attention" category list (icon tile, title, subtitle, count). Then a full-width table of barriers/fixes with uppercase muted headers and pill badges. Badges always show their word ("High", "Medium", "Fixed", "Unknown"); colour is a second cue only. Collapse the sidebar to a top bar under 900 px.

5. /nav (route page, mobile-first). Eyebrow "BUTTERFLYNAV / DIRECTIONS", destination as H1, muted "From <start>". Map card radius 16 with land #EBEDF0, white paths, start/destination markers as --primary pills with white text and icon, a lime "Step-free route" pill top-left when the route is fully verified. Under the map: big ETA + distance pill on tint; a white card with a check row and the next-turn row; a --danger-bg alert row for barriers avoided; a muted offline status line with an icon; full-width primary "Start" button. Turn banner during navigation: dark card, lime icon tile with the arrow, lime eyebrow ("IN 80 METERS"), big white instruction.

6. /audit (form). Eyebrow, H1 "Audit a place", muted subtitle. Location card on tint with pin icon tile, uppercase label, place name, "Change" link. Two large choice tiles ("Step-free" / "Barrier found") with icon + text + border change when selected. Category chips (selected = --primary fill with check icon). Textarea and photo button as white bordered fields. Privacy note in a tint box with shield icon. Sticky bottom primary "Save audit" button with a muted offline line under it.

7. Keep these rules exactly as they are now:
   - No meaning by colour alone: every status has text and/or an icon.
   - Route line patterns stay: solid = verified, dashed = estimated, dotted = unknown, with a legend that names them. Restyle colour/weight only, not the patterns.
   - Text contrast >= 4.5:1, large text >= 3:1, UI controls >= 3:1, route lines >= 6.5:1 in both themes.
   - axe must pass with zero violations on /owner, /nav and /audit in light and dark. Run it and show me the output.
   - Works offline: no external fonts, CDN, icon CDNs or remote images. Use inline SVG icons (outline, 1.75 px stroke).
   - Respect prefers-reduced-motion and visible focus rings (2 px --primary outline, offset 2 px; in dark use --accent-lime).

8. Do not use the name "Waymark" anywhere. The app is ButterflyNAV.

Work page by page. After each page: run the type check, the test suite, axe in light and dark, and the contrast script; take a screenshot at 390x844 and 1336x904; then stop and show me before the next page.
```

## Prompt B: paste into Claude Code (correct the AUS places draft)

```
I have a researched file of AUS campus places and trips: wed-hackathon/butterflynav/aus-places-trips.json (copy it into the repo, e.g. data/aus-places-trips.json). Use it to correct your current places.json draft. Do not overwrite blindly; produce a diff and show it to me.

Rules:
1. Names: use the names from my file. Drop or rename any place in your draft that conflicts (e.g. generic "Building 3"). Keep extra OSM candidates only if they are real named destinations; list them for me rather than adding them silently.
2. Coordinates: my file's "entrance" is the target door, not the building centroid. Snap each one to the nearest walkable path within 25 m in our graph. If a place does not snap within 25 m, do not move it further: flag it in a report.
3. Keep my "coord_confidence", "source", "note" and "step_free_entrance" fields in the output (extend the schema if needed). step_free_entrance stays "unknown" unless my file says otherwise; "reported" means the university claims a ramp and we have not audited it. Do not show "reported" as verified anywhere in the UI.
4. Places marked osm_node_assigned, approx_*, or unverified_100m need a visible "Location to confirm" marker in /owner so we can fix them after our campus walk. The men's halls coordinate is a guess: flag it loudly.
5. Two places share one entrance on purpose (LAN and the Health Center inside it). Keep both.
6. Trips: import the three trip sets with their names and ids. If a trip has no step-free route in our graph, keep it and mark it "no step-free route found" instead of dropping it; those are the trips our fix ranking should unlock.
7. Validate: every trip endpoint exists, ids are unique, all coordinates are inside bbox 25.3027,55.4832,25.3193,55.5007. Print a summary table: place id, snapped distance in metres, confidence.
```
