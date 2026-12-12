import type { Country, DotsData } from "./types";
import { layerById, dotValue, colourFor, type LayerId, type WarmingLevel } from "./layers";
import { NO_DATA } from "./colors";

export interface MapState {
  layer: LayerId;
  level: WarmingLevel;
  night: boolean;
  selected: number; // country index or -1
  hoverDot: number; // dot index or -1
  breathe: number; // 0..1 ambient pulse phase (ignored when reduced motion)
}

/** Mollweide equal-area projection (matches the equal-area dot grid spirit). */
export function mollweide(latDeg: number, lonDeg: number): [number, number] {
  const phi = (latDeg * Math.PI) / 180;
  const lam = (lonDeg * Math.PI) / 180;
  if (Math.abs(latDeg) >= 90) return [0, Math.sign(latDeg) * Math.SQRT2];
  let theta = phi;
  for (let i = 0; i < 10; i++) {
    const denom = 2 + 2 * Math.cos(2 * theta);
    if (Math.abs(denom) < 1e-9) break;
    const step = (2 * theta + Math.sin(2 * theta) - Math.PI * Math.sin(phi)) / denom;
    theta -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  const x = ((2 * Math.SQRT2) / Math.PI) * lam * Math.cos(theta);
  const y = Math.SQRT2 * Math.sin(theta);
  return [x, y];
}

/** Subsolar longitude/latitude for the night-shading easter egg. */
export function subsolar(date: Date): { lat: number; lon: number } {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = Math.floor((date.getTime() - start) / 86400000);
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
  const ut = date.getUTCHours() + date.getUTCMinutes() / 60;
  let lon = (12 - ut) * 15;
  lon = ((lon + 540) % 360) - 180;
  return { lat: decl, lon };
}

function isNight(lat: number, lon: number, sun: { lat: number; lon: number }): boolean {
  const f = (lat * Math.PI) / 180;
  const d = (sun.lat * Math.PI) / 180;
  const h = ((lon - sun.lon) * Math.PI) / 180;
  return Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(h) < 0;
}

export class DotMap {
  private ctx: CanvasRenderingContext2D;
  private px = new Float32Array(0);
  private py = new Float32Array(0);
  private mx = new Float32Array(0);
  private my = new Float32Array(0);
  private buckets = new Map<string, number[]>();

  constructor(private canvas: HTMLCanvasElement, private dots: DotsData, private countries: Country[]) {
    this.ctx = canvas.getContext("2d")!;
    this.mx = new Float32Array(dots.count);
    this.my = new Float32Array(dots.count);
    for (let i = 0; i < dots.count; i++) {
      const [x, y] = mollweide(dots.lat[i]!, dots.lon[i]!);
      this.mx[i] = x;
      this.my[i] = y;
    }
  }

  countryAt(dotIdx: number): Country | null {
    const ci = this.dots.c[dotIdx]!;
    return ci >= 0 ? this.countries[ci]! : null;
  }

  resizeAndDraw(state: MapState, w: number, h: number, dpr: number) {
    const { canvas, ctx } = this;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw(state, w, h);
  }

  draw(state: MapState, w: number, h: number) {
    const ctx = this.ctx;
    const n = this.dots.count;
    if (this.px.length !== n) {
      this.px = new Float32Array(n);
      this.py = new Float32Array(n);
    }
    const def = layerById(state.layer);
    const sun = subsolar(new Date());
    const scale = Math.min(w / (4 * Math.SQRT2), h / (2 * Math.SQRT2)) * 0.98;
    const cx = w / 2;
    const cy = h / 2;
    const baseR = Math.max(1.4, Math.min(w, h) / 340);
    const breatheBoost = 1 + 0.18 * Math.sin(state.breathe * Math.PI * 2);
    const r = baseR * breatheBoost;
    ctx.clearRect(0, 0, w, h);
    this.buckets.clear();
    const cell = 26;
    for (let i = 0; i < n; i++) {
      const lat = this.dots.lat[i]!;
      const lon = this.dots.lon[i]!;
      const [mx, my] = [this.mx[i]!, this.my[i]!];
      const x = cx + mx * scale;
      const y = cy - my * scale;
      this.px[i] = x;
      this.py[i] = y;
      const key = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      let b = this.buckets.get(key);
      if (!b) { b = []; this.buckets.set(key, b); }
      b.push(i);

      const country = this.countryAt(i);
      const v = dotValue(state.layer, country, state.level, this.dots.mat[i]!, lat);
      const night = state.night && isNight(lat, lon, sun);
      const sel = state.selected >= 0 && this.dots.c[i] === state.selected;
      const hov = state.hoverDot === i;
      ctx.globalAlpha = night ? 0.28 : 1;
      if (v == null) {
        ctx.beginPath();
        ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
        ctx.strokeStyle = NO_DATA;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillStyle = colourFor(def, v);
        ctx.beginPath();
        ctx.arc(x, y, hov ? r * 1.9 : sel ? r * 1.45 : r, 0, Math.PI * 2);
        ctx.fill();
        if (sel || hov) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  /** Nearest dot within maxDist px of a canvas-css position, or -1. */
  hitTest(x: number, y: number, maxDist = 16): number {
    let best = -1;
    let bestD = maxDist * maxDist;
    const cell = 26;
    for (let gx = Math.floor(x / cell) - 1; gx <= Math.floor(x / cell) + 1; gx++) {
      for (let gy = Math.floor(y / cell) - 1; gy <= Math.floor(y / cell) + 1; gy++) {
        const b = this.buckets.get(`${gx},${gy}`);
        if (!b) continue;
        for (const i of b) {
          const dx = this.px[i]! - x;
          const dy = this.py[i]! - y;
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = i; }
        }
      }
    }
    return best;
  }
}
