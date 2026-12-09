import type { ReportHeatmapLayer } from './report.model';
import { discreteColorAt, normalizedStops } from './report-colorscale.util';

export type ReportSceneLabelKind = 'existingBs' | 'suggestedBs' | 'ris' | 'ue';

/** Pixel position inside a rendered view. */
export interface ReportSceneLabel {
  x: number;
  y: number;
  text: string;
  kind: ReportSceneLabelKind;
}

export interface ReportSceneView {
  title: string;
  canvas: HTMLCanvasElement;
  labels: ReportSceneLabel[];
}

const FONT_FAMILY = '"Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif';
const LEGEND_WIDTH = 280;
const VIEW_GAP = 36;
const VIEW_TITLE_H = 52;

const LABEL_STYLE: Record<ReportSceneLabelKind, { bg: string; fg: string; border: string; size: number }> = {
  existingBs: { bg: '#ffffff', fg: '#111827', border: '#111827', size: 26 },
  suggestedBs: { bg: '#22c55e', fg: '#ffffff', border: '#14532d', size: 26 },
  ris: { bg: '#7c3aed', fg: '#ffffff', border: '#4c1d95', size: 24 },
  ue: { bg: 'rgba(17,24,39,0.82)', fg: '#ffffff', border: 'rgba(17,24,39,0.9)', size: 20 },
};

/**
 * Views stacked vertically (each with title, device labels and north arrow),
 * colour legend on the right. Returns a JPEG data URL.
 */
export function composeSceneHeatmapImage(
  views: ReportSceneView[],
  layer: ReportHeatmapLayer,
): { dataUrl: string; aspect: number } {
  const viewW = Math.max(...views.map((v) => v.canvas.width));
  const height =
    views.reduce((h, v) => h + VIEW_TITLE_H + v.canvas.height, 0) + VIEW_GAP * Math.max(0, views.length - 1);
  const canvas = document.createElement('canvas');
  canvas.width = viewW + LEGEND_WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let y = 0;
  for (const view of views) {
    ctx.fillStyle = '#1f3a5f';
    ctx.fillRect(0, y + 8, 8, VIEW_TITLE_H - 16);
    ctx.font = `700 30px ${FONT_FAMILY}`;
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(view.title, 20, y + VIEW_TITLE_H / 2);
    y += VIEW_TITLE_H;

    const x0 = Math.round((viewW - view.canvas.width) / 2);
    ctx.drawImage(view.canvas, x0, y);
    ctx.save();
    ctx.translate(x0, y);
    const order: ReportSceneLabelKind[] = ['ue', 'ris', 'existingBs', 'suggestedBs'];
    for (const kind of order) {
      for (const label of view.labels) {
        if (label.kind === kind) drawLabel(ctx, label, view.canvas.width, view.canvas.height);
      }
    }
    drawNorthArrow(ctx, 56, 56);
    ctx.strokeStyle = '#d1d5db';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, view.canvas.width - 2, view.canvas.height - 2);
    ctx.restore();

    y += view.canvas.height + VIEW_GAP;
  }

  drawLegend(ctx, layer, viewW, VIEW_TITLE_H, Math.min(height, VIEW_TITLE_H + 900));

  return { dataUrl: canvas.toDataURL('image/jpeg', 0.92), aspect: canvas.height / canvas.width };
}

