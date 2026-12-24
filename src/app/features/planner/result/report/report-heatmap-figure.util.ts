import { sourceText, type UiText } from '../../../../utils/ui-text';
import { reportLabel } from './report-label';
import type {
  ReportHeatmapLayer,
  ReportHeatmapOverlay,
  ReportOverlayObstacle,
  ReportOverlayPoint,
} from './report.model';

export interface HeatmapFigureSize {
  width: number;
  height: number;
}

const MARGIN = { l: 58, r: 120, t: 16, b: 48 };
const FIGURE_W = 1000;
const MIN_PLOT_H = 260;
const MAX_PLOT_H = 760;

/** Pixel size that keeps 1 m on X equal to 1 m on Y. */
export function resolveHeatmapFigureSize(fieldWidth: number, fieldHeight: number): HeatmapFigureSize {
  const plotW = FIGURE_W - MARGIN.l - MARGIN.r;
  const ratio = fieldWidth > 0 && fieldHeight > 0 ? fieldHeight / fieldWidth : 0.5;
  const plotH = Math.max(MIN_PLOT_H, Math.min(MAX_PLOT_H, plotW * ratio));
  return { width: FIGURE_W, height: Math.round(plotH + MARGIN.t + MARGIN.b) };
}

export function buildHeatmapReportFigure(
  layer: ReportHeatmapLayer,
  overlay: ReportHeatmapOverlay,
  fieldWidth: number,
  fieldHeight: number,
  localize: UiText = sourceText,
): { data: any[]; layout: any } {
  const rows = layer.z.length;
  const cols = rows > 0 ? (layer.z[0]?.length ?? 0) : 0;
  const cellX = cols > 0 ? fieldWidth / cols : 1;
  const cellY = rows > 0 ? fieldHeight / rows : 1;
  const xs = Array.from({ length: cols }, (_, i) => (i + 0.5) * cellX);
  const ys = Array.from({ length: rows }, (_, j) => (j + 0.5) * cellY);

  const colorbar: any = {
    title: { text: reportLabel(layer.colorbarTitle, localize), side: 'right', font: { size: 12 } },
    thickness: 16,
    len: 0.9,
    x: 1.02,
    outlinewidth: 0,
    tickfont: { size: 11 },
  };
  if (layer.discreteTicks) {
    colorbar.tickmode = 'array';
    colorbar.tickvals = layer.discreteTicks.values;
    colorbar.ticktext = layer.discreteTicks.labels.map((label) => reportLabel(label, localize));
  }

  const data: any[] = [
    {
      type: 'heatmap',
      x: xs,
      y: ys,
      z: layer.z,
      zmin: layer.zmin,
      zmax: layer.zmax,
      colorscale: layer.colorscale,
      zsmooth: layer.smooth ? 'best' : false,
      showscale: true,
      colorbar,
      hoverinfo: 'skip',
    },
  ];

  pushMarkers(data, overlay.ue, {
    name: localize('行動終端'),
    symbol: 'circle',
    color: '#111827',
    size: 6,
    showText: overlay.ue.length <= 40,
  });
  pushMarkers(data, overlay.ris, {
    name: 'RIS',
    symbol: 'diamond',
    color: '#7c3aed',
    size: 11,
    showText: true,
  });
  pushMarkers(data, overlay.existingBs, {
    name: localize(`既有${overlay.bsLabel}`),
    symbol: 'triangle-up',
    color: '#ffffff',
    lineColor: '#111827',
    size: 14,
    showText: true,
  });
  pushMarkers(data, overlay.suggestedBs, {
    name: localize(`建議${overlay.bsLabel}`),
    symbol: 'star',
    color: '#22c55e',
    lineColor: '#14532d',
    size: 16,
    showText: true,
  });

  const size = resolveHeatmapFigureSize(fieldWidth, fieldHeight);
  const layout: any = {
    width: size.width,
    height: size.height,
    margin: MARGIN,
    paper_bgcolor: '#ffffff',
    plot_bgcolor: '#eef0f3',
    font: { family: 'Noto Sans TC, Microsoft JhengHei, sans-serif', color: '#1f2937', size: 11 },
    showlegend: hasAnyMarkers(overlay),
    legend: {
      orientation: 'h',
      x: 0,
      y: -0.1,
      yanchor: 'top',
      font: { size: 11 },
      bgcolor: 'rgba(255,255,255,0)',
    },
    xaxis: {
      range: [0, fieldWidth],
      ticksuffix: 'm',
      showgrid: false,
      zeroline: false,
      mirror: true,
      showline: true,
      linecolor: '#9ca3af',
      constrain: 'domain',
    },
    yaxis: {
      range: [0, fieldHeight],
      ticksuffix: 'm',
      showgrid: false,
      zeroline: false,
      mirror: true,
      showline: true,
      linecolor: '#9ca3af',
      scaleanchor: 'x',
      scaleratio: 1,
      constrain: 'domain',
    },
    shapes: overlay.obstacles.map(obstacleToShape),
  };
  if (layout.showlegend) {
    layout.margin = { ...MARGIN, b: MARGIN.b + 26 };
    layout.height = size.height + 26;
  }

  return { data, layout };
}

