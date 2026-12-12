import "./style.css";
import type { Country, DotsData, Indicators, Manifest, SourceInfo } from "./types";
import { LAYERS, WARMING_LEVELS, layerById, formatValue, globalHeatShare, type LayerId, type WarmingLevel } from "./layers";
import { DotMap } from "./map";
import { drawKeeling, drawStripes } from "./charts";
import { remainingGt, tonnesPerSecond, yearsLeft, formatGt } from "./budget";
import { cssGradient } from "./colors";
import { DICTS, type Lang } from "./i18n";
import { CHAPTERS, caption as storyCaption, countryStory, justiceCounterpart, harmLayer, exhaustionYear, chapterById, type ChapterId } from "./story";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * One thread, one stage. Every widget reads/writes this single state:
 * likelihood ─► clock · warming level ─► meter+maps+sheet+caption ·
 * chapter ─► suggested lens · country ─► map highlight+sheet+counterpart.
 */
interface State {
  chapter: ChapterId;
  layer: LayerId;
  level: WarmingLevel;
  likelihood: "50" | "67" | "83";
  budgetSource: string;
  night: boolean;
  selected: number;
  lang: Lang;
  ambient: boolean;
  justiced: boolean;
}
const state: State = {
  chapter: "time", layer: "heat", level: 1.5, likelihood: "50", budgetSource: "IGCC",
  night: false, selected: -1, lang: "en", ambient: false, justiced: false,
};

let indicators: Indicators;
let countries: Country[] = [];
let dots: DotsData;
let manifest: Manifest | null = null;
let dotMap: DotMap | null = null;
let justiceMap: DotMap | null = null;
let ambientMap: DotMap | null = null;
let hoverDot = -1;
let ambientTimer: number | undefined;
let ambientRaf = 0;
let ambientLayerIdx = 0;
let chartsDrawn = false;
let currentYears = 0;
let currentRemaining = 0;

const t = () => DICTS[state.lang];
const selectedCountry = (): Country | null => (state.selected >= 0 ? countries[state.selected]! : null);

/** Every state change funnels through here — the interconnectedness, in code. */
function refresh() {
  tickClock();
  renderMeter();
  renderCaption();
  renderLayerRail();
  renderLevelControls();
  renderSheet();
  drawMaps();
}

function sourceChip(sourceKey: string, label = "ⓘ"): string {
  const s: SourceInfo | undefined = indicators.sources[sourceKey];
  if (!s) return "";
  const title = `${s.dataset} — ${s.version ?? ""} · ${s.licence} · accessed ${s.dateAccessed}${s.doi ? ` · DOI ${s.doi}` : ""}`;
  return `<a class="source-chip" href="${s.url}" target="_blank" rel="noopener" title="${title.replace(/"/g, "&quot;")}">${label}</a>`;
}

// ---------------------------------------------------------------- clock
function tickClock() {
  const src = indicators.carbonBudgets[state.budgetSource];
  if (!src) return;
  const budget = src.byLikelihoodGt[state.likelihood];
  const rate = indicators.emissionsGtCo2PerYear.total;
  const rem = remainingGt(budget, src.asOf, rate);
  const yrs = yearsLeft(rem, rate);
  currentYears = yrs; currentRemaining = rem;
  const txt = formatGt(Math.max(0, rem));
  $("budgetGt").textContent = txt;
  $("miniGt").textContent = txt;
  $("yearsLeftVal").textContent = yrs >= 0 ? yrs.toFixed(1) : "0.0";
  $("miniYears").textContent = yrs >= 0 ? yrs.toFixed(1) : "0.0";
  $("tickRate").textContent = Math.round(tonnesPerSecond(rate)).toLocaleString("en-GB");
  $("exhaustion").textContent = String(exhaustionYear(new Date(), yrs));
  $("budgetAsOf").textContent = `as of ${src.asOf}`;
  ($("budgetBarFill") as HTMLElement).style.width = Math.max(0, Math.min(100, (rem / budget) * 100)).toFixed(1) + "%";
  const ag = document.getElementById("ambientGt");
  if (ag) ag.textContent = txt;
  const ay = document.getElementById("ambientYears");
  if (ay) ay.textContent = yrs >= 0 ? yrs.toFixed(1) : "0.0";
  renderCaption();
}

