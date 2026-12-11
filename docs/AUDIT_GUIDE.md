# Audit guide: desk audit and on-foot walk

For teammates auditing the campus with the spreadsheet `templates/audit.csv`, the app's Field audit page, or paper.
**The pilot audit is a desk audit** (next section): the team cannot walk the campus before the deadline.
**Record what you see and measure. Don't decide whether it is "too steep" or "too narrow".** The app applies the
thresholds later, so if a threshold changes, nobody has to walk again.

Stay safe: don't stand in a road to measure, and don't block a path for long.

## How the pilot audit is done: a desk audit

We record barriers and checked stretches **at a desk**, from street-level imagery, aerial (satellite) imagery and
what teammates remember of the campus. That is weaker evidence than a walk, so it is labelled as such everywhere.

- **Every desk row is `estimated`, with `estimate_basis` = `desk_audit`.** In the app, choose "Estimated, not
  checked on site today" and "Desk audit". Never write `verified` for something you did not see on site that day.
- **Say what you used in `notes`, with its date:** "street-level imagery, captured March 2023", "aerial imagery",
  "memory: MA walks this way daily". Imagery can be years out of date; the date tells a reader how far to trust it.
- **Coordinates:** copy them from the map you are viewing (most map viewers show the coordinates of a point you
  select). Leave `gps_accuracy_m` blank. Always add a `location_note`.
- **Record only what the imagery or your memory actually shows. Leave measurements blank** unless someone measured
  them; never guess a number.

| Can usually be judged from the desk | Usually cannot: leave it out, or say "not visible" in notes |
|---|---|
| Steps and whether there is a ramp beside them | Kerb height in cm (whether a kerb is dropped is sometimes visible) |
| Crossings, and whether they have signals | Whether a signal has an audible or vibrating cue |
| Tactile paving at crossings, if the imagery is sharp | Gradient of a slope |
| Broken or missing paving, large obstructions | Clear width in cm, head-height hazards |
| Open plazas with no edge to follow | Temporary closures, works, parked vehicles today |

- **Checked rows from the desk** are allowed, as `estimated` / `desk_audit`. Tick only the aspects you could really
  see (for example `steps;surface;tactile`, not `all`). They make a path **estimated, never verified**.
- **Don't copy anything from commercial imagery into OpenStreetMap.** Whether a given imagery source may be used for
  OSM, or for this project, is an open question (docs/OPEN_QUESTIONS.md).
- If anyone does get on site later, record what they see as `verified` rows in the same way. The two kinds of record
  combine: a path becomes verified only where someone checked it on foot.

## Before you go (on-foot walk)

- [ ] Phone charged; an app that shows your GPS coordinates **works in airplane mode** (test it first).
- [ ] Tape measure (at least 2 m) and a 1 m spirit level, for kerb heights, widths and slopes.
- [ ] Your initials (2 to 4 capital letters) and your number range, e.g. MA-001 to MA-199, so IDs never clash.
- [ ] Today's date in the form 2026-12-11.

## What to write

**One row per barrier, and one row per stretch you walked and checked.** A stretch with no barrier still gets a
`checked` row. Without it, "no barrier here" and "nobody looked" look the same.

