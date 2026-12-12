/** Perceptually uniform, colour-blind-safe ramps. Never rainbow (brief).
 * Harm layers: inferno-like sequential (one hue family, low→high).
 * Emissions: sequential blue (distinct family, so the justice view reads).
 * Change layers: diverging, centred on zero. */

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpStops(stops: RGB[], t: number): RGB {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = stops[Math.min(i, stops.length - 1)]!;
  const b = stops[Math.min(i + 1, stops.length - 1)]!;
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

function ramp(stopsHex: string[]) {
  const stops = stopsHex.map(hexToRgb);
  return (t: number) => {
    const [r, g, b] = lerpStops(stops, t);
    return `rgb(${r},${g},${b})`;
  };
}

/** Inferno-like sequential ramp (truncated bright end) for harm magnitudes. */
export const harmRamp = ramp(
  ["#1b0c41", "#420a68", "#6a176e", "#932667", "#bb3754", "#dd513a", "#f98e09", "#fca50a", "#f7d13d", "#fcffa4"]
    .slice(1)
);

/** Sequential blue ramp for emissions per person (distinct hue family). */
export const emissionsRamp = ramp(
  ["#084081", "#0868ac", "#43a2ca", "#7bccc4", "#bae4bc", "#f0f9e8"].slice().reverse()
);

/** Diverging ramp centred on zero: drying (warm) ↔ wetting (cool blue). */
export const divergingRamp = ramp(["#a63603", "#e6550d", "#fdae6b", "#fee6ce", "#f7f7f7", "#deebf7", "#9ecae1", "#3182bd", "#08519c"]);

export const NO_DATA = "#6b7280";

/** Map a value in [min,max] (clamped) to t in [0,1]; log scale available. */
export function normalise(v: number, min: number, max: number, log = false): number {
  if (log && min > 0 && max > min) {
    const t = Math.log(Math.max(v, min) / min) / Math.log(max / min);
    return Math.min(1, Math.max(0, t));
  }
  if (max === min) return 0;
  return Math.min(1, Math.max(0, (v - min) / (max - min)));
}

export function cssGradient(fn: (t: number) => string): string {
  const parts: string[] = [];
  for (let i = 0; i <= 10; i++) parts.push(`${fn(i / 10)} ${(i * 10).toFixed(0)}%`);
  return `linear-gradient(to right, ${parts.join(", ")})`;
}