function renderBudgetControls() {
  const seg = $("budgetSourceSeg");
  seg.innerHTML = "";
  for (const key of Object.keys(indicators.carbonBudgets)) {
    const b = indicators.carbonBudgets[key]!;
    const btn = document.createElement("button");
    btn.className = "seg" + (key === state.budgetSource ? " active" : "");
    btn.textContent = b.label.split(" (")[0]!;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(key === state.budgetSource));
    btn.addEventListener("click", () => { state.budgetSource = key; renderBudgetControls(); refresh(); });
    seg.appendChild(btn);
  }
  $("clockSource").innerHTML = sourceChip(state.budgetSource === "GCB" ? "carbonBudgetGCB" : "carbonBudgetIGCC");
}

// ---------------------------------------------------------------- meter (compact: numbers + one baseline line)
function needle(label: string, value: number, ghost = false): string {
  const pct = Math.min(100, Math.max(0, (value / 2.5) * 100));
  return `<div class="needle-row">
    <div class="needle-head"><span>${label}</span><span class="mono">${value.toFixed(2)} °C</span></div>
    <div class="needle-track"><div class="needle-marker${ghost ? " ghost" : ""}" style="left:calc(${pct}% - 1px)"></div></div>
  </div>`;
}
function renderMeter() {
  const tp = indicators.temperatures;
  const dict = t();
  $("meterNeedles").innerHTML =
    needle(dict.monthly, tp.monthly.vs1850_1900) +
    needle(dict.last12, tp.last12Months.vs1850_1900) +
    needle(dict.humanInduced, tp.humanInduced.value) +
    needle(dict.dailyGhost, tp.dailyPreliminary.value, true) +
    `<div class="needle-base">vs 1850–1900 · 1.5 °C = Paris (long-term)${tp.monthly.vs1991_2020 != null ? ` · month vs 1991–2020: +${tp.monthly.vs1991_2020.toFixed(2)}` : ""} ${sourceChip("temperatureMonthly")}</div>`;
  $("seaMm").textContent = `${Math.round(indicators.seaLevel.mmAbove1993)} mm`;
  $("seaMm").title = `${indicators.seaLevel.label} · ${indicators.seaLevel.rateMmPerYear} mm/yr`;
  $("co2Ppm").textContent = indicators.co2LatestPpm.value.toFixed(1);
  $("co2Ppm").title = indicators.co2LatestPpm.label;
}

// ---------------------------------------------------------------- chapters & caption
function renderChapterRail() {
  const rail = $("chapterRail");
  rail.innerHTML = "";
  const labels: Record<ChapterId, string> = { time: t().chapTime, where: t().chapWhere, who: t().chapWho, justice: t().chapJustice };
  for (const ch of CHAPTERS) {
    const b = document.createElement("button");
    b.className = "chapter-btn";
    b.setAttribute("aria-current", state.chapter === ch.id ? "step" : "false");
    b.innerHTML = `<span class="dot">${ch.n}</span><span class="ch-label">${labels[ch.id]}</span>`;
    b.title = ch.line;
    b.addEventListener("click", () => goChapter(ch.id));
    rail.appendChild(b);
  }
}

function renderCaption() {
  const el = $("caption");
  if (!el) return;
  el.textContent = storyCaption(
    { chapter: state.chapter, level: state.level, layer: state.justiced ? harmLayer(state.layer) : state.layer, yearsLeft: currentYears, remainingGt: currentRemaining, selected: selectedCountry() },
    countries
  );
}

function goChapter(id: ChapterId) {
  const ch = chapterById(id);
  state.chapter = id;
  state.layer = ch.layer;
  state.level = ch.level;
  state.justiced = ch.justice;
  $("stage").dataset.chapter = id;
  const collapsed = id !== "time";
  $("clockCard").classList.toggle("collapsed", collapsed);
  $("clockFull").hidden = collapsed;
  $("clockMini").hidden = !collapsed;
  $("mapHalfB").hidden = !ch.justice;
  $("tagA").hidden = !ch.justice;
  $("tagB").hidden = !ch.justice;
  document.querySelector(".maps")!.classList.toggle("justice", ch.justice);
  renderChapterRail();
  refresh();
}