/** WebGL read-back (bottom-up RGBA) → top-down canvas, alpha forced opaque. */
export function pixelsToCanvas(pixels: ArrayBufferView, width: number, height: number): HTMLCanvasElement {
  const src = new Uint8Array(pixels.buffer, pixels.byteOffset, width * height * 4);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(width, height);
  const rowBytes = width * 4;
  for (let row = 0; row < height; row++) {
    const from = (height - 1 - row) * rowBytes;
    img.data.set(src.subarray(from, from + rowBytes), row * rowBytes);
  }
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function drawLabel(ctx: CanvasRenderingContext2D, label: ReportSceneLabel, w: number, h: number): void {
  const style = LABEL_STYLE[label.kind];
  if (label.x < 0 || label.y < 0 || label.x > w || label.y > h) return;

  ctx.font = `600 ${style.size}px ${FONT_FAMILY}`;
  const padX = 10;
  const boxH = style.size + 12;
  const boxW = ctx.measureText(label.text).width + padX * 2;
  const stem = label.kind === 'ue' ? 18 : 34;
  const bx = clamp(label.x - boxW / 2, 2, w - boxW - 2);
  const by = clamp(label.y - stem - boxH, 2, h - boxH - 2);

  ctx.strokeStyle = style.border;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(label.x, label.y);
  ctx.lineTo(label.x, by + boxH);
  ctx.stroke();

  ctx.fillStyle = style.border;
  ctx.beginPath();
  ctx.arc(label.x, label.y, 5, 0, Math.PI * 2);
  ctx.fill();

  roundRect(ctx, bx, by, boxW, boxH, 8);
  ctx.fillStyle = style.bg;
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = style.fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label.text, bx + padX, by + boxH / 2 + 1);
}

function drawNorthArrow(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 38, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fill();
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy - 28);
  ctx.lineTo(cx + 12, cy + 8);
  ctx.lineTo(cx, cy + 2);
  ctx.lineTo(cx - 12, cy + 8);
  ctx.closePath();
  ctx.fillStyle = '#dc2626';
  ctx.fill();

  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy + 24);
  ctx.restore();
}

function drawLegend(
  ctx: CanvasRenderingContext2D,
  layer: ReportHeatmapLayer,
  x0: number,
  top: number,
  bottom: number,
): void {
  const left = x0 + 28;
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 26px ${FONT_FAMILY}`;
  const titleBottom = wrapText(ctx, layer.colorbarTitle, left, top + 8, LEGEND_WIDTH - 40, 32);

  if (layer.discreteTicks) {
    ctx.font = `500 24px ${FONT_FAMILY}`;
    let y = titleBottom + 24;
    layer.discreteTicks.values.forEach((value, idx) => {
      if (y > bottom - 40) return;
      ctx.fillStyle = discreteColorAt(layer, value);
      ctx.fillRect(left, y, 40, 30);
      ctx.strokeStyle = '#6b7280';
      ctx.lineWidth = 1;
      ctx.strokeRect(left, y, 40, 30);
      ctx.fillStyle = '#111827';
      ctx.textBaseline = 'middle';
      ctx.fillText(layer.discreteTicks!.labels[idx] ?? String(value), left + 54, y + 15);
      y += 46;
    });
    return;
  }

  const barTop = titleBottom + 30;
  const barBottom = bottom - 30;
  const barW = 40;
  const grad = ctx.createLinearGradient(0, barBottom, 0, barTop);
  for (const [t, color] of normalizedStops(layer.colorscale)) grad.addColorStop(t, color);
  ctx.fillStyle = grad;
  ctx.fillRect(left, barTop, barW, barBottom - barTop);
  ctx.strokeStyle = '#6b7280';
  ctx.lineWidth = 1;
  ctx.strokeRect(left, barTop, barW, barBottom - barTop);

  ctx.font = `500 24px ${FONT_FAMILY}`;
  ctx.fillStyle = '#111827';
  ctx.textBaseline = 'middle';
  const ticks = 6;
  const span = layer.zmax - layer.zmin;
  for (let i = 0; i < ticks; i++) {
    const r = i / (ticks - 1);
    const value = layer.zmin + span * r;
    const y = barBottom - (barBottom - barTop) * r;
    ctx.beginPath();
    ctx.moveTo(left + barW, y);
    ctx.lineTo(left + barW + 8, y);
    ctx.stroke();
    ctx.fillText(formatTick(value, span), left + barW + 14, y);
  }
}

function formatTick(value: number, span: number): string {
  if (Math.abs(span) >= 50) return String(Math.round(value));
  return (Math.round(value * 10) / 10).toFixed(1);
}

/** Returns the y just below the last line. */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number,
  lineH: number,
): number {
  let line = '';
  let yy = y;
  for (const ch of text) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = ch;
      yy += lineH;
    } else {
      line = next;
    }
  }
  if (line) ctx.fillText(line, x, yy);
  return yy + lineH;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
