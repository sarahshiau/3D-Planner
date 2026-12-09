import type { ReportHeatmapLayer } from './report.model';

type Rgb = [number, number, number];

export function normalizedStops(colorscale: any): Array<[number, string]> {
  if (!Array.isArray(colorscale) || colorscale.length === 0) {
    return [
      [0, '#1f3cff'],
      [1, '#ff0000'],
    ];
  }
  return colorscale
    .filter((s: any) => Array.isArray(s) && s.length >= 2)
    .map((s: any) => [Math.max(0, Math.min(1, Number(s[0]))), String(s[1])] as [number, string])
    .sort((a: [number, string], b: [number, string]) => a[0] - b[0]);
}

/** Colour of a discrete value: the last stop at or below its normalized position. */
export function discreteColorAt(layer: ReportHeatmapLayer, value: number): string {
  const stops = normalizedStops(layer.colorscale);
  const span = layer.zmax - layer.zmin || 1;
  const t = Math.max(0, Math.min(1, (value - layer.zmin) / span));
  let color = stops[0][1];
  for (const [st, c] of stops) {
    if (st <= t + 1e-9) color = c;
  }
  return color;
}

/**
 * Heatmap matrix → canvas (1 px per cell). Canvas row 0 is the field's north edge
 * (z[last]); null cells stay transparent.
 */
export function buildHeatmapCanvas(layer: ReportHeatmapLayer): HTMLCanvasElement | null {
  const rows = layer.z.length;
  const cols = rows > 0 ? (layer.z[0]?.length ?? 0) : 0;
  if (rows === 0 || cols === 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(cols, rows);
  const data = img.data;

  const span = layer.zmax - layer.zmin || 1;
  const lut = layer.smooth ? buildLut(layer.colorscale) : null;
  const discreteCache = new Map<number, Rgb>();

  for (let j = 0; j < rows; j++) {
    const src = layer.z[j];
    const r = rows - 1 - j;
    for (let i = 0; i < cols; i++) {
      const v = src?.[i];
      const o = (r * cols + i) * 4;
      if (v == null || !Number.isFinite(v)) {
        data[o + 3] = 0;
        continue;
      }
      let rgb: Rgb;
      if (lut) {
        const t = Math.max(0, Math.min(1, (v - layer.zmin) / span));
        rgb = lut[Math.round(t * 255)];
      } else {
        const key = Math.round(v * 1000) / 1000;
        let cached = discreteCache.get(key);
        if (!cached) {
          cached = parseColor(discreteColorAt(layer, v));
          discreteCache.set(key, cached);
        }
        rgb = cached;
      }
      data[o] = rgb[0];
      data[o + 1] = rgb[1];
      data[o + 2] = rgb[2];
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildLut(colorscale: any): Rgb[] {
  const stops = normalizedStops(colorscale).map(([t, c]) => [t, parseColor(c)] as [number, Rgb]);
  const lut: Rgb[] = [];
  for (let k = 0; k < 256; k++) {
    const t = k / 255;
    let lo = stops[0];
    let hi = stops[stops.length - 1];
    for (let s = 0; s < stops.length - 1; s++) {
      if (t >= stops[s][0] && t <= stops[s + 1][0]) {
        lo = stops[s];
        hi = stops[s + 1];
        break;
      }
    }
    const f = hi[0] > lo[0] ? (t - lo[0]) / (hi[0] - lo[0]) : 0;
    lut.push([
      Math.round(lo[1][0] + (hi[1][0] - lo[1][0]) * f),
      Math.round(lo[1][1] + (hi[1][1] - lo[1][1]) * f),
      Math.round(lo[1][2] + (hi[1][2] - lo[1][2]) * f),
    ]);
  }
  return lut;
}

function parseColor(color: string): Rgb {
  const c = color.trim();
  if (c.startsWith('#')) {
    const hex =
      c.length === 4
        ? c
            .slice(1)
            .split('')
            .map((x) => x + x)
            .join('')
        : c.slice(1, 7);
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  const m = c.match(/rgba?\(([^)]+)\)/i);
  if (m) {
    const [r, g, b] = m[1].split(',').map((x) => Number(x.trim()));
    return [r || 0, g || 0, b || 0];
  }
  return [128, 128, 128];
}