// ---------------------------------------------------------------- layers & warming spine
const LEGEND_SHORT: Record<LayerId, [string, string]> = {
  cri: ["174", "1 ▲"], vulnerability: ["low", "high ▲"], heat: ["0%", "80%+"],
  rain: ["−20%", "+20%"], sea: ["~20cm", "~90cm"], emissions: ["0", "50t ▲"],
};
function renderLayerRail() {
  const wrap = $("layerRail");
  wrap.innerHTML = "";
  for (const l of LAYERS) {
    const b = document.createElement("button");
    b.className = "layer-tab";
    b.textContent = l.short;
    b.title = l.name;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(l.id === state.layer));
    b.addEventListener("click", () => { state.layer = l.id; refresh(); });
    wrap.appendChild(b);
  }
  const def = layerById(state.justiced ? harmLayer(state.layer) : state.layer);
  const [mn, mx] = LEGEND_SHORT[def.id];
  $("legendMin").textContent = mn!;
  $("legendMax").textContent = mx!;
  ($("legendBar") as HTMLElement).style.background = cssGradient(def.ramp);
  ($("legendRow") as HTMLElement).style.opacity = state.justiced ? "0" : "1";
}

function renderLevelControls() {
  const wrap = $("levelSeg");
  wrap.innerHTML = "";
  for (const lv of WARMING_LEVELS) {
    const b = document.createElement("button");
    b.className = "seg" + (lv === state.level ? " active" : "");
    b.textContent = lv === 1.2 ? "today" : lv === 2.7 ? "2.7 ★" : `${lv}°`;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(lv === state.level));
    b.addEventListener("click", () => setLevel(lv));
    wrap.appendChild(b);
  }
  ($("levelRange") as HTMLInputElement).value = String(WARMING_LEVELS.indexOf(state.level));
  $("levelLabel").textContent = `${state.level} °C`;
  // The dock number is the same warming spine, read off the active layer.
  const g = globalHeatShare(countries, state.level);
  $("globalNum").textContent =
    state.layer === "sea" ? `≈${Math.round(g.pct * 2.8)}cm by 2100`
    : state.layer === "rain" ? `rain shifts`
    : `≈${g.pct.toFixed(0)}% · ${g.peopleBn.toFixed(1)}bn in dangerous heat`;
  $("globalNum").title = state.level === 2.7 ? `★ current policies — CAT Nov 2026: ${indicators.warmingOutlook2100.currentPoliciesC} °C by 2100` : "";
}

// ---------------------------------------------------------------- maps
function canvasSize(canvas: HTMLCanvasElement) {
  const r = canvas.parentElement!.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  return { w: Math.max(300, r.width), h: Math.max(320, r.height || 460), dpr };
}
function drawMap(map: DotMap | null, canvas: HTMLCanvasElement, layer: LayerId) {
  if (!map) return;
  const { w, h, dpr } = canvasSize(canvas);
  map.resizeAndDraw({ layer, level: state.level, night: state.night, selected: state.selected, hoverDot, breathe: 0 }, w, h, dpr);
}
function drawMaps() {
  drawMap(dotMap, $("dotCanvas") as HTMLCanvasElement, state.justiced ? harmLayer(state.layer) : state.layer);
  if (state.justiced) drawMap(justiceMap, $("justiceCanvas") as HTMLCanvasElement, "emissions");
}
function setLevel(lv: WarmingLevel) {
  state.level = lv;
  refresh();
}

// ---------------------------------------------------------------- country sheet (visuals, no bullet prose)
function miniBar(label: string, valueText: string, frac: number | null, colour: string): string {
  if (frac == null) return `<div class="mini-bar-row"><div class="mini-bar-head"><span>${label}</span><span>—</span></div></div>`;
  return `<div class="mini-bar-row"><div class="mini-bar-head"><span>${label}</span><span class="mono">${valueText}</span></div>
    <div class="mini-bar-track"><div class="mini-bar-fill" style="width:${Math.min(100, Math.max(0, frac * 100)).toFixed(1)}%;background:${colour}"></div></div></div>`;
}

