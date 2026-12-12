import { describe, it, expect } from "vitest";
import { CHAPTERS, caption, countryStory, justiceCounterpart, harmLayer, exhaustionYear } from "./story";
import type { Country } from "./types";

const mk = (p: Partial<Country>): Country =>
  ({
    iso3: "XXX", name: "X", centroidLat: 0,
    heatShareByLevel: { "1.5": 4, "2.7": 22 },
    rainChangeByLevel: { "1.5": -1, "2.7": -5 },
    seaLevelCmByLevel: { "1.5": 38, "2.7": 62 },
    ...p,
  } as Country);

const countries: Country[] = [
  mk({ iso3: "DOM", name: "Dominica", criRank1996_2025: 1, emissionsPerCapita: 1.3, heatShareByLevel: { "2.7": 10 }, population: 66_000 }),
  mk({ iso3: "QAT", name: "Qatar", criRank1996_2025: 90, emissionsPerCapita: 47.3, heatShareByLevel: { "2.7": 80 }, population: 2_900_000 }),
  mk({ iso3: "IND", name: "India", criRank1996_2025: 10, emissionsPerCapita: 2.0, heatShareByLevel: { "1.5": 12, "2.7": 40 }, seaLevelCmByLevel: { "1.5": 38, "2.7": 62 }, population: 1_400_000_000 }),
];

describe("story chapters", () => {
  it("four beats in order, justice last", () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual(["time", "where", "who", "justice"]);
    expect(CHAPTERS[3]!.justice).toBe(true);
  });
  it("captions are one line driven by live state", () => {
    const base = { chapter: "time" as const, level: 1.5 as const, layer: "heat" as const, yearsLeft: 3.0, remainingGt: 130, selected: null };
    expect(caption(base, countries)).toContain("3.0 years");
    const where27 = caption({ ...base, chapter: "where", level: 2.7 }, countries);
    const where15 = caption({ ...base, chapter: "where", level: 1.5 }, countries);
    expect(where27).not.toBe(where15);
    expect(where27).toContain("2.7 °C");
    expect(caption({ ...base, chapter: "who" }, countries)).toBe("Tap a country.");
    expect(caption({ ...base, chapter: "who", selected: countries[2]! }, countries)).toContain("India");
  });
});

describe("interconnections", () => {
  it("country story follows the warming spine", () => {
    const s15 = countryStory(countries[2]!, 1.5, 4.7);
    const s27 = countryStory(countries[2]!, 2.7, 4.7);
    expect(s27.heatPct).toBeGreaterThan(s15.heatPct!);
    expect(s27.seaCm).toBeGreaterThan(s15.seaCm!);
    expect(countryStory(mk({}), 2.7, 4.7).emissionsVsWorld).toBeNull();
  });
  it("justice counterpart pairs low emitters with top emitter and vice versa", () => {
    expect(justiceCounterpart(countries[0]!, countries)?.iso3).toBe("QAT");
    expect(justiceCounterpart(countries[1]!, countries)?.iso3).toBe("DOM");
  });
  it("harm layer never shows emissions on the left of the split", () => {
    expect(harmLayer("emissions")).toBe("heat");
    expect(harmLayer("cri")).toBe("cri");
  });
  it("exhaustion year advances with years left", () => {
    const now = new Date("2026-06-01T00:00:00Z");
    expect(exhaustionYear(now, 3.0)).toBe(2029);
    expect(exhaustionYear(now, 0.5)).toBe(2027);
  });
});