function hasAnyMarkers(overlay: ReportHeatmapOverlay): boolean {
  return (
    overlay.ue.length > 0 ||
    overlay.ris.length > 0 ||
    overlay.existingBs.length > 0 ||
    overlay.suggestedBs.length > 0
  );
}

function pushMarkers(
  data: any[],
  points: ReportOverlayPoint[],
  style: {
    name: string;
    symbol: string;
    color: string;
    lineColor?: string;
    size: number;
    showText: boolean;
  },
): void {
  if (points.length === 0) return;
  data.push({
    type: 'scatter',
    mode: style.showText ? 'markers+text' : 'markers',
    name: style.name,
    x: points.map((p) => p.x),
    y: points.map((p) => p.y),
    text: points.map((p) => p.label),
    textposition: 'top center',
    textfont: { size: 10, color: '#111827' },
    marker: {
      symbol: style.symbol,
      size: style.size,
      color: style.color,
      line: { width: 1.2, color: style.lineColor ?? '#ffffff' },
    },
    hoverinfo: 'skip',
    cliponaxis: false,
  });
}

const OBSTACLE_FILL = 'rgba(75, 85, 99, 0.45)';
const OBSTACLE_LINE = { color: 'rgba(55, 65, 81, 0.85)', width: 1 };

function obstacleToShape(ob: ReportOverlayObstacle): any {
  if (ob.kind === 'circle') {
    return {
      type: 'circle',
      xref: 'x',
      yref: 'y',
      x0: ob.cx - ob.r,
      x1: ob.cx + ob.r,
      y0: ob.cy - ob.r,
      y1: ob.cy + ob.r,
      fillcolor: OBSTACLE_FILL,
      line: OBSTACLE_LINE,
      layer: 'above',
    };
  }

  const points: Array<[number, number]> =
    ob.kind === 'polygon' ? ob.points : rotatedRectCorners(ob.cx, ob.cy, ob.sx, ob.sy, ob.angleDeg);
  const path =
    points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(3)} ${y.toFixed(3)}`).join(' ') + ' Z';
  return {
    type: 'path',
    xref: 'x',
    yref: 'y',
    path,
    fillcolor: OBSTACLE_FILL,
    line: OBSTACLE_LINE,
    layer: 'above',
  };
}

/** Scene rotation.y is clockwise when viewed from above in field (x right, y up) coordinates. */
function rotatedRectCorners(
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  angleDeg: number,
): Array<[number, number]> {
  const a = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const hx = sx / 2;
  const hy = sy / 2;
  return [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ].map(([dx, dy]) => [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]);
}