function renderSheet() {
  const sheet = $("countrySheet");
  const c = selectedCountry();
  if (!c) { sheet.hidden = true; return; }
  sheet.hidden = false;
  const s = countryStory(c, state.level, indicators.worldEmissionsPerCapita);
  const world = indicators.worldEmissionsPerCapita;
  const emisFrac = s.emissionsT != null && world ? Math.min(1, s.emissionsT / (world * 4)) : null;
  const counterpart = justiceCounterpart(c, countries);
  const cpBtn = counterpart
    ? `<button class="counterpart-btn" id="cpBtn" title="Justice contrast">⚖ ${counterpart.name} · ${counterpart.emissionsPerCapita != null ? `${counterpart.emissionsPerCapita.toFixed(1)} t/person` : counterpart.criRank1996_2025 != null ? `CRI #${counterpart.criRank1996_2025}` : ""} →</button>`
    : "";
  $("sheetBody").innerHTML = `
    <div class="sheet-head">
      <h2 class="sheet-name">${c.name} <span class="dim mono" style="font-size:0.8rem">${c.iso3}</span></h2>
      <span>${sourceChip("cri")} <button class="icon-btn" id="sheetClose" aria-label="Close">×</button></span>
    </div>
    <div class="sheet-grid">
      <div><div class="stat-big mono">${s.heatPct != null ? `≈${Math.round(s.heatPct)}%` : "—"}</div>
        <div class="stat-lab">dangerous heat · ${state.level} °C</div>
        <div class="stat-lab" style="text-transform:none;letter-spacing:0">🌧 ${s.rainPct != null ? `${s.rainPct}%` : "—"} · ≈${s.seaCm != null ? `${Math.round(s.seaCm)}cm` : "—"} sea</div></div>
      <div class="vs-bars">
        ${miniBar("CO₂/person", s.emissionsT != null ? `${s.emissionsT.toFixed(1)} t` : "—", emisFrac, "#43a2ca")}
        ${miniBar("World", world ? `≈${world.toFixed(1)} t` : "—", world ? 0.25 : null, "#7bccc4")}
        ${miniBar("Vulnerability", s.vulnerability != null ? s.vulnerability.toFixed(2) : "—", s.vulnerability, "#bb3754")}
      </div>
      <div><div class="stat-big mono">${s.criRank != null ? `#${s.criRank}` : "—"}</div>
        <div class="stat-lab">past losses · CRI 2027 / ~174</div>
        ${miniBar("Readiness", s.readiness != null ? s.readiness.toFixed(2) : "—", s.readiness, "#43a2ca")}</div>
    </div>
    ${cpBtn}
    <div class="sheet-foot">${sourceChip("ndgain", "ⓘ ND-GAIN")} ${sourceChip("emissionsPerCapita", "ⓘ CO₂/person")} ${sourceChip("dangerousHeat", "ⓘ heat⁺")}</div>`;
  $("sheetClose").addEventListener("click", () => selectCountry(-1));
  const cp = document.getElementById("cpBtn");
  cp?.addEventListener("click", () => {
    const idx = countries.findIndex((x) => x.iso3 === counterpart!.iso3);
    if (idx >= 0) selectCountry(idx);
  });
}

function selectCountry(idx: number) {
  state.selected = idx;
  if (idx >= 0 && state.chapter === "time") goChapter("where");
  refresh();
  if (idx >= 0) {
    const c = countries[idx]!;
    ($("srLive") as HTMLElement).textContent = `${c.name}: ${formatValue(state.layer, c, state.level)}`;
  }
}

// ---------------------------------------------------------------- drawers (moved off-stage: text lives here now)
function closeDrawers() { for (const id of ["tableDrawer", "teachDrawer", "methodsDrawer"]) $(id).hidden = true; }
function openDrawer(id: string) {
  closeDrawers();
  $(id).hidden = false;
  $(id).classList.toggle("wide", id === "tableDrawer");
  $(id).querySelector<HTMLElement>("[data-close]")?.focus();
}

type SortKey = "name" | "value" | "cri" | "ndgain" | "emis" | "heat";
let tableSort: { key: SortKey; dir: 1 | -1 } = { key: "value", dir: -1 };
function layerValueForTable(c: Country): number | null {
  switch (state.layer) {
    case "cri": return c.criRank1996_2025 ?? null;
    case "vulnerability": return c.ndgainVulnerability ?? null;
    case "heat": return c.heatShareByLevel[String(state.level)] ?? null;
    case "rain": return c.rainChangeByLevel[String(state.level)] ?? null;
    case "sea": return c.seaLevelCmByLevel[String(state.level)] ?? null;
    case "emissions": return c.emissionsPerCapita ?? null;
  }
}
function renderTable() {
  const filter = (($("tableFilter") as HTMLInputElement).value || "").toLowerCase();
  const rows = countries.map((c, i) => ({ c, i, v: layerValueForTable(c) }))
    .filter(({ c }) => !filter || c.name.toLowerCase().includes(filter) || c.iso3.toLowerCase().includes(filter));
  const keyVal = (r: (typeof rows)[number]): number | string => {
    switch (tableSort.key) {
      case "name": return r.c.name;
      case "value": return r.v ?? -Infinity;
      case "cri": return r.c.criRank1996_2025 ?? Infinity;
      case "ndgain": return r.c.ndgainScore ?? -Infinity;
      case "emis": return r.c.emissionsPerCapita ?? -Infinity;
      case "heat": return r.c.heatShareByLevel[String(state.level)] ?? -Infinity;
    }
  };
  rows.sort((a, b) => {
    const ka = keyVal(a), kb = keyVal(b);
    return (typeof ka === "string" ? ka.localeCompare(String(kb)) : (ka as number) - (kb as number)) * tableSort.dir;
  });
  const def = layerById(state.layer);
  const th = (label: string, key: SortKey) =>
    `<th data-sort="${key}" tabindex="0" aria-sort="${tableSort.key === key ? (tableSort.dir === 1 ? "ascending" : "descending") : "none"}">${label}${tableSort.key === key ? (tableSort.dir === 1 ? " ▲" : " ▼") : ""}</th>`;
  $("dataTable").innerHTML =
    `<thead><tr>${th("Country", "name")}${th(`${def.name} (${state.level} °C)`, "value")}${th("CRI #", "cri")}${th("ND-GAIN", "ndgain")}${th("CO₂/person", "emis")}${th(`Heat ${state.level}°C %`, "heat")}<th></th></tr></thead>` +
    `<tbody>${rows.map(({ c, i, v }) => `<tr>
      <td>${c.name} <span class="dim">${c.iso3}</span></td>
      <td class="mono">${v == null ? "No data" : state.layer === "cri" ? `#${v}` : state.layer === "emissions" ? v.toFixed(1) : state.layer === "vulnerability" ? v.toFixed(2) : v}</td>
      <td class="mono">${c.criRank1996_2025 ?? "—"}</td><td class="mono">${c.ndgainScore?.toFixed(1) ?? "—"}</td>
      <td class="mono">${c.emissionsPerCapita?.toFixed(1) ?? "—"}</td><td class="mono">${c.heatShareByLevel[String(state.level)] ?? "—"}</td>
      <td><button class="chip-btn" data-view="${i}">→</button></td></tr>`).join("")}</tbody>`;
  $("dataTable").querySelectorAll<HTMLElement>("[data-sort]").forEach((el) => {
    const k = el.dataset.sort as SortKey;
    const act = () => {
      if (tableSort.key === k) tableSort.dir = tableSort.dir === 1 ? -1 : 1;
      else { tableSort.key = k; tableSort.dir = k === "name" ? 1 : -1; }
      renderTable();
    };
    el.addEventListener("click", act);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } });
  });
  $("dataTable").querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) =>
    b.addEventListener("click", () => { selectCountry(Number(b.dataset.view)); closeDrawers(); })
  );
}

