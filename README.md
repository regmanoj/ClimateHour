# Climate Hour

A clock for the climate, built to the specification in
[`Climate Hour-Research and Build Brief.md`](Climate%20Hour-Research%20And%20Build%20Brief.md).
v2 is a **story pivot**, not a reskin: the v1 dashboard (three independent
panels) is gone. One dot-matrix stage carries a four-beat story, and every
number on it derives from a single shared thread (`src/story.ts`):

1. **Time** — the carbon clock (likelihood × source), years left, exhaustion year.
2. **Where** — the map by warming level (the spine slider drives meter, maps,
   dock number, and caption together).
3. **Who** — tap a country: a visual sheet (heat %, CO₂/person vs world, CRI #,
   readiness bar) plus a ⚖ justice counterpart button.
4. **Justice** — twin maps side by side, same warming level: HURT | EMITTED.

Text on the main stage is cut ~75% (235 → 66 words in the HTML; one dynamic
caption line instead of paragraphs). Nothing honest was deleted — baselines,
source chips (ⓘ), no-data gaps, and the ten correctness rules live in the
compact meter, icon-only chips, and the Teach / Methods / Table drawers
(one icon-tap away, off-stage). Keyboard ←/→ walks the chapters.

Answers, in order —

1. **How much time is left?** Remaining carbon budget counting down live (~1,370 tCO₂/s),
   with likelihood (50/67/83%) and source (IGCC/GCB) switches, a three-needle warming
   meter, Keeling curve, warming stripes, and a sea-level gauge. Every number carries a
   tappable source chip (dataset · version · date accessed · licence).
2. **Where will it hurt?** ~10,500 land dots on an equal-area Fibonacci-sphere grid,
   coloured by six honestly-labelled layers — Past losses (CRI 2027, “looking back”),
   Vulnerability (ND-GAIN), Dangerous heat, Rainfall change, Sea level (all by
   *warming level*, not year), and Emissions per person for the justice view. The
   slider snaps to 1.2 / 1.5 / 2.0 / 2.7 (current policies, CAT) / 3.0 °C. Missing
   countries render hollow “No data”, never zero.
3. **Why there, and what changes it?** Country sheet with vulnerability / readiness
   bars, CRI rank, emissions per person vs the world average, and a justice
   counterpart — plus a sortable table view, per-layer Teach drawers, an
   in-app Methods & sources drawer, and a full-screen Ambient mode.

Static, offline-friendly, no accounts, no runtime dependencies (Vite + TypeScript only).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest (budget maths, colour ramps, pattern parity, projection)
npm run build      # typecheck + production build to dist/
```

Data files in `public/data/` are committed, so the site works offline immediately.
Regenerate them (live fetch + validation) with:

```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
.venv/bin/python pipeline/build_data.py            # fetch → validate → publish
.venv/bin/python pipeline/build_data.py --offline  # use pipeline/cache only
.venv/bin/python -m unittest discover -s pipeline/tests
```

## Architecture

| Piece | Where |
| --- | --- |
| Pipeline (fetch/validate/transform/publish) | `pipeline/build_data.py`, `pipeline/validate.py` |
| Headline-indicator snapshot with provenance | `pipeline/seeds/indicators.json` |
| Published data + checksummed manifest | `public/data/{indicators,countries,dots,manifest}.json` |
| App: clock & budget maths | `src/budget.ts` |
| App: colour ramps (colour-blind-safe, no rainbow) | `src/colors.ts` |
| App: layers, pattern-model mirrors, teach content | `src/layers.ts` |
| App: Mollweide dot map, night-shading easter egg | `src/map.ts` |
| App: Keeling curve & warming stripes | `src/charts.ts` |
| App: UI wiring (one stage, chapters, sheet, drawers, ambient) | `src/main.ts`, `index.html`, `src/style.css` |
| App: story thread (chapters, dynamic caption, country story, justice pair) | `src/story.ts` (+ `src/story.test.ts`) |
| App: i18n dictionaries (en/es/fr, keyed from day one) | `src/i18n.ts` |
| Methods & honesty notes | `docs/METHODS.md` (also in-app, “Methods & sources”) |

A scheduled GitHub Action (`.github/workflows/data-pipeline.yml`, weekly) re-runs the
pipeline and commits changed data files, so every refresh is a diffable commit.

## Data honesty — the short version

The ten correctness rules from the brief are executable checks in
`pipeline/validate.py`; a failed check blocks publishing and keeps the last good data.
Highlights: baselines printed on every temperature; monthly ≠ 12-month ≠ human-induced
(daily values are preliminary ghosts); the budget is a range with an as-of stamp and is
recalculated at load; every cited DOI is retraction-checked (the retracted Kotz et al.
2024 “19% income loss” study is denylisted and never cited); index editions are stored
with values; gaps show as “No data”.

Dangerous-heat / rainfall / sea-level layers are **pattern model v1**, calibrated to
published anchors (Lenton et al. 2023; IPCC AR6) and labelled as such on screen —
see `docs/METHODS.md` for calibration numbers. INFORM’s live file is bot-walled at
build time, so only its published snapshot value is shown, flagged as a snapshot.

## Roadmap (from the brief, remaining)

- Gridded CMIP6 join via World Bank CCKP (0.25°) to replace pattern-model layers,
  with 10th–90th percentile bands.
- INFORM full-file join when the JRC bot-wall permits automated download.
- Expert climate-science review of every label and caveat before public launch.
