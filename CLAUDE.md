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
- The app must work fully offline after the one-time data import.
  No CDNs, no hosted fonts, no map tile servers, no analytics, no backend.
- One exception, an optional online extra: the satellite imagery layer behind the route
  map (Esri World Imagery). It is off by default, shown only when an API key is set in
  VITE_ESRI_KEY, never cached for offline use, and every feature works without it.
- TypeScript strict mode. Core logic in src/core is pure (no DOM, no React) and
  fully unit tested.
- The UI must itself be accessible: keyboard operable, screen reader friendly,
  WCAG 2.2 AA contrast, no information carried by colour alone.
- Keep scope small. If a feature risks the deadline, say so and propose a cut.
- OpenStreetMap data is ODbL: show "© OpenStreetMap contributors" wherever OSM
  data is displayed or exported.