function renderTeach() {
  const def = layerById(state.justiced ? harmLayer(state.layer) : state.layer);
  $("teachLayerName").textContent = def.name;
  $("teachBody").innerHTML = `<div class="teach-block">
    <h3>What it is</h3><p>${def.teach.what}</p>
    <h3>Why it matters</h3><p>${def.teach.why}</p>
    <h3>Classroom question</h3><p>${def.teach.question}</p>
    <h3>Caveat — read this one out loud</h3><p>${def.teach.caveat}</p>
    <p>${def.measures}</p>
    <div>${sourceChip(def.sourceKey, "ⓘ source")}</div></div>`;
}

function renderMethods() {
  const rows = (manifest?.datasets ?? []).map((d) =>
    `<tr><td>${d.dataset}</td><td class="${d.status === "live" ? "status-live" : "status-snapshot"}">${d.status}</td><td>${d.accessedAt}</td><td>${d.url ? `<a href="${d.url}" target="_blank" rel="noopener">source</a>` : "—"}${d.note ? `<br><span class="dim">${d.note}</span>` : ""}</td></tr>`
  ).join("");
  const checks = (manifest?.validation.retractionChecks ?? [])
    .map((r) => `<li>${r.source}: DOI <code>${r.doi}</code> — ${r.checked ? "Crossref checked, not retracted" : "denylist-checked (Crossref unreachable at build)"}</li>`).join("");
  $("methodsBody").innerHTML = `
    <p>Every number carries a tappable ⓘ (dataset · version · accessed · licence). Values are pulled at build time by <code>pipeline/build_data.py</code> into versioned JSON — never hard-coded.</p>
    <h3>Datasets (${manifest?.generatedAt ?? "—"})</h3>
    <div class="table-scroll"><table class="methods-table"><thead><tr><th>Dataset</th><th>Status</th><th>Accessed</th><th>Link / note</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3>The ten rules (pipeline enforces; failure keeps last good data)</h3>
    <ol>
      <li>Baseline printed on every temperature (1850–1900, and 1991–2020 where published).</li>
      <li>Monthly, 12-month and human-induced are distinct needles; daily is a preliminary ghost.</li>
      <li>Budget is a range: likelihood 50/67/83% × source IGCC/GCB, CO₂ only.</li>
      <li>Countdown recalculated from budget as-of + current rate, stamped on screen.</li>
      <li>Retraction check on every DOI. <strong>Kotz et al. (Nature 2024) was retracted Dec 2025 — never cited.</strong></li>
      <li>Projections labelled pattern model v1 until the CCKP CMIP6 grid join.</li>
      <li>Preliminary/projected values marked dotted or “projected”.</li>
      <li>Index edition stored with every value (CRI 2027 ≠ CRI 2026).</li>
      <li>Missing = hollow “No data”, never zero.</li>
      <li>Source chip on every headline number.</li>
    </ol>
    <h3>Retraction checks</h3><ul>${checks || "<li>No DOI-bearing sources.</li>"}</ul>
    <h3>Pattern-model honesty</h3>
    <p>Heat/rain/sea layers are pattern model v1 calibrated to published anchors (Lenton et al. 2023; IPCC AR6), reproducing ≈${globalHeatShare(countries, 2.7).pct.toFixed(0)}% in dangerous heat at 2.7 °C (≈${globalHeatShare(countries, 2.7).peopleBn.toFixed(1)} bn; published ≈22% / 2 bn). INFORM live file is bot-walled at build; only its snapshot is shown, flagged.</p>
    <h3>Unmatched countries</h3><p>${manifest?.unmatchedCountries.length ? manifest.unmatchedCountries.join("; ") : "None."}</p>
    <p class="dim small">Checksums: ${Object.entries(manifest?.files ?? {}).map(([k, v]) => `${k} ${v.sha256.slice(0, 12)}…`).join(" · ")}</p>`;
}

