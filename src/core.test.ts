import { describe, it, expect } from "vitest";
import { harmRamp, emissionsRamp, divergingRamp, normalise } from "./colors";
import { tonnesPerSecond, remainingGt, yearsLeft } from "./budget";
import { rainChangePct, dotHeatShare, seaLevelCm, LAYERS } from "./layers";
import { mollweide, subsolar } from "./map";

describe("colours", () => {
  it("ramps are deterministic and clamped", () => {
    expect(harmRamp(0)).toBe(harmRamp(0));
    expect(harmRamp(-1)).toBe(harmRamp(0));
    expect(harmRamp(2)).toBe(harmRamp(1));
    expect(harmRamp(0)).not.toBe(harmRamp(1));
  });

  it("harm and emissions families differ", () => {
    expect(harmRamp(0.5)).not.toBe(emissionsRamp(0.5));
    expect(divergingRamp(0.5)).toBe(divergingRamp(0.5));
  });

  it("normalise clamps and logs", () => {
    expect(normalise(5, 0, 10)).toBe(0.5);
    expect(normalise(99, 0, 10)).toBe(1);
    expect(normalise(10, 1, 100, true)).toBeCloseTo(0.5, 5);
    expect(normalise(5, 5, 5)).toBe(0);
  });
});

describe("carbon budget (rule 4: recalculate, stamp as-of)", () => {
  it("tick rate ~1,370 t/s at 43.3 Gt/yr", () => {
    expect(tonnesPerSecond(43.3)).toBeGreaterThan(1300);
    expect(tonnesPerSecond(43.3)).toBeLessThan(1450);
  });

  it("remaining declines from the as-of budget", () => {
    const r0 = remainingGt(130, "2026-01-01", 43.3, new Date("2026-01-01T00:00:00Z"));
    expect(r0).toBeCloseTo(130, 6);
    const r1 = remainingGt(130, "2026-01-01", 43.3, new Date("2027-01-01T00:00:00Z"));
    expect(r1).toBeCloseTo(130 - 43.3 * (365 / 365.25), 1);
  });

  it("years left = remaining / rate", () => {
    expect(yearsLeft(130, 43.3)).toBeCloseTo(3.002, 2);
    expect(yearsLeft(30, 43.3)).toBeLessThan(1);
  });
});

describe("map projection & night shading", () => {
  it("mollweide: equator centre, dateline extremes, poles bounded", () => {
    const [cx, cy] = mollweide(0, 0);
    expect(cx).toBeCloseTo(0, 6);
    expect(cy).toBeCloseTo(0, 6);
    const [lx] = mollweide(0, -180);
    const [rx] = mollweide(0, 180);
    expect(rx - lx).toBeCloseTo(4 * Math.SQRT2, 4);
    const [, py] = mollweide(90, 0);
    expect(py).toBeCloseTo(Math.SQRT2, 4);
    const [, ny] = mollweide(-90, 0);
    expect(ny).toBeCloseTo(-Math.SQRT2, 4);
  });

  it("subsolar longitude ~0 at 12:00 UTC, ~180/-180 at midnight UTC", () => {
    expect(Math.abs(subsolar(new Date("2026-06-21T12:00:00Z")).lon)).toBeLessThan(2);
    expect(Math.abs(subsolar(new Date("2026-06-21T00:00:00Z")).lon)).toBeGreaterThan(175);
  });

  it("june solstice declination is northern summer", () => {
    expect(subsolar(new Date("2026-06-21T12:00:00Z")).lat).toBeGreaterThan(20);
    expect(subsolar(new Date("2026-12-21T12:00:00Z")).lat).toBeLessThan(-20);
  });
});

describe("pattern model parity with pipeline/seeds", () => {
  it("rainfall bands match pipeline constants", () => {
    expect(rainChangePct(5, 3.0)).toBeCloseTo(3.0 * 1.8, 5);
    expect(rainChangePct(28, 3.0)).toBeCloseTo(-3.5 * 1.8, 5);
    expect(rainChangePct(70, 3.0)).toBeCloseTo(4.0 * 1.8, 5);
    expect(rainChangePct(28, 1.2)).toBe(0);
  });

  it("heat share rises with warming and warmth", () => {
    expect(dotHeatShare(28, 3.0)).toBeGreaterThan(dotHeatShare(28, 1.5));
    expect(dotHeatShare(28, 2.7)).toBeGreaterThan(dotHeatShare(5, 2.7));
  });

  it("sea level rises with level; islands higher", () => {
    expect(seaLevelCm(10, 3.0, "DMA")).toBeGreaterThan(seaLevelCm(10, 3.0, "FRA"));
    expect(seaLevelCm(10, 1.5, "FRA")).toBeLessThan(seaLevelCm(10, 3.0, "FRA"));
  });

  it("every layer has teach content and a source key", () => {
    for (const l of LAYERS) {
      expect(l.teach.question).toContain("?");
      expect(l.sourceKey.length).toBeGreaterThan(0);
      expect(l.measures.length).toBeGreaterThan(20);
    }
  });
});
