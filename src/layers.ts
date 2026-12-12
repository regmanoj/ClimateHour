import type { Country } from "./types";
import { harmRamp, emissionsRamp, divergingRamp, normalise } from "./colors";

export type LayerId = "cri" | "vulnerability" | "heat" | "rain" | "sea" | "emissions";
export const WARMING_LEVELS = [1.2, 1.5, 2.0, 2.7, 3.0] as const;
export type WarmingLevel = (typeof WARMING_LEVELS)[number];

export interface LayerDef {
  id: LayerId;
  name: string;
  /** One-word rail label (story UI — text diet). */
  short: string;
  measures: string;
  legendMin: string;
  legendMax: string;
  legendMid?: string;
  ramp: (t: number) => string;
  /** Domain for normalisation (min,max,log) per layer. */
  domain: [number, number, boolean];
  needsLevel: boolean;
  sourceKey: string;
  teach: { what: string; why: string; question: string; caveat: string };
}

export const LAYERS: LayerDef[] = [
  {
    id: "cri",
    name: "Past losses",
    short: "Past",
    measures: "What has happened: deaths, people affected & economic loss from extreme weather, 1996–2025 (CRI 2027). Rank 1 = most affected.",
    legendMin: "Rank ~174 (least affected)",
    legendMax: "Rank 1 (most affected)",
    ramp: harmRamp,
    domain: [1, 174, false],
    needsLevel: false,
    sourceKey: "cri",
    teach: {
      what: "Germanwatch Climate Risk Index 2027 ranks ~174 countries by deaths, people affected and economic loss from extreme weather (EM-DAT), 1996–2025 and 2025 alone.",
      why: "It answers 'where has it already hurt?' Dominica, Myanmar and Honduras top the 30-year ranking; heatwaves caused nearly 70% of recorded deaths.",
      question: "Why might a rich country rank better on absolute losses but worse per person?",
      caveat: "Retrospective and relative: a low rank does NOT mean a country is safe. Germanwatch itself warns about this. Never read it as future risk.",
    },
  },
  {
    id: "vulnerability",
    name: "Vulnerability & readiness",
    short: "Risk",
    measures: "ND-GAIN vulnerability now (higher = more vulnerable): exposure + sensitivity − adaptive capacity across water, food, health, ecosystems, habitat, infrastructure.",
    legendMin: "Lower vulnerability",
    legendMax: "Higher vulnerability",
    ramp: harmRamp,
    domain: [0.25, 0.65, false],
    needsLevel: false,
    sourceKey: "ndgain",
    teach: {
      what: "ND-GAIN combines exposure and sensitivity (six sectors) with economic, governance and social readiness for 185 countries.",
      why: "Two places can face the same storm with very different consequences. Norway and Finland lead readiness; small islands and the Sahel trail.",
      question: "Which matters more for losses: hazard, or readiness? Find a country where they disagree.",
      caveat: "ND-GAIN ranks are relative — a falling rank can mean others got worse. We show the score as well as the rank.",
    },
  },
  {
    id: "heat",
    name: "Dangerous heat",
    short: "Heat",
    measures: "Share of people living where mean annual temperature reaches 29 °C+, by warming level (Lenton et al. 2023 pattern).",
    legendMin: "0% exposed",
    legendMax: "80%+ exposed",
    ramp: harmRamp,
    domain: [0, 80, false],
    needsLevel: true,
    sourceKey: "dangerousHeat",
    teach: {
      what: "Lenton et al. (2023) map the human climate niche: people pushed outside the temperature range humans have historically lived in. Here: share above a 29 °C mean-annual threshold.",
      why: "At 2.7 °C about 2 billion people (22%) face dangerous heat, vs ~5% at 1.5 °C — about 140 million more per extra 0.1 °C. India and Nigeria carry huge exposed populations.",
      question: "How much does the exposed share change between 1.5 °C and 2.7 °C for the hottest country you can find?",
      caveat: "Pattern model v1 calibrated to Lenton's published global totals (see Methods). Country values are indicative until the gridded figshare join lands; warming level is a choice, not a date.",
    },
  },
  {
    id: "rain",
    name: "Rainfall change",
    short: "Rain",
    measures: "Projected rainfall change (%) vs today at each warming level. Blue = wetter, orange = drier. CMIP6 assessed pattern.",
    legendMin: "Drier −20%",
    legendMid: "No change",
    legendMax: "Wetter +20%",
    ramp: divergingRamp,
    domain: [-20, 20, false],
    needsLevel: true,
    sourceKey: "projections",
    teach: {
      what: "Ensemble-median style pattern from IPCC AR6/CMIP6 assessments: wet-get-wetter in the deep tropics and high latitudes, drying in the subtropics.",
      why: "Water stress and flood risk follow rainfall shifts long before temperature maps feel local.",
      question: "Which latitude bands gain rain and which lose it as warming rises? Why?",
      caveat: "Pattern model v1 (ensemble-median style, 10th–90th percentile spread not yet gridded). Regional detail awaits the World Bank CCKP CMIP6 join.",
    },
  },
  {
    id: "sea",
    name: "Sea level",
    short: "Sea",
    measures: "Illustrative global-mean sea-level rise by 2100 (cm) at each warming level; higher warming = more rise, with modest regional variation.",
    legendMin: "~20 cm (1.2 °C)",
    legendMax: "~90 cm (3 °C, low-lying islands)",
    ramp: divergingRamp,
    domain: [15, 90, false],
    needsLevel: true,
    sourceKey: "projections",
    teach: {
      what: "Global mean sea level is already ~98 mm above 1993 and rising ~4.4 mm/yr — more than doubled since 1993. By 2100 the total depends on the warming level chosen.",
      why: "Every extra 10 cm redraws coastlines in deltas and small islands first.",
      question: "Why did sea level rise only 0.8 mm in 2025 despite the long-term rate?",
      caveat: "Global-mean illustrative values by warming level (pattern model v1). Local relative sea level also depends on land sinking/rising — not shown yet.",
    },
  },
  {
    id: "emissions",
    name: "Emissions per person",
    short: "CO₂",
    measures: "CO₂ per person (excl. land use, World Bank WDI). Pair this with any harm layer to see the justice gap.",
    legendMin: "Low per person",
    legendMax: "High per person (~50 t)",
    ramp: emissionsRamp,
    domain: [0, 30, true],
    needsLevel: false,
    sourceKey: "emissionsPerCapita",
    teach: {
      what: "Annual CO₂ emissions per person (fossil + industry, excluding land-use fluxes), latest World Bank year per country.",
      why: "The places painted darkest by harm layers mostly emitted least. No editorial needed — two layers side by side.",
      question: "Find a country in the worst fifth for past losses AND the lowest fifth for emissions per person. What does that mean?",
      caveat: "Per-capita fossil CO₂ only. Rich-country averages hide within-country inequality; land-use emissions are excluded here.",
    },
  },
];