// ---------------------------------------------------------------- ambient (auto-playing story)
function drawAmbientMap(phase: number) {
  const canvas = $("ambientCanvas") as HTMLCanvasElement;
  if (canvas.hidden || !ambientMap) return;
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const layer = LAYERS[ambientLayerIdx % LAYERS.length]!.id;
  ambientMap.resizeAndDraw({ layer, level: state.level, night: false, selected: -1, hoverDot: -1, breathe: reducedMotion ? 0 : phase }, Math.max(320, r.width), Math.max(320, r.height), dpr);
  const cap = document.getElementById("ambientCaption");
  if (cap) cap.textContent = layerById(layer).short;
}
function setAmbient(on: boolean) {
  state.ambient = on;
  $("ambient").hidden = !on;
  document.body.style.overflow = on ? "hidden" : "";
  window.clearInterval(ambientTimer);
  cancelAnimationFrame(ambientRaf);
  if (on) {
    const start = performance.now();
    const loop = (now: number) => { drawAmbientMap(((now - start) / 9000) % 1); if (state.ambient) ambientRaf = requestAnimationFrame(loop); };
    ambientRaf = requestAnimationFrame(loop);
    ambientTimer = window.setInterval(() => { ambientLayerIdx++; }, 12000);
    tickClock();
  } else drawMaps();
}

