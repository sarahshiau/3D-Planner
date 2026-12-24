import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import {
  DIST_MODE_META,
  MAX_PLOTLY_HEATMAP_CELLS,
  type DistributionMode,
  type HeatmapFrameOptions,
  type ResultHeatmapData,
} from '../result/result-heatmap-data';
import type { HeatmapFrame } from './gis-heatmap-presentation';

type Matrix = (number | null)[][];
type Range = { zmin: number; zmax: number; colorscale?: unknown; zsmooth?: false };
export interface HeatmapRasterExtent {
  rawNx: number;
  rawNz: number;
  worldWidth: number;
  worldDepth: number;
}

export interface BackendHeatmapFrameRequest {
  result: unknown;
  mode: DistributionMode;
  selection: ResultHeatmapData;
  options: HeatmapFrameOptions;
  min: Vector3;
  max: Vector3;
  firstBaseStation?: { x: number; y: number };
  isCurrent(): boolean;
  onEmpty?(): void;
  draw(
    matrix: Matrix,
    nx: number,
    nz: number,
    range: Range,
    raster: HeatmapRasterExtent,
  ): Promise<boolean | undefined>;
  exportPng(): Promise<string | null>;
}

function cellSizeForAxis(
  axis: 'X' | 'Z',
  resolution: number,
  backendSize: number,
  count: number,
  worldSize: number,
): number {
  const backend = backendSize > 0 ? backendSize : count * resolution;
  const perCell = count > 0 ? backend / count : resolution;
  const cellSize = Math.abs(perCell - resolution) > 0.1 ? perCell : resolution;
  if (cellSize !== resolution) {
    console.warn(`[HEATMAP_WORLD_META] cellSize${axis} differs from resolution`, {
      resolution,
      cellSize,
      count,
      backend,
    });
  }
  if (Math.abs(worldSize - count * cellSize) > 1) {
    console.warn(`[HEATMAP_WORLD_META] Floor and backend extents differ on ${axis}`, {
      worldSize,
      count,
      cellSize,
    });
  }
  return cellSize;
}

function findStrongest(matrix: Matrix, baseCell: { row: number; col: number } | null) {
  let max = -Infinity;
  for (const row of matrix) {
    for (const value of row) {
      if (value !== null && Number.isFinite(value)) max = Math.max(max, value);
    }
  }
  let best: { row: number; col: number } | null = null;
  let nearest = Infinity;
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix[row].length; col++) {
      const value = matrix[row][col];
      if (value === null || !Number.isFinite(value) || Math.abs(value - max) > 1e-9) continue;
      const distance = baseCell ? (row - baseCell.row) ** 2 + (col - baseCell.col) ** 2 : 0;
      if (distance >= nearest) continue;
      best = { row, col };
      nearest = distance;
    }
  }
  return best;
}

export async function renderGisBackendHeatmapFrame(
  request: BackendHeatmapFrameRequest,
): Promise<HeatmapFrame | null> {
  const { result, mode, selection, options, min, max } = request;
  if (!request.isCurrent()) return null;
  const data = selection.selectFrameData(result, mode, options);
  if (!data) {
    if (request.isCurrent()) request.onEmpty?.();
    return null;
  }

  const { matrix, range, plot, coverageUsesBsId } = data;
  const { z, nx, nz, cellSize, sliceY, width, height } = matrix;
  const worldWidth = max.x - min.x;
  const worldDepth = max.z - min.z;
  const resolution = cellSize > 0 ? cellSize : 1;
  const cellSizeX = cellSizeForAxis('X', resolution, width, nx, worldWidth);
  const cellSizeZ = cellSizeForAxis('Z', resolution, height, nz, worldDepth);
  const { displayMatrix, displayNx, displayNz } = selection.downsampleHeatmapMatrixForDisplay(
    z,
    MAX_PLOTLY_HEATMAP_CELLS,
  );

  const plotlyReverseY = await request.draw(
    displayMatrix,
    displayNx,
    displayNz,
    { zmin: range.min, zmax: range.max, ...plot },
    {
      rawNx: nx,
      rawNz: nz,
      worldWidth,
      worldDepth,
    },
  );
  if (!request.isCurrent()) return null;
  const imageBase64 = await request.exportPng();
  if (!request.isCurrent() || !imageBase64) return null;

  let baseCell = null;
  if (request.firstBaseStation) {
    const { x, y } = request.firstBaseStation;
    const base = resolveBsWorldPosition(x, y, min, max);
    const col = Math.floor((base.worldX - min.x) / cellSizeX);
    const row = Math.floor((base.worldZ - min.z) / cellSizeZ);
    if (col >= 0 && col < nx && row >= 0 && row < nz) baseCell = { row, col };
  }
  const best = findStrongest(displayMatrix, baseCell);
  const strongest = best
    ? new Vector3(min.x + (best.col + 0.5) * cellSizeX, sliceY, min.z + (best.row + 0.5) * cellSizeZ)
    : undefined;
  return {
    imageBase64,
    hoverZ: displayMatrix,
    hoverMeta: {
      min,
      max,
      nx: displayNx,
      nz: displayNz,
      cellSize,
      cellSizeX,
      cellSizeZ,
      sliceY,
      plotlyReverseY,
    },
    unit: mode === 'coverage' ? '' : DIST_MODE_META[mode].unit,
    mode,
    cellSize,
    sliceY,
    strongest,
    coverageUsesBsId,
    coverageThreshold: mode === 'coverage' ? options.threshold : undefined,
    dynamicRange: mode === 'coverage' ? { min: 0, max: 1 } : range,
  };
}

export function resolveBsWorldPosition(
  rowX: number,
  rowY: number,
  floorMin: { x: number; z: number },
  floorMax: { x: number; z: number },
): { worldX: number; worldZ: number; detectedCoordSpace: 'world' | 'local' | 'unknown' } {
  const floorW = floorMax.x - floorMin.x;
  const floorD = floorMax.z - floorMin.z;
  const tol = 50; // metres — large enough for BS placed near edge, small enough to disambiguate

  const inWorldX = rowX >= floorMin.x - tol && rowX <= floorMax.x + tol;
  const inWorldZ = rowY >= floorMin.z - tol && rowY <= floorMax.z + tol;
  if (inWorldX && inWorldZ) {
    return { worldX: rowX, worldZ: rowY, detectedCoordSpace: 'world' };
  }

  const inLocalX = rowX >= -tol && rowX <= floorW + tol;
  const inLocalZ = rowY >= -tol && rowY <= floorD + tol;
  if (inLocalX && inLocalZ) {
    return { worldX: floorMin.x + rowX, worldZ: floorMin.z + rowY, detectedCoordSpace: 'local' };
  }

  console.warn('[BS_COORD_SOURCE][OUT_OF_RANGE]', {
    rowX,
    rowY,
    floorMin,
    floorMax,
    floorW: +floorW.toFixed(2),
    floorD: +floorD.toFixed(2),
    note: 'row.x/y fits neither world range nor local/math range',
  });
  return { worldX: rowX, worldZ: rowY, detectedCoordSpace: 'unknown' };
}
