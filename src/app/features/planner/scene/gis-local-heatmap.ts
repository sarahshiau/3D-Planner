import { Ray, Vector3, type AbstractMesh, type Scene } from '@babylonjs/core';
import { DIST_MODE_META, type DistributionMode } from '../result/result-heatmap-data';
import type { HeatmapFrame } from './gis-heatmap-presentation';

export type LocalGisHeatmapResolution = 'preview' | 'standard' | 'detail';
const cellSizes: Record<LocalGisHeatmapResolution, number> = { preview: 10, standard: 5, detail: 3 };

type LocalGisHeatmapRequest = {
  floor: AbstractMesh;
  mode: DistributionMode;
  sliceY: number;
  resolution: LocalGisHeatmapResolution;
};

export function readLocalGisHeatmap({
  floor,
  mode,
  sliceY,
  resolution,
}: LocalGisHeatmapRequest): Omit<HeatmapFrame, 'imageBase64'> | null {
  const cellSize = cellSizes[resolution] ?? cellSizes.preview;
  const { min, max, nx, nz } = readGisHeatmapGrid(floor, cellSize);
  if (nx * nz > 200_000) {
    console.warn('[Heatmap][Res] grid too large, abort', { nx, nz, cellSize });
    return null;
  }
  if (mode === 'coverage') {
    console.warn('[Heatmap][Plotly] no coverage matrix from the backend');
    return null;
  }
  const scene = floor.getScene();
  const antennas: AbstractMesh[] = [];
  const blockers: AbstractMesh[] = [];
  for (const mesh of scene.meshes) {
    if (mesh.metadata?.type === 'antenna' && mesh.isEnabled()) antennas.push(mesh);
    if (
      mesh.metadata?.attenuationDB != null ||
      mesh.metadata?.type === 'building' ||
      mesh.metadata?.type === 'blocker' ||
      /building|osm|extrude/i.test(mesh.name)
    )
      blockers.push(mesh);
  }
  const antenna =
    antennas.find((mesh) => mesh.name === 'antenna_owner') ??
    antennas.find((mesh) => mesh.name.includes('__root__')) ??
    antennas[0];
  if (!antenna) {
    console.warn('[RSRP] abort: no antenna');
    return null;
  }
  const position = antenna.getAbsolutePosition();
  let strongest = { value: -Infinity, pos: Vector3.Zero() };
  const z = Array.from({ length: nz }, (_, j) =>
    Array.from({ length: nx }, (_, i) => {
      const point = gisHeatmapSamplePoint(min, i, j, cellSize, sliceY);
      const value =
        computeGisFreeSpaceRsrp(position, point) -
        computeAttenuationMultiRay(scene, position, point, blockers).att;
      if (value > strongest.value) strongest = { value, pos: point };
      return value;
    }),
  );
  const flags = globalThis as typeof globalThis & {
    __hmDbgPattern?: 'corners' | 'gradJ' | 'gradI' | 'singleHot';
  };
  const pattern = flags.__hmDbgPattern;
  const hoverZ = transformRsrpToModeZ(pattern ? debugPatternMatrix(nx, nz, pattern) : z, mode);
  const i = Math.max(0, Math.min(Math.floor((position.x - min.x) / cellSize), nx - 1));
  const j = Math.max(0, Math.min(Math.floor((position.z - min.z) / cellSize), nz - 1));
  return {
    hoverZ,
    strongest: strongest.pos,
    antennaCell: gisHeatmapSamplePoint(min, i, j, cellSize, sliceY),
    mode,
    cellSize,
    sliceY,
    unit: DIST_MODE_META[mode].unit,
    hoverMeta: {
      min: min.clone(),
      max: max.clone(),
      nx,
      nz,
      cellSize,
      cellSizeX: cellSize,
      cellSizeZ: cellSize,
      sliceY,
    },
  };
}

export function computeGisFreeSpaceRsrp(antennaPos: Vector3, samplePos: Vector3): number {
  const d = Vector3.Distance(antennaPos, samplePos);

  // Avoid log(0)
  if (d < 0.01) {
    return -70; // Near antenna
  }

  const txPower = 43; // dBm
  const freqMHz = 3500; // 3.5 GHz

  // FSPL: PL = 32.44 + 20*log10(d_km) + 20*log10(f_MHz)
  // Convert d (meters) to km: d_km = d / 1000
  const d_km = d / 1000;
  const fspl = 32.44 + 20 * Math.log10(d_km) + 20 * Math.log10(freqMHz);
  const rsrp = txPower - fspl;

  return rsrp;
}