// ---------------------------------------------------------------- map pointer (shared by both justice canvases)
function attachMap(canvas: HTMLCanvasElement, map: () => DotMap | null, layer: () => LayerId) {
  const tip = $("tip") as HTMLElement;
  const posOf = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  canvas.addEventListener("pointermove", (e) => {
    const m = map(); if (!m) return;
    const p = posOf(e);
    const hit = m.hitTest(p.x, p.y);
    if (hit !== hoverDot) { hoverDot = hit; drawMaps(); }
    if (hit >= 0) {
      const c = m.countryAt(hit);
      tip.hidden = false;
      tip.innerHTML = c
        ? `<strong>${c.name} (${c.iso3})</strong>${formatValue(layer(), c, state.level)}${c.emissionsPerCapita != null && layer() !== "emissions" ? `<span class="t-sub">CO₂/person ${c.emissionsPerCapita.toFixed(1)} t</span>` : ""}`
        : `<strong>${dots.iso[hit] ?? ""}</strong>No country data.`;
      const stage = $("stage").getBoundingClientRect();
      tip.style.left = Math.min(stage.width - 250, Math.max(6, e.clientX - stage.left + 14)) + "px";
      tip.style.top = Math.max(6, e.clientY - stage.top - 10) + "px";
    } else tip.hidden = true;
  });
  canvas.addEventListener("pointerleave", () => { tip.hidden = true; if (hoverDot !== -1) { hoverDot = -1; drawMaps(); } });
  canvas.addEventListener("click", (e) => {
    const m = map(); if (!m) return;
    const p = posOf(e as PointerEvent);
    const hit = m.hitTest(p.x, p.y);
    if (hit >= 0) { const ci = dots.c[hit]!; if (ci >= 0) selectCountry(ci); }
  });
}

// ---------------------------------------------------------------- init
async function loadJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json() as Promise<T>;
}