| Column | What to write |
|---|---|
| `record_id` | Your initials and the next number: `MA-001` |
| `record_type` | `barrier` or `checked` |
| `date`, `auditor` | `2026-12-11`, `MA` |
| `lat`, `lon`, `gps_accuracy_m` | From your GPS app, or from the map in a desk audit (accuracy blank). Barrier: where it is. Checked stretch: where it starts |
| `to_lat`, `to_lon` | End of a checked stretch, or end of a long barrier (broken paving, steep slope) |
| `location_note` | Words that find the spot if GPS is off: "north kerb of the crossing outside the library" |
| `barrier_type` | An id from the table below. Blank for `checked` rows |
| `gradient_pct`, `clear_width_cm`, `height_cm`, `step_count`, `length_m` | Only what the table says to record. Leave the rest blank |
| `aspects` | `checked` rows only: `all`, or what you looked at, separated by `;` (see below) |
| `verification` | `verified` only if you saw it on site today. `estimated` otherwise: **every desk-audit row** |
| `estimate_basis` | Only for `estimated`: `desk_audit` (imagery and memory, at a desk), `imagery`, `memory`, `osm_tags`, `user_report` (made by the route page's "Blocked here", never typed by an auditor) or `other` |
| `photo_file` | File name of the photo on your phone, e.g. `IMG_1234.jpg` |
| `edge_id` | **Leave blank.** The app fills it in |
| `notes` | Anything else, including a better fix than the obvious one |

Don't write costs or fixes in the costs sense: they come from the cost table later.

## Barrier types

| `barrier_type` | What counts | Record |
|---|---|---|
| `kerb_not_dropped` | A kerb at a crossing or path end that is not lowered to road level | `height_cm`: road to top of kerb |
| `dropped_kerb_no_tactile` | A lowered kerb with no raised tactile paving to warn that the road starts | |
| `steps_no_ramp` | One or more steps with no ramp or lift on that route | `step_count`; notes: handrail yes/no, tactile at top and bottom yes/no |
| `slope_steep` | A noticeably steep stretch of path | `gradient_pct` at the steepest part, `length_m`; notes: landings yes/no |
| `broken_paving` | Cracked, lifted, missing or uneven paving, holes, loose gravel | `length_m` |
| `narrow_or_obstruction` | Path narrowed by its edges or by an object (bollard, bin, parked car, plant) | `clear_width_cm`: narrowest gap; notes: what the object is |
| `head_height_obstruction` | Something sticking out above the ground that a cane would miss (branch, sign, open window) | `height_cm`: ground to lowest point of the object |
| `signal_no_audible` | A signalled crossing with no sound or vibration telling you when to cross | notes: push button yes/no; locating tone only yes/no |
| `uncontrolled_crossing` | Crossing a road where vehicles drive, with no signal | notes: zebra markings yes/no; speed humps yes/no |
| `no_shoreline` | An open area with no wall, kerb or grass edge to follow with a cane | `length_m` |
| `tactile_missing_or_damaged` | Tactile paving missing, worn or placed wrongly at a hazard (steps, crossing, platform edge) | notes: which hazard; missing, worn or misplaced |
| `closure` | Construction, fencing or a locked gate blocking the path | notes: expected end date if posted; signed diversion yes/no |
| `other` | Anything else that blocks or slows someone | **notes required** |

**One barrier per row.** Two barriers at the same spot (say a high kerb with no tactile paving) get two rows.

## Checked stretches

- **One row per straight stretch, junction to junction or turn to turn.** The app marks the shortest path between
  the two ends as checked. If your stretch bends, split it, or the wrong path could be marked.
- `aspects`: write `all` if you looked at everything below. Otherwise list what you checked:
  `steps`, `kerb`, `slope`, `surface`, `width`, `obstruction`, `head_height`, `crossing_signal`, `tactile`, `shoreline`.
- Record barriers on the stretch as their own `barrier` rows, as well as the `checked` row.

## Measuring

- **Gradient (no app needed):** rest one end of a 1 m spirit level on the slope, lift the low end until the bubble
  is level, and measure the gap under it in cm. **The gap in cm is the gradient in %** (rise ÷ 100 cm horizontal
  run × 100). Measure the steepest part.
- **Kerb height:** from the road surface to the top of the kerb, at the point where people would cross.
- **Clear width:** the narrowest gap a wheelchair would have to fit through.
- **GPS near buildings is often off by several metres.** Always add a `location_note`.

## Spreadsheets

Google Sheets: File → Download → CSV. Excel: Save As → **CSV UTF-8**, or Arabic text in notes will be lost.
Keep the header row exactly as it is in `templates/audit.csv`.

## Worked examples

These rows are **examples only** (IDs start with `EX`). Don't copy them into a real audit file.

```
record_id,record_type,date,auditor,lat,lon,gps_accuracy_m,to_lat,to_lon,location_note,barrier_type,gradient_pct,clear_width_cm,height_cm,step_count,length_m,aspects,verification,estimate_basis,photo_file,edge_id,notes
EX-001,barrier,2026-12-11,EX,25.31120,55.49200,6,,,"north kerb of crossing outside the library",kerb_not_dropped,,,14,,,,verified,,IMG_0101.jpg,,
EX-002,checked,2026-12-11,EX,25.31120,55.49200,6,25.31180,55.49250,"library to student centre, west side",,,,,,,all,verified,,,,
EX-003,barrier,2026-12-11,EX,25.30950,55.49010,5,25.30960,55.49040,"path behind engineering",broken_paving,,,,,30,,verified,,IMG_0102.jpg,,"lifted slabs, trip edge about 3 cm"
EX-004,barrier,2026-12-11,EX,25.31010,55.48900,,,,"steps up to the east entrance of building C",steps_no_ramp,,,,4,,,estimated,memory,,,"handrail on one side; not seen today"
```

## Using the app instead of paper

Open Alongside once with a connection (it then works offline) and go to **Field audit**. Enter your initials,
then **Record a barrier** or **Record a checked stretch**. **Use my location** fills in the coordinates and their
accuracy; with no signal, type them or describe the place in the location note. The form shows how far the point
is from the nearest mapped path. Records stay on the phone. At the end of the walk, **Export CSV** (or JSON) and
send the file; teammates' files can be imported to combine them. Photos stay on the phone.

## After the walk

Put everyone's CSV files in `data/sites/aus/audits/` and run:

```
npm run import-audit -- --site aus data/sites/aus/audits/*.csv
```

It lists every problem by file, row and column (rows with errors are left out until fixed), points recorded far
from any mapped path, and possible duplicates (same barrier type within 10 m). **Fix problems in the CSV and run it
again**, the same day if you can, while you still remember the spots. Nothing is deleted automatically.

When the import is clean, build the site pack and print the figures:

```
npm run build-pack -- --site aus
npm run metrics -- --site aus
```

`build-pack` reports stretches that may have bent (record them as two rows next time) and checks whose ends are not
on connected paths.

## User reports from the route page

A person using a route can press "Blocked here" on a step and choose to save a report. Each report is a barrier row
with record id `USR-nnn`, auditor `USR`, `verification` = `estimated` and `estimate_basis` = `user_report`. The person
only said the obstacle is somewhere along that step, so the point is the start of the step and `gps_accuracy_m` is
the step's length; `location_note` quotes the step.

Before building a pack with them:
- **Check each one** (from imagery, or by walking there). Move the point to where the obstacle really is, correct the
  type, and change the row to `desk_audit` or `verified` if you confirmed it. Delete it if you cannot find it.
- **Temporary obstacles** (a parked van, works) are real for that person but may be gone. Record them only if they
  recur.
- `npm run build-pack` warns when user reports are included, so none slip into the figures unreviewed.