function transformRsrpToModeZ(zRsrp: number[][], mode: DistributionMode): number[][] {
  // Safety: keep shape
  const nz = zRsrp.length;
  const nx = nz > 0 ? zRsrp[0].length : 0;
  if (nx <= 0 || nz <= 0) return zRsrp;

  // RSRP: do not alter at all (must stay truthful to your current solver)
  if (mode === 'rsrp') return zRsrp;

  // Deterministic hash-based pseudo random in [0, 1)
  const prand01 = (i: number, j: number, seed = 1337): number => {
    // A tiny integer hash → float
    let x = (i * 374761393 + j * 668265263 + seed * 1442695040888963407) | 0;
    x ^= x >>> 13;
    x = Math.imul(x, 1274126177);
    x ^= x >>> 16;
    // Convert to [0,1)
    return ((x >>> 0) % 1000000) / 1000000;
  };

  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

  // --- Demo mapping knobs (tune if you want more/less difference) ---
  // Base mapping: RSRP(-120..-60) -> p(0..1)
  // Using a fixed "truth" range keeps SINR/UL/DL stable across dynamic range changes.
  // (Dynamic range still affects Plotly zmin/zmax and colorbar; the underlying field stays consistent.)
  const RSRP_LO = -120;
  const RSRP_HI = -60;

  // SINR target range (demo)
  const SINR_LO = -10;
  const SINR_HI = 30;

  // Interference field strength (bigger => more distortion vs RSRP)
  const INTERF_DB = 18; // 12~22 is reasonable for demo

  // Local ripple strength (adds "texture" so contours don't look identical)
  const RIPPLE_DB = 6; // 3~8

  // Small deterministic noise (+/-) to break symmetry but not flicker
  const NOISE_DB = 1.2; // 0.5~2

  // UL/DL caps (demo)
  const UL_MAX = 200;
  const DL_MAX = 1000;

  // Build an "interference field" in [-1, 1] that depends on (i,j) only
  // This is what makes SINR not look like a simple rescale of RSRP.
  const interferenceField = (i: number, j: number): number => {
    // Normalize indices to roughly -1..1
    const u = (i / Math.max(1, nx - 1)) * 2 - 1;
    const v = (j / Math.max(1, nz - 1)) * 2 - 1;

    // Two large-scale waves + a diagonal gradient: looks like multi-source interference
    const w1 = Math.sin(u * 3.2 + v * 1.6);
    const w2 = Math.cos(u * 1.7 - v * 2.9);
    const grad = u * 0.6 + v * 0.4;

    // Combine then clamp to [-1,1]
    const mix = 0.55 * w1 + 0.35 * w2 + 0.25 * grad;
    return clamp(mix, -1, 1);
  };

  // Add small-scale ripples (also deterministic)
  const rippleField = (i: number, j: number): number => {
    const u = i / Math.max(1, nx - 1);
    const v = j / Math.max(1, nz - 1);
    const r = Math.sin(u * 18.0) * Math.cos(v * 14.0); // [-1,1]
    return r;
  };

  // deterministic noise in [-1,1]
  const noiseSigned = (i: number, j: number): number => prand01(i, j, 99173) * 2 - 1;

  // Prepare output
  const out: number[][] = new Array(nz);
  for (let j = 0; j < nz; j++) {
    const rowOut = new Array(nx);
    for (let i = 0; i < nx; i++) {
      const rsrp = zRsrp[j][i];

      // 1) Base normalized strength p in [0,1]
      const p = clamp((rsrp - RSRP_LO) / (RSRP_HI - RSRP_LO), 0, 1);

      // 2) Base SINR from p (monotonic)
      let sinrBase = lerp(SINR_LO, SINR_HI, p);

      // 3) Subtract interference (makes shape different from RSRP)
      const interf = interferenceField(i, j); // [-1,1]
      sinrBase -= interf * INTERF_DB;

      // 4) Add ripples + tiny noise
      const rip = rippleField(i, j); // [-1,1]
      const n = noiseSigned(i, j); // [-1,1]
      let sinr = sinrBase + rip * RIPPLE_DB + n * NOISE_DB;

      // Clamp SINR to demo bounds to avoid ridiculous spikes
      sinr = clamp(sinr, SINR_LO - 8, SINR_HI + 8);

      // Output per mode
      if (mode === 'sinr') {
        rowOut[i] = sinr;
        continue;
      }

      // UL/DL: non-linear mapping from SINR to Mbps (demo)
      // Use max(sinr,0) for throughput and log curve; add tiny deterministic wiggle.
      const sinrPos = Math.max(0, sinr);
      const spectral = Math.log2(1 + sinrPos); // grows slowly with SINR
      const wiggle = 1 + 0.04 * noiseSigned(i, j); // +/-4%

      if (mode === 'ul_rate') {
        // UL is smaller
        const ul = clamp(spectral * 55 * wiggle, 0, UL_MAX);
        rowOut[i] = ul;
        continue;
      }

      if (mode === 'dl_rate') {
        // DL is larger
        const dl = clamp(spectral * 260 * wiggle, 0, DL_MAX);
        rowOut[i] = dl;
        continue;
      }

      // coverage should not go through plotly flow, but keep safe fallback
      rowOut[i] = rsrp;
    }
    out[j] = rowOut;
  }

  return out;
}