async function init() {
  await Promise.all([
    loadJSON<Indicators>("data/indicators.json").then((d) => (indicators = d)),
    loadJSON<{ countries: Country[] }>("data/countries.json").then((d) => (countries = d.countries)),
    loadJSON<DotsData>("data/dots.json").then((d) => (dots = d)),
    loadJSON<Manifest>("data/manifest.json").then((d) => (manifest = d)).catch(() => (manifest = null)),
  ]);
  $("mapLoading").hidden = true;

  dotMap = new DotMap($("dotCanvas") as HTMLCanvasElement, dots, countries);
  justiceMap = new DotMap($("justiceCanvas") as HTMLCanvasElement, dots, countries);
  ambientMap = new DotMap($("ambientCanvas") as HTMLCanvasElement, dots, countries);

  $("countryList").innerHTML = countries.map((c) => `<option value="${c.name.replace(/"/g, "&quot;")}" label="${c.iso3}">`).join("");

  $("likelihoodSeg").querySelectorAll<HTMLButtonElement>(".seg").forEach((b) =>
    b.addEventListener("click", () => {
      state.likelihood = b.dataset.like as State["likelihood"];
      $("likelihoodSeg").querySelectorAll(".seg").forEach((x) => {
        x.classList.toggle("active", x === b);
        x.setAttribute("aria-checked", String(x === b));
      });
      refresh();
    })
  );

  ($("levelRange") as HTMLInputElement).addEventListener("input", (e) => {
    setLevel(WARMING_LEVELS[Number((e.target as HTMLInputElement).value)]!);
  });

  $("nightBtn").addEventListener("click", (e) => {
    state.night = !state.night;
    (e.currentTarget as HTMLElement).setAttribute("aria-pressed", String(state.night));
    drawMaps();
  });
  $("tableBtn").addEventListener("click", () => { renderTable(); openDrawer("tableDrawer"); });
  $("teachBtn").addEventListener("click", () => { renderTeach(); openDrawer("teachDrawer"); });
  $("methodsBtn").addEventListener("click", () => { renderMethods(); openDrawer("methodsDrawer"); });
  $("ambientBtn").addEventListener("click", () => setAmbient(true));
  $("ambientExit").addEventListener("click", () => setAmbient(false));
  document.querySelectorAll<HTMLElement>("[data-close]").forEach((b) => b.addEventListener("click", closeDrawers));
  $("tableFilter").addEventListener("input", renderTable);
  $("clockMini").addEventListener("click", () => goChapter("time"));

  $("chartsBtn").addEventListener("click", (e) => {
    const panel = $("chartsPanel");
    panel.hidden = !panel.hidden;
    (e.currentTarget as HTMLElement).setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden && !chartsDrawn) {
      drawKeeling($("keelingCanvas") as HTMLCanvasElement, indicators);
      drawStripes($("stripesCanvas") as HTMLCanvasElement, indicators);
      $("chartsNote").textContent = `CO₂ ${indicators.co2LatestPpm.value.toFixed(0)} ppm vs 280 pre-industrial · stripes vs ${indicators.warmingStripes.baseline} (${indicators.warmingStripes.status})`;
      chartsDrawn = true;
    }
  });

  ($("langSelect") as HTMLSelectElement).addEventListener("change", (e) => {
    state.lang = (e.target as HTMLSelectElement).value as Lang;
    document.documentElement.lang = state.lang;
    renderChapterRail();
    refresh();
    if (!$("tableDrawer").hidden) renderTable();
  });

  const search = $("countrySearch") as HTMLInputElement;
  search.addEventListener("change", () => {
    const q = search.value.trim().toLowerCase();
    const idx = countries.findIndex((c) => c.name.toLowerCase() === q || c.iso3.toLowerCase() === q);
    if (idx >= 0) { if (state.chapter === "time") goChapter("who"); selectCountry(idx); }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { if (state.ambient) setAmbient(false); else closeDrawers(); }
    if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "SELECT") return;
    const idx = CHAPTERS.findIndex((c) => c.id === state.chapter);
    if (e.key === "ArrowRight") goChapter(CHAPTERS[Math.min(CHAPTERS.length - 1, idx + 1)]!.id);
    if (e.key === "ArrowLeft") goChapter(CHAPTERS[Math.max(0, idx - 1)]!.id);
  });

  attachMap($("dotCanvas") as HTMLCanvasElement, () => dotMap, () => (state.justiced ? harmLayer(state.layer) : state.layer));
  attachMap($("justiceCanvas") as HTMLCanvasElement, () => justiceMap, () => "emissions");

  window.addEventListener("resize", () => { drawMaps(); if (state.ambient) drawAmbientMap(0); });

  renderBudgetControls();
  renderChapterRail();
  goChapter("time");
  setInterval(tickClock, 1000);
  $("footerData").textContent =
    `${indicators.pipelineAccessedAt} · ${countries.length} countries · ${dots.count.toLocaleString("en-GB")} dots`;
}

init().catch((err) => {
  console.error(err);
  $("mapLoading").textContent = "Could not load data/*.json — run pipeline/build_data.py";
});
