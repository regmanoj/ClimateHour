import type { Indicators } from "./types";
import { divergingRamp, normalise } from "./colors";

export function drawKeeling(canvas: HTMLCanvasElement, ind: Indicators) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const h = canvas.clientHeight || 110;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const series = ind.co2MonthlySeries.filter((s) => s.ppm > 250);
  const pad = { l: 34, r: 8, t: 10, b: 18 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  if (!series.length) {
    ctx.fillStyle = "#9aa3ad";
    ctx.font = "11px system-ui";
    ctx.fillText("Keeling series unavailable in this build", pad.l, pad.t + 14);
    return;
  }
  const y0 = 1900 === series[0]!.year ? 280 : Math.min(280, series[0]!.ppm - 10);
  const y1 = Math.max(430, series[series.length - 1]!.ppm + 5);
  const x0 = series[0]!.year;
  const x1 = series[series.length - 1]!.year;
  const X = (yr: number) => pad.l + ((yr - x0) / Math.max(1, x1 - x0)) * iw;
  const Y = (ppm: number) => pad.t + (1 - (ppm - y0) / (y1 - y0)) * ih;
  // pre-industrial 280 line (Keeling reference)
  ctx.strokeStyle = "#e8c547";
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(pad.l, Y(280));
  ctx.lineTo(pad.l + iw, Y(280));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#e8c547";
  ctx.font = "10px system-ui";
  ctx.fillText("280 ppm pre-industrial", pad.l + 4, Y(280) - 4);
  // grid + labels
  ctx.fillStyle = "#9aa3ad";
  ctx.font = "10px system-ui";
  for (const gy of [300, 350, 400]) {
    if (gy > y1) continue;
    ctx.fillText(String(gy), 6, Y(gy) + 3);
  }
  ctx.fillText(String(x0), pad.l, h - 4);
  ctx.fillText(String(x1), pad.l + iw - 28, h - 4);
  // series
  ctx.strokeStyle = "#f98e09";
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  series.forEach((s, i) => {
    const px = X(s.year);
    const py = Y(s.ppm);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.stroke();
  const last = series[series.length - 1]!;
  ctx.fillStyle = "#fcffa4";
  ctx.beginPath();
  ctx.arc(X(last.year), Y(last.ppm), 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillText(`${last.ppm.toFixed(0)} ppm (${last.year})`, Math.max(pad.l, X(last.year) - 92), Math.max(pad.t + 8, Y(last.ppm) - 8));
}

export function drawStripes(canvas: HTMLCanvasElement, ind: Indicators) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 300;
  const h = canvas.clientHeight || 64;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const s = ind.warmingStripes.series;
  if (!s.length) return;
  const bw = w / s.length;
  const maxAbs = Math.max(1, ...s.map((d) => Math.abs(d.anomC)));
  // diverging ramp blue(cold) -> pale -> red(warm), centred 0
  for (let i = 0; i < s.length; i++) {
    const pad = 6;
    const t = normalise(s[i]!.anomC, -maxAbs, maxAbs);
    ctx.fillStyle = divergingRamp(t);
    ctx.fillRect(i * bw, pad, Math.max(1, bw - 0.5), h - pad * 2);
  }
  ctx.fillStyle = "#9aa3ad";
  ctx.font = "10px system-ui";
  ctx.fillText(`${s[0]!.year}`, 2, h - 2);
  const ly = s[s.length - 1]!.year;
  ctx.fillText(String(ly), w - 30, h - 2);
}
