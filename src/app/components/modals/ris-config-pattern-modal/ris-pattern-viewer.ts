// ris-pattern-viewer.ts
// RIS 半邊場型：平面板子 + 從板面長出的 3D 輻射圖形

import {
  Engine,
  Scene,
  ArcRotateCamera,
  HemisphericLight,
  DirectionalLight,
  Vector3,
  MeshBuilder,
  Mesh,
  Color3,
  StandardMaterial,
  TransformNode,
} from '@babylonjs/core';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { scaleLinear } from 'd3-scale';
import { interpolateRdYlBu } from 'd3-scale-chromatic';
import type { RisRawDataApi, RisRadiationGrid, RisRadiationRawRow } from '../../../models/ris.model';

type GainFn = (elevationDeg: number, azimuthDeg: number) => number;

export class RisPatternViewer {
  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: ArcRotateCamera | null = null;
  private mesh: Mesh | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private sceneRoot: TransformNode | null = null;

  /** 場型從板面起算，0 = 貼在板子上 */
  private readonly rMin = 0;
  private readonly rMax = 2.4;

  init(canvas: HTMLCanvasElement): void {
    if (this.engine) {
      console.warn('[RisPatternViewer] already initialized');
      return;
    }

    this.canvas = canvas;
    this.engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true,
    });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color3(0.02, 0.02, 0.04).toColor4(1);

    this.camera = new ArcRotateCamera('camera', -Math.PI / 3, Math.PI / 2.6, 5.5, new Vector3(0, 0.6, 0), this.scene);
    this.camera.lowerRadiusLimit = 2.5;
    this.camera.upperRadiusLimit = 12;
    this.camera.attachControl(canvas, true);

    const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), this.scene);
    hemi.intensity = 0.55;
    const dir = new DirectionalLight('dir', new Vector3(-0.4, -1, -0.3), this.scene);
    dir.intensity = 0.35;

    this.engine.runRenderLoop(() => {
      if (this.scene) this.scene.render();
    });

    this.resize();
  }

  buildFromRawData(rawData: RisRawDataApi): 'grid' | 'cuts' | 'elements' {
    const grid = rawData.radiationGrid;
    if (grid) {
      const { azimuthDeg, elevationDeg, values } = grid;
      const ordered = (axis: number[], max: number) => Array.isArray(axis) && axis.length >= 2 &&
        axis.every((n, i) => Number.isFinite(n) && n >= 0 && n <= max && (!i || n > axis[i - 1]));
      if (!ordered(azimuthDeg, 360) || !ordered(elevationDeg, 90) ||
          !Array.isArray(values) || values.length !== elevationDeg.length ||
          values.length * azimuthDeg.length > 1000000 ||
          !values.every(row => Array.isArray(row) && row.length === azimuthDeg.length && row.every(Number.isFinite))) {
        throw new Error('Invalid RIS radiation grid');
      }
      // Keep the original samples and spacing, including non-separable lobes.
      const az = new Map(azimuthDeg.map((a, i) => [a, i]));
      const el = new Map(elevationDeg.map((a, i) => [a, i]));
      this.buildFromGainFn((e, a) => values[el.get(e)!][az.get(a)!], undefined,
        rawData.rowElement, rawData.columnElement, rawData.mainLobe, grid);
      return 'grid';
    }
    const radiation = rawData?.radiationRaw;
    if (Array.isArray(radiation) && radiation.length > 0) {
      this.buildFromRadiationRaw(radiation, rawData.rowElement, rawData.columnElement, rawData.mainLobe);
      return 'cuts';
    }
    this.buildFromPatternRaw(rawData);
    return 'elements';
  }

  buildFromRadiationRaw(
    radiationRaw: RisRadiationRawRow[],
    rowElement = 8,
    columnElement = 8,
    mainLobe?: { phi: number; theta: number; magnitude: number }
  ): void {
    const cuts = this.parseRadiationCuts(radiationRaw);
    const getGain: GainFn = (elevationDeg, azimuthDeg) =>
      this.combineCutGains(
        this.sampleAzimuthCut(cuts.azCuts, azimuthDeg),
        this.sampleElevationCut(cuts.elCuts, elevationDeg),
        cuts.azMax,
        cuts.elMax,
        cuts.peak
      );
    this.buildFromGainFn(getGain, undefined, rowElement, columnElement, mainLobe);
  }

  /**
   * 兩正交切面合成 3D gain（dB 域相加，同天線 MVP 模型）。
   */
  private combineCutGains(az: number, el: number, azMax: number, elMax: number, peak: number): number {
    const azNorm = Math.max(az, 1e-12) / Math.max(azMax, 1e-12);
    const elNorm = Math.max(el, 1e-12) / Math.max(elMax, 1e-12);
    const db = 20 * Math.log10(azNorm) + 20 * Math.log10(elNorm);
    return peak * Math.pow(10, db / 20);
  }

  /**
   * 從 RIS 板面（XZ 平面, y=0）向上長出半邊場型。
   * 垂直角 2~88°（避開 0° 奇點），水平角 0~359°。
   */
  buildFromGainFn(
    getGain: GainFn,
    stats?: { gMin: number; gMax: number },
    rowElement = 8,
    columnElement = 8,
    mainLobe?: { phi: number; theta: number; magnitude: number },
    grid?: RisRadiationGrid
  ): void {
    if (!this.scene) return;

    this.clearSceneMeshes();
    this.sceneRoot = new TransformNode('risSceneRoot', this.scene);

    const elevSteps = grid ? grid.elevationDeg.length - 1 : 60;
    const azSteps = grid ? grid.azimuthDeg.length - 1 : 120;
    const elevMin = 2;
    const elevMax = 88;

    let gMin = stats?.gMin ?? Infinity;
    let gMax = stats?.gMax ?? -Infinity;

    if (!stats) {
      for (let i = 0; i <= elevSteps; i++) {
        const el = grid?.elevationDeg[i] ?? elevMin + (i / elevSteps) * (elevMax - elevMin);
        for (let j = 0; j <= azSteps; j++) {
          const az = grid?.azimuthDeg[j] ?? (j / azSteps) * 359;
          const g = getGain(el, az);
          if (g < gMin) gMin = g;
          if (g > gMax) gMax = g;
        }
      }
    }

    const gRange = gMax - gMin;
    const paths: Vector3[][] = [];
    const gainGrid: number[][] = [];

    for (let i = 0; i <= elevSteps; i++) {
      const elevDeg = grid?.elevationDeg[i] ?? elevMin + (i / elevSteps) * (elevMax - elevMin);
      const rowPts: Vector3[] = [];
      const rowG: number[] = [];

      for (let j = 0; j <= azSteps; j++) {
        const azDeg = grid?.azimuthDeg[j] ?? (j / azSteps) * 359;
        const g = getGain(elevDeg, azDeg);
        const t = gRange > 0 ? (g - gMin) / gRange : 0;
        // sqrt 讓副瓣也有可見體積，避免只剩主瓣尖刺
        const r = this.rMax * Math.pow(Math.max(0, t), 0.55);

        rowPts.push(this.sphericalFromBoard(elevDeg, azDeg, r));
        rowG.push(g);
      }

      paths.push(rowPts);
      gainGrid.push(rowG);
    }

    let gainMin = Infinity;
    let gainMax = -Infinity;
    for (const row of gainGrid) {
      for (const g of row) {
        if (g < gainMin) gainMin = g;
        if (g > gainMax) gainMax = g;
      }
    }

    const gainRange = gainMax - gainMin;
    const edgeCase = Math.abs(gainRange) < 1e-9;
    const tScale = edgeCase ? null : scaleLinear().domain([gainMin, gainMax]).range([1, 0]).clamp(true);

    for (let i = 0; i < paths.length; i++) {
      paths[i].push(paths[i][0]);
      gainGrid[i].push(gainGrid[i][0]);
    }

    this.mesh = MeshBuilder.CreateRibbon(
      'risPatternRibbon',
      {
        pathArray: paths,
        closeArray: false,
        closePath: false,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      this.scene
    );
    this.mesh.parent = this.sceneRoot;

    this.applyVertexColors(this.mesh, gainGrid, edgeCase, tScale);
    this.createRisBoard(rowElement, columnElement, this.rMax);

    if (this.camera) {
      const target = mainLobe
        ? this.sphericalFromBoard(mainLobe.theta, mainLobe.phi, this.rMax * 0.45)
        : new Vector3(0, this.rMax * 0.35, 0);
      this.camera.setTarget(target);
      this.camera.radius = this.rMax * 2.2;
    }
  }

  /** 板面法向 +Y，elevation 從法向量到板面內 */
  private sphericalFromBoard(elevationDeg: number, azimuthDeg: number, radius: number): Vector3 {
    const el = (elevationDeg * Math.PI) / 180;
    const az = (azimuthDeg * Math.PI) / 180;
    const sinEl = Math.sin(el);
    return new Vector3(radius * sinEl * Math.cos(az), radius * Math.cos(el), radius * sinEl * Math.sin(az));
  }

  private createRisBoard(rowElement: number, columnElement: number, patternRadius: number): void {
    if (!this.scene || !this.sceneRoot) return;

    const rows = Math.max(4, Math.min(rowElement || 8, 20));
    const cols = Math.max(4, Math.min(columnElement || 8, 20));
    const boardSize = patternRadius * 1.35;
    const plateH = 0.06;

    const plate = MeshBuilder.CreateBox(
      'risPlate',
      { width: boardSize, height: plateH, depth: boardSize },
      this.scene
    );
    plate.position.y = -plateH / 2;
    plate.parent = this.sceneRoot;

    const plateMat = new StandardMaterial('risPlateMat', this.scene);
    plateMat.diffuseColor = new Color3(0.42, 0.26, 0.1);
    plateMat.specularColor = new Color3(0.15, 0.1, 0.05);
    plate.material = plateMat;

    const cellW = boardSize / cols;
    const cellD = boardSize / rows;
    const gap = Math.min(cellW, cellD) * 0.12;
    const elemW = cellW - gap;
    const elemD = cellD - gap;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = MeshBuilder.CreateBox(
          `risCell_${r}_${c}`,
          { width: elemW, height: 0.025, depth: elemD },
          this.scene
        );
        cell.parent = this.sceneRoot;

        const x = -boardSize / 2 + cellW * (c + 0.5);
        const z = -boardSize / 2 + cellD * (r + 0.5);
        cell.position.set(x, 0.012, z);

        const cellMat = new StandardMaterial(`risCellMat_${r}_${c}`, this.scene);
        cellMat.diffuseColor = new Color3(0.95, 0.82, 0.15);
        cellMat.emissiveColor = new Color3(0.12, 0.1, 0.02);
        cellMat.specularColor = new Color3(0.3, 0.25, 0.05);
        cell.material = cellMat;
      }
    }
  }

  private applyVertexColors(
    mesh: Mesh,
    gainGrid: number[][],
    edgeCase: boolean,
    tScale: ReturnType<typeof scaleLinear<number, number>> | null
  ): void {
    const gainFlat: number[] = [];
    for (const row of gainGrid) gainFlat.push(...row);

    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const vtx = (pos?.length ?? 0) / 3;
    const colors: number[] = new Array(vtx * 4);

    for (let k = 0; k < vtx; k++) {
      const g = gainFlat[k % gainFlat.length];
      const t = edgeCase ? 0.5 : tScale!(g);
      const css = interpolateRdYlBu(t);
      const [r, gc, b] = cssToRgb01(css);
      const base = k * 4;
      colors[base] = r;
      colors[base + 1] = gc;
      colors[base + 2] = b;
      colors[base + 3] = 1.0;
    }

    mesh.setVerticesData(VertexBuffer.ColorKind, colors, true);

    const mat = new StandardMaterial('risPatternMat', this.scene!);
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(1, 1, 1);
    mat.diffuseColor = new Color3(1, 1, 1);
    mat.specularColor = new Color3(0, 0, 0);
    mat.backFaceCulling = false;
    mesh.material = mat;
  }

  private clearSceneMeshes(): void {
    if (this.sceneRoot) {
      this.sceneRoot.dispose();
      this.sceneRoot = null;
    }
    this.mesh = null;
  }

  /** Fallback: patternRaw element matrix */
  private buildFromPatternRaw(rawData: RisRawDataApi): void {
    if (!this.scene) return;
    this.clearSceneMeshes();
    this.sceneRoot = new TransformNode('risSceneRoot', this.scene);

    let matrix = this.getMatrix(rawData);
    let rowCount = rawData.rowElement;
    let colCount = rawData.columnElement;

    const phiRange = rawData.meta?.phiIncDeg?.length === 2 ? rawData.meta.phiIncDeg : [0, 360];
    const thetaRange = rawData.meta?.thetaIncDeg?.length === 2 ? rawData.meta.thetaIncDeg : [0, 90];

    if (Math.abs(phiRange[1] - phiRange[0] - 360) < 1e-3) {
      matrix = matrix.map((row) => [...row, row[0]]);
      colCount += 1;
    }

    const minPad =
      matrix.flat().filter((v) => typeof v === 'number' && isFinite(v)).length > 0
        ? Math.min(...matrix.flat().filter((v) => typeof v === 'number' && isFinite(v)))
        : 0;

    matrix = matrix.map((row) => {
      const r = Array.isArray(row) ? row.slice(0, colCount) : [];
      while (r.length < colCount) r.push(minPad);
      return r;
    });

    const flat = matrix.flat().filter((v) => typeof v === 'number' && isFinite(v));
    let min = flat.length > 0 ? Math.min(...flat) : 0;
    let max = flat.length > 0 ? Math.max(...flat) : 1;
    if (!isFinite(min)) min = 0;
    if (!isFinite(max)) max = 1;
    if (max === min) max = min + 1;
    const scaleR = scaleLinear().domain([min, max]).range([this.rMin, this.rMax]);

    const paths: Vector3[][] = [];
    const gainGrid: number[][] = [];

    for (let i = 0; i < rowCount; i++) {
      const elevDeg =
        thetaRange[0] + (rowCount === 1 ? 0 : i / (rowCount - 1)) * (thetaRange[1] - thetaRange[0]);
      const rowPts: Vector3[] = [];
      const rowG: number[] = [];

      for (let j = 0; j < colCount; j++) {
        const azDeg =
          phiRange[0] + (colCount === 1 ? 0 : j / (colCount - 1)) * (phiRange[1] - phiRange[0]);
        const v0 = matrix[i]?.[j];
        const v = typeof v0 === 'number' && isFinite(v0) ? v0 : min;
        const r = scaleR(v);
        rowPts.push(this.sphericalFromBoard(elevDeg, azDeg, r));
        rowG.push(v);
      }
      paths.push(rowPts);
      gainGrid.push(rowG);
    }

    this.mesh = MeshBuilder.CreateRibbon(
      'risRibbon',
      { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE, closeArray: false, closePath: false },
      this.scene
    );
    this.mesh.parent = this.sceneRoot;

    const gainRange = max - min;
    const edgeCase = Math.abs(gainRange) < 1e-9;
    const tScale = edgeCase ? null : scaleLinear().domain([min, max]).range([1, 0]).clamp(true);
    this.applyVertexColors(this.mesh, gainGrid, edgeCase, tScale);
    this.createRisBoard(rawData.rowElement, rawData.columnElement, this.rMax);
  }

  private parseRadiationCuts(radiationRaw: RisRadiationRawRow[]): {
    azCuts: number[];
    elCuts: number[];
    azMax: number;
    elMax: number;
    peak: number;
  } {
    const azCuts = new Array<number>(360).fill(0);
    const elCuts = new Array<number>(181).fill(0);

    for (const row of radiationRaw) {
      if (!Array.isArray(row) || row.length < 3) continue;
      const angle = Math.round(Number(row[0]));
      const az = Math.max(0, Number(row[1]) || 0);
      const el = Math.max(0, Number(row[2]) || 0);

      if (angle >= 0 && angle < 360) azCuts[angle] = az;
      if (angle >= 0 && angle <= 180) elCuts[angle] = el;
    }

    const azMax = Math.max(...azCuts);
    const elMax = Math.max(...elCuts);
    const peak = Math.max(azMax, elMax, 1e-9);

    return { azCuts, elCuts, azMax, elMax, peak };
  }

  private sampleAzimuthCut(azCuts: number[], azimuthDeg: number): number {
    const az = ((azimuthDeg % 360) + 360) % 360;
    const i0 = Math.floor(az) % 360;
    const i1 = (i0 + 1) % 360;
    const t = az - Math.floor(az);
    return azCuts[i0] * (1 - t) + azCuts[i1] * t;
  }

  private sampleElevationCut(elCuts: number[], elevationDeg: number): number {
    const el = Math.max(0, Math.min(180, elevationDeg));
    const i0 = Math.floor(el);
    const i1 = Math.min(180, i0 + 1);
    const t = el - i0;
    return elCuts[i0] * (1 - t) + elCuts[i1] * t;
  }

  resize(): void {
    if (!this.engine || !this.canvas) return;
    const parent = this.canvas.parentElement;
    if (parent) {
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (w > 0 && h > 0) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
    }
    this.engine.resize();
  }

  dispose(): void {
    this.clearSceneMeshes();
    if (this.engine) {
      this.engine.dispose();
      this.engine = null;
    }
    this.scene = null;
    this.camera = null;
    this.canvas = null;
  }

  private getMatrix(rawData: RisRawDataApi): number[][] {
    const out: number[][] = [];
    for (let i = 0; i < rawData.rowElement; i++) {
      out.push(rawData.patternRaw[String(i)] || []);
    }
    return out;
  }
}

function cssToRgb01(css: string): [number, number, number] {
  if (css.startsWith('#')) {
    const bigint = parseInt(css.slice(1), 16);
    return [((bigint >> 16) & 255) / 255, ((bigint >> 8) & 255) / 255, (bigint & 255) / 255];
  }
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return [1, 1, 1];
  return [parseInt(m[1], 10) / 255, parseInt(m[2], 10) / 255, parseInt(m[3], 10) / 255];
}
