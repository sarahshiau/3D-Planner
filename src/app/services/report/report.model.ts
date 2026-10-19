/**
 * Report document model: rendered page-by-page into an A4 PDF by ReportPdfService.
 */

import type { ResultProtocolKey } from 'src/app/utils/result-payload.util';

export type ReportCellTone = 'pass' | 'fail' | 'muted' | 'strong';

export type ReportCell = string | { text: string; tone?: ReportCellTone };

export interface ReportKeyValueRow {
  label: string;
  value: string;
}

export interface ReportKeyValueBlock {
  kind: 'keyValue';
  title?: string;
  headers?: [string, string];
  rows: ReportKeyValueRow[];
}

export interface ReportTableBlock {
  kind: 'table';
  title?: string;
  columns: string[];
  rows: ReportCell[][];
  /** Relative column widths (any unit; normalized to 100%). */
  columnWidths?: number[];
  /** Smaller font for wide tables. */
  compact?: boolean;
}

export interface ReportFigureItem {
  caption?: string;
  imageDataUrl: string;
  /** image height / width */
  aspect: number;
}

export interface ReportFigureBlock {
  kind: 'figure';
  item: ReportFigureItem;
  /** Fraction of the content width (0~1]. */
  widthRatio?: number;
}

export interface ReportFigureGridBlock {
  kind: 'figureGrid';
  title?: string;
  columns: 2 | 3;
  items: ReportFigureItem[];
}

export interface ReportCardGridBlock {
  kind: 'cardGrid';
  title?: string;
  cards: Array<{ title: string; items: ReportKeyValueRow[] }>;
}

export interface ReportNoteBlock {
  kind: 'note';
  text: string;
}

export type ReportBlock =
  | ReportKeyValueBlock
  | ReportTableBlock
  | ReportFigureBlock
  | ReportFigureGridBlock
  | ReportCardGridBlock
  | ReportNoteBlock;

export interface ReportSection {
  title: string;
  blocks: ReportBlock[];
  /** Start the section on a fresh page. */
  pageBreakBefore?: boolean;
}

export interface ReportChapter {
  title: string;
  sections: ReportSection[];
}

export interface ReportDocument {
  title: string;
  fileName: string;
  coverRows: ReportKeyValueRow[];
  chapters: ReportChapter[];
}

export type ReportProgressFn = (ratio: number, label: string) => void;

/* ================== Data snapshots gathered from the result UI ================== */

export interface ReportInfoCard {
  title: string;
  items: ReportKeyValueRow[];
}

export interface ReportPlotlyFigure {
  title: string;
  data: any[];
  layout: any;
}

export interface ReportPlanningResultCard {
  order: number;
  targetText: string;
  statusText: string;
  status: 'passed' | 'failed' | 'unknown';
  resultText: string;
}

export interface ReportPlanningResultGroup {
  title: string;
  cards: ReportPlanningResultCard[];
}

export interface ReportProtocolPanelData {
  protocol: ResultProtocolKey;
  planningResult: ReportPlanningResultGroup[] | null;
  fieldCards: ReportInfoCard[];
  bsCards: ReportInfoCard[];
  ueCards: ReportInfoCard[];
  hasUe: boolean;
  observeCards: ReportInfoCard[];
  hasObserveAreas: boolean;
  statsFigures: ReportPlotlyFigure[];
  existingBsCards: ReportInfoCard[];
  plannedBsCards: ReportInfoCard[];
  existingRisCards: ReportInfoCard[];
  plannedRisCards: ReportInfoCard[];
}

export interface ReportSettingData {
  summary: ReportKeyValueRow[];
  pathLossTitle: string;
  pathLossEntries: Array<{ protocolLabel: string; modelName: string; formulaText: string }>;
  bsApTitle: string;
  bsApItems: ReportKeyValueRow[];
}

export interface ReportRayAnalysisData {
  paths: Array<{ index: number; tx: string; rx: string; reflectionCount: number; delayText: string }>;
  cirOption: Record<string, unknown> | null;
  cfrOption: Record<string, unknown> | null;
}

export interface ReportPanelSnapshot {
  isSimulation: boolean;
  setting: ReportSettingData;
  protocols: ReportProtocolPanelData[];
  ray: ReportRayAnalysisData | null;
}

/* ================== Heatmap data gathered from EditScene ================== */

export type ReportEngine = 'pathLoss' | 'rayTracing';

export type ReportDistributionMode = 'sinr' | 'coverage' | 'rsrp' | 'ul_rate' | 'dl_rate';

export interface ReportHeatmapLayer {
  sliceHeight: number;
  /** Coverage threshold label when the coverage map is derived from a metric map. */
  variantLabel?: string;
  /** z[row = field Y][col = field X], origin at the field's bottom-left corner. */
  z: (number | null)[][];
  zmin: number;
  zmax: number;
  colorscale: any;
  smooth: boolean;
  colorbarTitle: string;
  /** Discrete legend (coverage by base station). */
  discreteTicks?: { values: number[]; labels: string[] };
  /** Coverage threshold used when the layer is derived from a metric map. */
  coverageThreshold?: string;
  /** 3D scene capture (map, buildings, devices, heatmap) with labels and legend. */
  sceneImageDataUrl?: string;
  /** sceneImage height / width */
  sceneImageAspect?: number;
}

export interface ReportHeatmapModeGroup {
  mode: ReportDistributionMode;
  label: string;
  layers: ReportHeatmapLayer[];
}

export type ReportOverlayObstacle =
  | { kind: 'rect'; cx: number; cy: number; sx: number; sy: number; angleDeg: number }
  | { kind: 'circle'; cx: number; cy: number; r: number }
  | { kind: 'polygon'; points: Array<[number, number]> };

export interface ReportOverlayPoint {
  x: number;
  y: number;
  /** Height above ground (m). */
  z?: number;
  label: string;
}

export interface ReportHeatmapOverlay {
  obstacles: ReportOverlayObstacle[];
  existingBs: ReportOverlayPoint[];
  suggestedBs: ReportOverlayPoint[];
  ris: ReportOverlayPoint[];
  ue: ReportOverlayPoint[];
  bsLabel: string;
}

export interface ReportHeatmapSet {
  protocol: ResultProtocolKey;
  engine: ReportEngine;
  fieldWidth: number;
  fieldHeight: number;
  overlay: ReportHeatmapOverlay;
  groups: ReportHeatmapModeGroup[];
}

export interface ReportFieldObjectsData {
  obstacleRows: ReportCell[][];
  ueRows: ReportCell[][];
}