function computeAttenuationMultiRay(
  scene: Scene,
  antennaPos: Vector3,
  samplePos: Vector3,
  blockers: AbstractMesh[],
): { att: number; hitCount: number; hitNames: string[] } {
  if (blockers.length === 0) {
    return { att: 0, hitCount: 0, hitNames: [] };
  }

  const rayHeights = [1.05, 5, 10];
  const hitBlockerSet = new Set<AbstractMesh>();

  for (const h of rayHeights) {
    const origin = antennaPos.clone();
    const target = samplePos.clone();
    origin.y = h;
    target.y = h;

    const dir = target.subtract(origin);
    const len = dir.length();
    if (len <= 0.001) continue;

    const ray = new Ray(origin, dir.normalize(), len);
    const hits = scene.multiPickWithRay(ray) ?? [];

    for (const hit of hits) {
      const picked = hit?.pickedMesh as AbstractMesh | null;
      if (!picked) continue;

      let cur: any = picked;
      while (cur) {
        if (blockers.includes(cur as AbstractMesh)) {
          hitBlockerSet.add(cur as AbstractMesh);
          break;
        }
        cur = cur.parent ?? null;
      }
    }
  }

  let totalAttenuation = 0;
  const hitArr = Array.from(hitBlockerSet);
  for (const mesh of hitArr) {
    const raw = (mesh as any)?.metadata?.attenuationDB ?? (mesh as any)?.metadata?.attenuation;
    const n = Number(raw);
    const att = Number.isFinite(n) && n > 0 ? n : 15;
    totalAttenuation += att;
  }

  const hitNames = hitArr.slice(0, 3).map((m) => m.name);
  return { att: totalAttenuation, hitCount: hitArr.length, hitNames };
}

export function readGisHeatmapGrid(
  floorMesh: AbstractMesh,
  cellSize: number,
): { min: Vector3; max: Vector3; width: number; depth: number; nx: number; nz: number } {
  const bb = floorMesh.getBoundingInfo().boundingBox;
  const min = bb.minimumWorld;
  const max = bb.maximumWorld;

  const width = max.x - min.x;
  const depth = max.z - min.z;

  const nx = Math.ceil(width / cellSize);
  const nz = Math.ceil(depth / cellSize);

  return { min, max, width, depth, nx, nz };
}

export function gisHeatmapSamplePoint(
  min: Vector3,
  i: number,
  j: number,
  cellSize: number,
  sliceHeight: number,
): Vector3 {
  return new Vector3(min.x + (i + 0.5) * cellSize, sliceHeight, min.z + (j + 0.5) * cellSize);
}

function debugPatternMatrix(
  nx: number,
  nz: number,
  mode: 'corners' | 'gradJ' | 'gradI' | 'singleHot',
): number[][] {
  const z: number[][] = Array.from({ length: nz }, () => Array.from({ length: nx }, () => 0));

  if (mode === 'corners') {
    z[0][0] = 100; // top-left
    z[0][nx - 1] = 200; // top-right
    z[nz - 1][0] = 300; // bottom-left
    z[nz - 1][nx - 1] = 400; // bottom-right
    return z;
  }

  if (mode === 'gradJ') {
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) z[j][i] = j;
    return z;
  }

  if (mode === 'singleHot') {
    const ci = Math.floor(nx / 2);
    const cj = Math.floor(nz / 2);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        z[j][i] = i === ci && j === cj ? 100 : 0;
      }
    }
    return z;
  }

  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) z[j][i] = i;
  return z;
}
