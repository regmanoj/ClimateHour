import type { Country } from "./types";
import { globalHeatShare, type LayerId, type WarmingLevel } from "./layers";

/**
 * The interconnected story core (redesign).
 *
 * One shared thread drives the whole stage — there are no independent widgets:
 *
 *   likelihood + budget source ──► clock ──► years left
 *   warming level (the spine)  ──► meter marker, map layers, global heat,
 *                                   country projections, sea gauge projection
 *   chapter                    ──► suggested layer + level (user can override)
 *   selected country           ──► map highlight + sheet + justice counterpart
 *   justice mode               ──► twin maps (harm | emissions), same level
 *
 * Everything below is pure so the connections are unit-testable, not wired
 * by accident in the DOM layer.
 */

export type ChapterId = "time" | "where" | "who" | "justice";

export interface Chapter {
  id: ChapterId;
  n: number;
  /** One-word rail label. */
  short: string;
  /** One-line caption seed — dynamic numbers are injected by caption(). */
  line: string;
  /** Suggested lens when the chapter opens. Never locks the user out. */
  layer: LayerId;
  level: WarmingLevel;
  justice: boolean;
}

export const CHAPTERS: Chapter[] = [
  { id: "time", n: 1, short: "Time", line: "How much time is left?", layer: "heat", level: 1.5, justice: false },
  { id: "where", n: 2, short: "Where", line: "Where will it hurt?", layer: "heat", level: 2.7, justice: false },
  { id: "who", n: 3, short: "Who", line: "Tap a country.", layer: "cri", level: 2.7, justice: false },
  { id: "justice", n: 4, short: "Justice", line: "Hurt most ≠ emitted most.", layer: "heat", level: 2.7, justice: true },
];

export function chapterById(id: ChapterId): Chapter {
  return CHAPTERS.find((c) => c.id === id)!;
}

export interface CaptionState {
  chapter: ChapterId;
  level: WarmingLevel;
  layer: LayerId;
  yearsLeft: number;
  remainingGt: number;
  selected: Country | null;
}

/** The single caption line for the stage. Numbers come from live state, so
 * scrubbing the slider / switching likelihood rewrites the story instantly. */
export function caption(s: CaptionState, countries: Country[]): string {
  const yrs = s.yearsLeft >= 0 && Number.isFinite(s.yearsLeft) ? s.yearsLeft.toFixed(1) : "0";
  switch (s.chapter) {
    case "time":
      return `${yrs} years of budget left for 1.5 °C — at today's rate.`;
    case "where": {
      if (s.layer === "heat") {
        const g = globalHeatShare(countries, s.level);
        return `At ${s.level} °C, ≈${g.pct.toFixed(0)}% of people (${g.peopleBn.toFixed(1)} bn) live in dangerous heat.`;
      }
      if (s.layer === "rain") return `Rain shifts by ${s.level} °C — tropics wetter, subtropics drier.`;
      if (s.layer === "sea") return `By 2100 at ${s.level} °C, seas rise tens of cm — islands first.`;
      if (s.layer === "emissions") return `Per person, CO₂ — the other half of the story.`;
      return chapterById(s.chapter).line;
    }
    case "who":
      return s.selected ? `${s.selected.name} — at ${s.level} °C.` : "Tap a country.";
    case "justice":
      return "Mostly hurt ≠ mostly emitted.";
  }
}

export interface CountryStory {
  heatPct: number | null;
  rainPct: number | null;
  seaCm: number | null;
  emissionsT: number | null;
  /** emissions ÷ world average; null when either side is missing. */
  emissionsVsWorld: number | null;
  criRank: number | null;
  vulnerability: number | null;
  sensitivity: number | null;
  readiness: number | null;
}

/** The visual-only numbers behind the country sheet (no bullet prose). */
export function countryStory(c: Country, level: WarmingLevel, worldEmissions: number | null): CountryStory {
  const key = String(level);
  return {
    heatPct: c.heatShareByLevel[key] ?? null,
    rainPct: c.rainChangeByLevel[key] ?? null,
    seaCm: c.seaLevelCmByLevel[key] ?? null,
    emissionsT: c.emissionsPerCapita ?? null,
    emissionsVsWorld:
      c.emissionsPerCapita != null && worldEmissions ? c.emissionsPerCapita / worldEmissions : null,
    criRank: c.criRank1996_2025 ?? null,
    vulnerability: c.ndgainVulnerability ?? null,
    sensitivity: c.ndgainSensitivity ?? null,
    readiness: c.ndgainReadiness ?? null,
  };
}

/**
 * Justice counterpart: the sharpest contrast for the selected country.
 * Low emitter → the highest emitter. High emitter → the most-harmed
 * (CRI rank 1 with data). Returns null when no contrast exists.
 */
export function justiceCounterpart(selected: Country, countries: Country[]): Country | null {
  const world = countries.filter((c) => c.emissionsPerCapita != null);
  if (!world.length || selected.iso3 === "") return null;
  const mine = selected.emissionsPerCapita;
  const sortedByEmissions = [...world].sort((a, b) => b.emissionsPerCapita! - a.emissionsPerCapita!);
  if (mine != null && mine <= 3) {
    // Emits little: pair with the biggest emitter (Palau/Qatar outliers kept —
    // the point is visible, the sheet labels the number honestly).
    return sortedByEmissions.find((c) => c.iso3 !== selected.iso3) ?? null;
  }
  const harmed = [...countries]
    .filter((c) => c.criRank1996_2025 != null && c.iso3 !== selected.iso3)
    .sort((a, b) => a.criRank1996_2025! - b.criRank1996_2025!);
  return harmed[0] ?? null;
}

/** Harm layer shown on the left of the justice split (emissions is right). */
export function harmLayer(layer: LayerId): LayerId {
  return layer === "emissions" ? "heat" : layer;
}

/** Year the remaining budget runs out at the current rate. */
export function exhaustionYear(now: Date, yearsLeftValue: number): number {
  if (!Number.isFinite(yearsLeftValue) || yearsLeftValue < 0) return now.getUTCFullYear();
  return now.getUTCFullYear() + Math.ceil(yearsLeftValue);
}