export function layerById(id: LayerId): LayerDef {
  return LAYERS.find((l) => l.id === id)!;
}

/** Value used to colour a dot. Returns null for no-data (hatched, never zero). */
export function dotValue(
  layer: LayerId,
  country: Country | null,
  level: WarmingLevel,
  dotMat: number,
  dotLat: number
): number | null {
  if (!country) return null;
  switch (layer) {
    case "cri": {
      const r = country.criRank1996_2025;
      return r == null ? null : 175 - r; // invert: rank 1 -> highest severity
    }
    case "vulnerability":
      return country.ndgainVulnerability ?? null;
    case "emissions":
      return country.emissionsPerCapita ?? null;
    case "heat":
      return dotHeatShare(dotMat, level);
    case "rain":
      return rainChangePct(dotLat, level);
    case "sea":
      return seaLevelCm(dotLat, level, country.iso3);
  }
}

/** JS mirror of the pipeline pattern model (keep constants in sync — tested). */
export function dotHeatShare(mat: number, level: number): number {
  const eff = mat + (level - 1.2) * 1.25;
  return 100 / (1 + Math.exp(-(eff - 30.5) / 1.25));
}

export function rainChangePct(lat: number, level: number): number {
  const d = level - 1.2;
  const a = Math.abs(lat);
  let band: number;
  if (a < 10) band = 3.0;
  else if (a < 20) band = 1.0;
  else if (a < 35) band = -3.5;
  else if (a < 55) band = 1.5;
  else band = 4.0;
  const v = Math.round(band * d * 10) / 10;
  return v === 0 ? 0 : v;
}

const SMALL_ISLANDS = new Set([
  "DMA", "SLV", "ATG", "BRB", "COM", "CPV", "FJI", "GRD", "KIR", "MDV", "MUS", "WSM",
  "SYC", "TON", "TUV", "VUT", "SLB", "MHL", "FSM", "PLW", "JAM", "HTI", "DOM", "CUB",
  "TTO", "BHS", "BLZ", "GUY", "SUR",
]);

export function seaLevelCm(lat: number, level: number, iso3: string): number {
  const base = ({ 1.2: 20, 1.5: 38, 2.0: 50, 2.7: 62, 3.0: 70 } as Record<number, number>)[level] ?? 50;
  let regional = 1 + 0.12 * Math.sin(((lat * Math.PI) / 180) * 2);
  if (SMALL_ISLANDS.has(iso3)) regional *= 1.15;
  return Math.round(base * regional);
}

export function colourFor(layer: LayerDef, value: number | null): string {
  if (value == null) return "nodata";
  const [min, max, log] = layer.domain;
  return layer.ramp(normalise(value, min, max, log));
}

export function formatValue(layer: LayerId, country: Country | null, level: WarmingLevel): string {
  if (!country) return "No data";
  switch (layer) {
    case "cri":
      return country.criRank1996_2025 == null
        ? "No data"
        : `CRI rank ${country.criRank1996_2025} of ~174 (1996–2025)`;
    case "vulnerability":
      return country.ndgainVulnerability == null
        ? "No data"
        : `Vulnerability ${country.ndgainVulnerability.toFixed(2)} · ND-GAIN score ${country.ndgainScore?.toFixed(1)} (rank ${country.ndgainRank})`;
    case "emissions":
      return country.emissionsPerCapita == null
        ? "No data"
        : `${country.emissionsPerCapita.toFixed(1)} t CO₂ per person (${country.emissionsYear ?? ""})`;
    case "heat":
      return `≈${country.heatShareByLevel[String(level)]}% of people in dangerous heat at ${level} °C`;
    case "rain":
      return `${country.rainChangeByLevel[String(level)]}% rainfall at ${level} °C (pattern)`;
    case "sea":
      return `≈${country.seaLevelCmByLevel[String(level)]} cm sea-level rise by 2100 at ${level} °C`;
  }
}

/** Population-weighted global dangerous-heat share at a warming level. */
export function globalHeatShare(countries: Country[], level: WarmingLevel): { pct: number; peopleBn: number } {
  let num = 0, den = 0;
  for (const c of countries) {
    if (c.population && c.heatShareByLevel[String(level)] != null) {
      num += c.population * c.heatShareByLevel[String(level)]!;
      den += c.population;
    }
  }
  if (!den) return { pct: 0, peopleBn: 0 };
  const pct = num / den;
  return { pct, peopleBn: (pct / 100) * den / 1e9 };
}
