import type { HeatmapHoverExtent } from './gis-heatmap-presentation';

/** Ground-plane mesh UV (0–1) from world XZ — matches plotly_heatmap_plane UV layout. */
export function worldXZToHeatmapMeshUv(
  meta: HeatmapHoverExtent,
  worldX: number,
  worldZ: number,
): { u: number; v: number } | null {
  const extentX = meta.max.x - meta.min.x;
  const extentZ = meta.max.z - meta.min.z;
  if (!Number.isFinite(extentX) || !Number.isFinite(extentZ) || extentX <= 0 || extentZ <= 0) {
    return null;
  }
  const u = (worldX - meta.min.x) / extentX;
  const v = (worldZ - meta.min.z) / extentZ;
  if (!Number.isFinite(u) || !Number.isFinite(v) || u < 0 || u > 1 || v < 0 || v > 1) {
    return null;
  }
  return { u, v };
}

/**
 * Map baked-texture mesh UV → z[j][i] continuous indices (inverse of Plotly PNG + flipV chain).
 *
 *   meshV  --vScale/vOffset-->  texV (PNG sample coord)
 *     flipV=true  : texV = 1 - meshV
 *     flipV=false : texV = meshV
 *
 *   texV  --Plotly layout-->  matrix row j
 *     reverseY=true  : z[0] at PNG top    → j_norm = texV
 *     reverseY=false : z[0] at PNG bottom → j_norm = 1 - texV
 */
export function heatmapMeshUvToMatrixFrac(
  meshU: number,
  meshV: number,
  meta?: HeatmapHoverExtent | null,
): { colFrac: number; rowFrac: number } {
  const flipV = meta?.textureFlipV ?? false;
  const reverseY = meta?.plotlyReverseY ?? true;
  const texV = flipV ? 1 - meshV : meshV;
  const rowFrac = reverseY ? texV : 1 - texV;
  return { colFrac: meshU, rowFrac };
}

/** Sample the same z matrix sent to Plotly at mesh UV. Coverage uses discrete cells. */
export function sampleHeatmapValueAtUv(
  meta: HeatmapHoverExtent,
  zmat: (number | null)[][],
  meshU: number,
  meshV: number,
  method: 'bilinear' | 'nearest' = 'bilinear',
): { i: number; j: number; value: number; linearIndex: number } | null {
  const colCount = Math.max(1, zmat[0]?.length ?? meta.nx);
  const rowCount = Math.max(1, zmat.length || meta.nz);
  const colMax = colCount - 1;
  const rowMax = rowCount - 1;

  const { colFrac, rowFrac } = heatmapMeshUvToMatrixFrac(meshU, meshV, meta);
  const colCont = colFrac * colMax;
  const rowCont = rowFrac * rowMax;

  if (method === 'nearest') {
    // An unsmoothed Plotly cell spans 1/count of the texture, including the edge cells.
    const i = Math.max(0, Math.min(colMax, Math.floor(colFrac * colCount)));
    const j = Math.max(0, Math.min(rowMax, Math.floor(rowFrac * rowCount)));
    const v = zmat[j]?.[i];
    if (typeof v !== 'number' || Number.isNaN(v)) return null;
    return { i, j, value: v, linearIndex: j * colCount + i };
  }

  const rawI = Math.floor(colCont);
  const rawJ = Math.floor(rowCont);

  const readCell = (ii: number, jj: number): number | null => {
    const i = Math.max(0, Math.min(colMax, ii));
    const j = Math.max(0, Math.min(rowMax, jj));
    const v = zmat[j]?.[i];
    return typeof v === 'number' && !Number.isNaN(v) ? v : null;
  };

  const v00 = readCell(rawI, rawJ);
  if (v00 === null) return null;

  const fx = Math.max(0, Math.min(1, colCont - rawI));
  const fz = Math.max(0, Math.min(1, rowCont - rawJ));

  const v10 = readCell(rawI + 1, rawJ) ?? v00;
  const v01 = readCell(rawI, rawJ + 1) ?? v00;
  const v11 = readCell(rawI + 1, rawJ + 1) ?? v00;

  const value = (1 - fx) * (1 - fz) * v00 + fx * (1 - fz) * v10 + (1 - fx) * fz * v01 + fx * fz * v11;

  const i = Math.max(0, Math.min(colMax, rawI));
  const j = Math.max(0, Math.min(rowMax, rawJ));

  return {
    i,
    j,
    value,
    linearIndex: j * colCount + i,
  };
}

/** Sample heatmap matrix at world XZ (converts to mesh UV, then same path as baked PNG). */
export function sampleHeatmapValueAtWorld(
  meta: HeatmapHoverExtent,
  zmat: (number | null)[][],
  worldX: number,
  worldZ: number,
  method: 'bilinear' | 'nearest' = 'bilinear',
): { i: number; j: number; value: number; linearIndex: number } | null {
  const uv = worldXZToHeatmapMeshUv(meta, worldX, worldZ);
  if (!uv) return null;
  return sampleHeatmapValueAtUv(meta, zmat, uv.u, uv.v, method);
}
