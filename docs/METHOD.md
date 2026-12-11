# Method

How Alongside turns map data and an audit into routes and numbers. Every threshold, penalty and cost
named here is in `data/profiles.json` or `data/unit-costs.json`, and every one is currently a placeholder (see
`data/sources.md` and `docs/OPEN_QUESTIONS.md`). Sections are added as each part is built.

## Facts first, interpretation second

OpenStreetMap tags and audit rows are stored as facts: what is there and what was measured. Whether a fact blocks or
slows a group is decided afterwards from the profiles config, so a corrected threshold never means re-auditing.

## Where the pilot's data comes from

- **Paths:** OpenStreetMap, extract of 2026-12-10 (© OpenStreetMap contributors, ODbL).
- **Barriers and checked paths: a desk audit, not a walk.** The team could not walk the campus before the deadline,
  so barriers and checks were recorded from street-level imagery, aerial imagery and teammates' memory. Every such
  record is `estimated` with basis `desk_audit`, and notes name the imagery and its date.
- **What this means for the numbers:**
  - **No path on the pilot campus is verified** for either group: the verified share is 0 % by design, not by
    omission. Every figure rests on OSM tags and desk estimates.
  - **Some barriers cannot be seen from a desk** (kerb heights, gradients, audible signals, head-height hazards,
    today's closures), so they are under-recorded. The headline figure, which treats unknown paths as passable,
    therefore probably understates the trips blocked; the pessimistic figure (unknown paths blocked) is the bound on
    the other side.
  - Imagery may be years old: a barrier may since have been fixed, or a new one built.
- The method and code are the same for an on-foot audit: those records are `verified`, and only they make a path
  verified.
- **Places and trips:** 28 places and 27 key trips in 3 sets, from the team's researched file
  `docs/aus-places-trips.json` (entrances from OSM nodes, names and building layout from aus.edu documents). Each
  place keeps how sure we are of its entrance location (`coordConfidence`), its sources and a note.
  - **The eight residential halls** (four men's, four women's) were identified on 2026-12-11 from a Google Maps
    screenshot the team supplied, by matching its labels to OSM building outlines. Only the labels were used: every
    coordinate comes from OSM. Three women's halls have a door mapped in OSM; for the other five the point is on the
    building where it is nearest a footpath junction, and the real door may be on another side
    (`osm_building_no_door`).
  - 20 of the 28 locations were assigned or estimated at a desk and are marked **"Location to confirm"**. None is a
    guess any more.
  - An entrance must be within 25 m (placeholder) of a mapped path. Many OSM entrance points sit on building
    outlines that no mapped path reaches, so each is joined to the nearest path junction (up to 24 m away, for SBA).
  - A "no step-free route found" trip is one not passable for wheelchair users in the headline (unknown paths
    passable). On 2026-12-11, with OSM tags only, that is 8 of 27 trips: 5 from the gates and the Main Gate drop-off,
    and 3 from the men's halls, which an uncontrolled road crossing separates from the main campus.

## Barrier effects

Each barrier has an effect per group: **block** (the path is removed), **penalty** (`low`, `medium` or `high`) or
**none**. The matrix and its notes are in `data/profiles.json`. Measurements refine it: a gradient below the maximum
ramp gradient has no effect, one at or above the block gradient blocks; a clear width at or above the minimum has no
effect on wheelchair users.

**Point barriers add a fixed distance; stretch barriers multiply length.** A kerb or crossing adds metres once (25,
75 or 200 m). Broken paving or a steep slope over a stretch multiplies its length (×1.25, ×2 or ×3). With a
multiplier only, a kerb's penalty would depend on how long the map edge it sits on happens to be: on the AUS campus,
edges next to crossings range from 0.8 m to 1,382 m.

## Confidence: verified, estimated, unknown

> **A path is verified for a group when a teammate checked it for everything that group cares about; estimated when
> we know at least one of those things, from the audit or the map; unknown when we know none of them.**

- What each group cares about: wheelchair users: steps, kerbs, slope, surface, width, obstructions. Blind and low
  vision: steps, kerbs, surface, obstructions, head-height hazards, crossing signals (only where there is a
  crossing), tactile paving, guiding edges.
- Checked: the aspects of "checked" audit rows done **on foot** on the path, plus those of audit barriers marked
  verified on it. Checks and barriers from a desk audit count only towards "estimated".
- Known from the map: OSM tags on the path or its end points (surface, smoothness, width, incline, steps, handrail,
  kerb, tactile paving, crossing signals). `wheelchair=*` counts for wheelchair users only.
- Before the walk, on the AUS campus network: wheelchair 0 % verified, 2.1 % estimated, 97.9 % unknown; blind and low
  vision 0 %, 3.1 %, 96.9 % (by length; `npm run bench-route -- --site aus`).

## Routes and when a trip counts as passable

- **Baseline:** the shortest walking route by length, ignoring every barrier.
- **Route:** the cheapest route for the group, where cost = length × stretch multipliers + point penalties, and
  blocked paths are removed.
- **Passable:** a route exists and its cost is at most **1.5 × the baseline length** (the detour ratio). Otherwise
  the trip is **blocked** for that group. The ratio turns "you can get there, but only by a long or hard detour" into
  a yes/no that can be counted; 1.5 is a placeholder carried over from the reference prototype.
- **Unknown paths:** for headline numbers they are treated as passable (we count only barriers we know about). The
  pessimistic figure treats them as blocked. On the route page the user chooses between avoiding them (a ×1.25
  penalty that steers the route) and treating them as passable. The avoidance penalty steers the route but is not
  counted in the passable test, so it cannot on its own make a trip count as blocked.
- **Blocked trips are explained:** a second search finds the route crossing the fewest blocks (each block costs more
  than the whole graph's length, so fewer blocks always wins over a shorter path), and names those blocks. This is
  the link from a blocked trip to the fix that would open it.

## The numbers

Every trip-based number is given twice: **optimistic** (unknown paths treated as passable, so only known barriers
count; this is the headline) and **pessimistic** (unknown paths treated as blocked). The gap between them is how much
the answer depends on paths nobody has checked.

- **Barriers found:** total, by type, by group affected, how many affect both groups, by verification status and by
  source. Barriers that cannot be ranked are listed: no fix (closures), no cost yet, or a stretch not yet placed.
- **Trips blocked:** per group, for all trips and per trip set, as a count and weighted by trip weight; also trips
  blocked for at least one group and for both.
- **Entrances:** wheelchair users only use entrances not marked inaccessible. A trip through an entrance whose
  accessibility is unknown is flagged. A place with no usable entrance blocks the trip. **Only the team's own check
  makes an entrance step-free in the figures:** an entrance the university reports as having a ramp ("reported")
  counts as not known, the same as "unknown", and is never shown as verified.
- **Trips unlocked per dirham:** for one fix or a plan, the weighted trips that go from blocked to passable (trip
  weight × group weight, summed over both groups) divided by the cost in AED, also shown per 10,000 AED. A fix is one
  barrier; barriers with no known cost are not ranked.
- **Fixes helping both groups:** a fix helps a group if it makes at least one trip passable for that group, or makes
  a trip that was already passable at least 10 % cheaper (placeholder). Fixes that help both are flagged and counted.
- **Audit coverage:** the share of the campus network (the main connected paths inside the site box; routing
  still uses every path) with at least one "checked" row, by count and by length, and the share verified for each
  group.
- **Cost per trip unlocked:** plan cost ÷ trips unlocked, summed over both groups with their weights (a trip
  unlocked for both groups counts twice). It is the inverse of the trips-per-dirham the ranking maximises.
- **Coverage along key trip routes:** for each group, the share of the key trips' route length that is verified,
  estimated or unknown (weighted by trip weight; the headline routes; a blocked trip uses the route with the
  fewest blocks). Trips with no route at all are listed, not counted. The segments still to verify, most-used
  first, are the walk plan.
- **Not yet measured:** how much trips blocked change if the penalty sizes are halved or doubled. The penalty sizes
  are placeholders and do affect which trips count as blocked.

## Ranking fixes

- **What it maximises:** weighted trips made passable, summed over both groups (trip weight × group weight; both
  default to 1), in the headline (optimistic) mode. The pessimistic figure is reported for every step.
- **How:** greedy, as in the reference prototype. Each step funds the fix with the most trips unlocked per dirham
  that still fits the budget; if no single fix unlocks anything, it tries pairs of fixes (two barriers on the same
  path only help together). Each step shows its gain for each group separately, so a fix that helps only one group
  is visible, and flags fixes that help both.
- **Budget:** the plan stays within the budget; the steps after it show what the next money would buy, and together
  they give the curve of trips unlocked against cost.
- **How good is greedy?** Choosing the best set of fixes within a budget is a knapsack-type problem, and greedy is a
  heuristic. On 200 random test sites with 12 candidate fixes, compared with trying every subset: greedy found the
  best plan on 91.5 % of the sites that had anything to unlock, reached 97.3 % of the best on average, and 25 % in
  the worst case (a cheap fix with the best ratio used the budget a bigger fix needed). Trips that need three or
  more fixes at once are only unlocked if the earlier fixes are chosen for other trips.
- **Speed:** on the AUS graph with 20 candidate fixes and 40 test trips for both groups, ranking takes about 0.2 s.

## Directions (the route page)

The route page uses the same routing as the figures above: the same barrier costs, the same detour test and the same
confidence labels, for one person's chosen group and options.

- **Steps.** The route is split into steps at real turns, crossings, steps, changes of path type and changes of
  confidence, so each step carries one label: verified (walked and checked on foot), estimated (a desk audit, map
  tags or a partial check) or unknown (nobody has checked). The label of a step is the least-known label of its
  parts.
- **Barriers on a step** are named with their number and how they were recorded ("steps with no ramp, barrier #2,
  verified on foot 11 Dec 2026"). A barrier at a junction belongs to the step that leaves the junction.
- **Blocked trips** show the reason and the best available route, labelled as not a recommendation.
- **Time** is the route length at 1.0 m/s, a placeholder speed (data/sources.md). It is a rough guide only.
- **It is a decision aid.** Unknown parts may hold barriers nobody has recorded, and conditions change. The page says
  this above every route.

### Live navigation

- **Where you are.** Each GPS fix (or simulated position) is placed on the route line. You are on a step once you are
  within 8 m of where it starts; steps never move backwards. Fixes less accurate than 30 m are shown but ignored.
- **Off the route** means more than 20 m from the route on two fixes in a row. A new route is then found from the
  junction nearest you, with the same group, options and personal blocks, at most every 10 s.
- **All of these distances are placeholders** (data/sources.md), not measured with phone GPS on campus. Phone GPS is
  often 5 to 20 m out, and worse between buildings, so live navigation can lag, skip ahead or reroute when you are
  on the right path. It is a decision aid like the rest of Alongside, not a guide for travelling alone.
- **Simulated walks** move a SIMULATED position along the route at the placeholder speed. They show how the page
  behaves; they are not evidence that it works on campus.

### "Blocked here" and user reports

- **A personal block changes only that person's routes.** Pressing "Blocked here" on a step makes every path segment
  of that step unusable in routes on that device, and finds a new route from where the step began. It is never used
  for the owner dashboard's figures (tested), so one person's report cannot move a headline number.
- **A user report is a separate, optional step.** It is saved as an audit record, estimated, basis `user_report`,
  located only to the step. It counts in the figures only after the team imports it into a site pack, like any desk
  audit record, and build-pack warns when one is included.

