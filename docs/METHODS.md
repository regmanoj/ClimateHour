# Methods — Climate Hour

This page is the human-readable companion to the in-app “Methods & sources” drawer
(rendered live from `public/data/manifest.json`). If the two ever disagree, the
manifest wins — it is generated, not written.

## Pipeline

`pipeline/build_data.py` runs four stages (brief §Architecture):

1. **Fetch** — NOAA GML Mauna Loa monthly CO₂ (CSV), ND-GAIN Country Index zip
   (discovered from the download page, needs a browser UA), Germanwatch CRI 2027
   full-report PDF annex (ranks parsed by regex), World Bank WDI API
   (`EN.GHG.CO2.PC.CE.AR5` per-capita CO₂ excl. LULUCF + `SP.POP.TOTL`),
   Natural Earth polygons via `world.geo.json`, GISTEMP annual anomalies (attempted),
   INFORM Risk xlsx (attempted). Results cache to `pipeline/cache/` (git-ignored).
2. **Validate** — `pipeline/validate.py` encodes the brief’s ten correctness rules.
   Failure ⇒ exit ≠ 0, previously published files untouched.
3. **Transform** — countries joined on ISO 3166 alpha-3 through one lookup table
   (alias table for CRI names and for small states absent from the 110 m geojson);
   unmatched names are logged in the manifest, never silently dropped. Land dots:
   Fibonacci-sphere equal-area sampling, point-in-polygon land test, ~10,500 dots.
4. **Publish** — `public/data/{indicators,countries,dots}.json` + `manifest.json`
   with per-file SHA-256, written via a staging directory and swapped only after
   validation passes.

Headline values that have no stable machine feed (Copernicus bulletins, IGCC/GCB
releases, CAT outlook, NASA sea level) enter through
`pipeline/seeds/indicators.json`: the published values as of 4 Dec 2026 from the
brief, each with dataset, version, URL, licence and access date. The app reads them
from the generated file — it never hard-codes headline numbers. Live-fetchable
series (NOAA Keeling) replace their seed values at build time; the manifest records
`live` vs `snapshot` per dataset.

## The ten rules, implemented

| # | Rule | Implementation |
| --- | --- | --- |
| 1 | Baseline on every temperature | Both 1850–1900 and 1991–2020 printed for the monthly value; validator requires a baseline string and ordering sanity |
| 2 | Month/day ≠ “passing 1.5 °C” | Three needles (monthly, last-12-months, human-induced) + dashed preliminary daily ghost; copy says so |
| 3 | Budget is a range | Likelihood 50/67/83% × source IGCC/GCB; validator enforces 50 > 67 > 83 > 0 |
| 4 | Recalculate, don’t extrapolate | `remainingGt()` subtracts rate × elapsed-since-as-of at every tick; “Budget as of” stamped on screen (`src/budget.ts`, tested) |
| 5 | Never use retracted work | Denylist + Crossref check on every cited DOI at build. Kotz, Levermann & Wenz (Nature 2024) was retracted Dec 2025 (10.1038/s41586-025-09726-0); both the paper and the notice are denylisted |
| 6 | Projections carry spread | Pattern-model layers are labelled “ensemble-median style, indicative” until the CCKP grid join; no single-model-run precision is implied |
| 7 | Preliminary ≠ final | Daily temperatures dotted/ghosted; GCB current-year emissions labelled “projected” |
| 8 | Index vintages must not mix | CRI edition string stored per country; validator rejects a CRI rank without an edition |
| 9 | Gaps are data | Hollow “No data” dots and table cells; never zero |
| 10 | Cite on screen | Source chip (dataset · version · accessed · licence · DOI when present) on every headline number |

## Pattern model v1 (dangerous heat, rainfall, sea level)

These three layers are **not** yet gridded CCKP/figshare joins (brief roadmap step 4).
They are transparent pattern models, calibrated to published anchors, and labelled
“pattern” everywhere they appear (tooltips, cards, teach drawers, this page):

- **Dangerous heat** — logistic in a latitude-derived mean-annual-temperature proxy,
  shifted by warming level. Calibrated against Lenton et al. (2023): population-weighted
  global share comes out ≈21% (~1.7 bn people) at 2.7 °C and ≈10% at 1.5 °C,
  vs published ≈22% (~2 bn) and ≈5%. The JS mirror (`dotHeatShare`) is unit-tested
  against the pipeline constants.
- **Rainfall change** — IPCC AR6 assessed latitude-band pattern (wet tropics/high
  latitudes wetter, subtropics drier), ensemble-median style.
- **Sea level** — AR6-range global-mean rise by warming level with modest regional
  variation and a small-island uplift.

Replacing these with CCKP CMIP6 0.25° aggregations (and Lenton’s figshare grid) is
the next pipeline iteration; the UI labels are written so the swap changes the
`status` in the manifest, not the honesty story.

## Known limitations (explicit, not hidden)

- **INFORM**: the JRC download sits behind a bot challenge that rejects automated
  fetches. The pipeline attempts the live file, falls back to the brief’s published
  snapshot (Philippines hazard & exposure 8.3), and flags `snapshot` in the manifest
  and UI. Country-card “hazard” therefore uses ND-GAIN exposure (labelled) where
  INFORM is absent.
- **GISTEMP stripes**: the assumed CSV path currently 404s; the seed snapshot
  (approximate published anomalies, baseline 1850–1900) is used and labelled
  `snapshot`. The app always prints the series baseline from the data file.
- **Small island states** (Dominica, Tuvalu, …) are absent from the 110 m polygon
  dataset, so they have country data and cards but no land dots. They are in the
  table view; a higher-resolution land dataset would add their dots.
- **67% carbon budgets** are interpolated between the published 50% and 83% figures
  (IGCC) / derived by the same deltas (GCB applied to its published 50%); the seed
  note says so on screen.
- Human-induced warming (1.46 °C) is the IGCC 2025 indicator value as briefed
  (“1.5 °C on current trends around 2030”); treat the second decimal as indicative.

## v2 redesign — interconnectedness & the text diet

v1 was functionally complete but read as three independent panels (clock /
map / card) that never referenced each other's state. v2's thesis: **one
thread, one stage**. `src/story.ts` is the pure core — chapters
(Time/Where/Who/Justice), the dynamic one-line `caption()` generated from
live likelihood/level/country, `countryStory()` (the sheet's numbers at the
current warming level), and `justiceCounterpart()` (low emitter → top
emitter; top emitter → most-harmed). `main.ts` funnels every change through
one `refresh()`, so scrubbing the warming slider simultaneously moves the
meter interpretation, both maps, the dock's global-heat number, the country
sheet, and the caption. Likelihood likewise rewrites clock, exhaustion year,
and caption together.

Text reduction (~75% on stage) moved prose, it did not remove safeguards:
baselines stay printed (compact meter), every headline number keeps its ⓘ
source chip, missing data stays hollow, pattern-model labelling stays on the
heat tooltip/sheet, and the full Teach/Methods/Table text lives in drawers.
If a v3 is scoped, scope it against `story.ts` — new beats are new
`Chapter` entries + a `caption()` case, not new panels.

## Accessibility & classrooms

Sortable table view for every layer (screen readers, teachers), reduced-motion
support (clock still updates 1×/s as text; no breathing/pulse animation), keyboard
operable drawers with Escape-to-close, focusable canvas with an ARIA description
pointing at the table view, and UI strings keyed in `src/i18n.ts` (en/es/fr) so a new
language is a dictionary, not a rebuild.
