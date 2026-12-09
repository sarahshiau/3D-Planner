import {
  Color3,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type Mesh,
  type Scene,
} from '@babylonjs/core';
import type { ExistingBsFieldRow } from '../../../models/field-domain.model';
import type { MapCoordinateService } from '../../../services/map-coordinate.service';
import type { CommittedMapMeta } from '../project/gis-project-task-snapshot';
import { resolveBsWorldPosition } from './gis-backend-heatmap-frame';
import type { HeatmapHoverExtent } from './gis-heatmap-presentation';
import { collectGisAntennaOwners } from './gis-scene-objects';
import {
  gisHeatmapSamplePoint,
  readGisHeatmapGrid,
  type LocalGisHeatmapResolution,
} from './gis-local-heatmap';

interface DiagnosticScene {
  scene: Scene | null;
  floor: AbstractMesh | null;
  mapBounds?: CommittedMapMeta['bbox'];
  baseStations: ExistingBsFieldRow[];
  cellSize: number;
  displaySlice: number;
  sliceHeight: number;
  hoverMeta: HeatmapHoverExtent | null;
  hoverZ: (number | null)[][] | null;
}

export class GisHeatmapDiagnostics {
  constructor(
    private readonly getCoordinates: () => MapCoordinateService,
    private readonly read: () => DiagnosticScene,
  ) {}

  private get scene() {
    return this.read().scene;
  }
  private get floorMesh() {
    return this.read().floor;
  }
  private get plotlyHeatmapCellSize() {
    return this.read().cellSize;
  }
  private get plotlyHeatmapSliceHeight() {
    return this.read().displaySlice;
  }
  private get heatmapSliceHeight() {
    return this.read().sliceHeight;
  }
  private get plotlyHoverMeta() {
    return this.read().hoverMeta;
  }
  private get plotlyHoverZ() {
    return this.read().hoverZ;
  }

  clearOverlays(): void {
    this.dbgDisposeRoot(this.dbgGeoCornerRoot);
    this.dbgDisposeRoot(this.dbgWorldAxisRoot);
    this.dbgDisposeRoot(this.dbgHeatmapAxisRoot);
    this.dbgDisposeRoot(this.dbgFloorMinAxisRoot);
    this.dbgDisposeRoot(this.dbgHeatmapPointRoot);
    this.dbgGeoCornerRoot = null;
    this.dbgWorldAxisRoot = null;
    this.dbgHeatmapAxisRoot = null;
    this.dbgFloorMinAxisRoot = null;
    this.dbgHeatmapPointRoot = null;
  }

  close(): void {
    if (this.devHeatmapKeydownHandler) {
      window.removeEventListener('keydown', this.devHeatmapKeydownHandler, true);
      this.devHeatmapKeydownHandler = null;
    }
    this.clearOverlays();
  }

  private readonly DEBUG_HEATMAP = false;

  private devHeatmapKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

  bindResolutionShortcuts(
    dev: boolean,
    isEditing: () => boolean,
    choose: (resolution: LocalGisHeatmapResolution) => void,
  ): void {
    if (!dev || this.devHeatmapKeydownHandler) return;

    this.devHeatmapKeydownHandler = (e: KeyboardEvent) => {
      if (!isEditing()) return;
      // Don't intercept if in input field
      const target = e.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.contentEditable === 'true'
      ) {
        return;
      }

      if (e.key === '1') {
        choose('preview');
        e.stopPropagation();
      } else if (e.key === '2') {
        choose('standard');
        e.stopPropagation();
      } else if (e.key === '3') {
        choose('detail');
        e.stopPropagation();
      }
    };

    window.addEventListener('keydown', this.devHeatmapKeydownHandler, { capture: true });
  }

  private dbgGeoCornerRoot: TransformNode | null = null;

  private dbgWorldAxisRoot: TransformNode | null = null;

  private dbgHeatmapAxisRoot: TransformNode | null = null;

  private dbgFloorMinAxisRoot: TransformNode | null = null;

  private dbgHeatmapPointRoot: TransformNode | null = null;

  private dbgDisposeRoot(root: TransformNode | null): void {
    try {
      root?.dispose(false, true);
    } catch {
      // ignore
    }
  }

  private dbgCreateMarkerSphere(
    root: TransformNode,
    name: string,
    pos: Vector3,
    color: Color3,
    diameter: number = 1.0,
  ): Mesh {
    const sphere = MeshBuilder.CreateSphere(name, { diameter }, this.scene!);
    sphere.position.copyFrom(pos);

    const mat = new StandardMaterial(`${name}_mat`, this.scene!);
    mat.disableLighting = true;
    mat.emissiveColor = color;
    mat.diffuseColor = color;

    sphere.material = mat;
    sphere.isPickable = false;
    sphere.setParent(root);

    return sphere;
  }

  checkMatrixMapping(): void {
    const enable = (window as any).__dbgCheckZMapping === true;
    if (!enable) return;

    if (!this.plotlyHoverZ || !this.plotlyHoverMeta || !this.scene) {
      console.warn('[DBG][Z_MAPPING] missing data');
    }
  }

  private dbgRefreshGeoCorners(): void {
    this.dbgDisposeRoot(this.dbgGeoCornerRoot);
    this.dbgGeoCornerRoot = null;

    const enable = (window as any).__dbgShowGeoCorners === true;
    if (!enable || !this.floorMesh || !this.scene) return;

    const bb = this.floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;

    const sw = new Vector3(min.x, min.y, min.z);
    const nw = new Vector3(min.x, max.y, max.z);
    const ne = new Vector3(max.x, max.y, max.z);
    const se = new Vector3(max.x, min.y, min.z);

    const root = new TransformNode('[DBG-GEO-CORNER-ROOT]', this.scene);
    this.dbgGeoCornerRoot = root;

    const mk = (pos: Vector3, name: string, color: Color3) => {
      const sphere = MeshBuilder.CreateSphere(name, { diameter: 0.8 }, this.scene!);
      sphere.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      sphere.material = mat;
      sphere.setParent(root);
    };

    mk(sw, '[DBG-GEO-CORNER] SW', new Color3(0, 1, 0)); // green
    mk(nw, '[DBG-GEO-CORNER] NW', new Color3(0, 0, 1)); // blue
    mk(ne, '[DBG-GEO-CORNER] NE', new Color3(1, 0, 0)); // red
    mk(se, '[DBG-GEO-CORNER] SE', new Color3(1, 1, 0)); // yellow
  }

  private dbgRefreshWorldAxes(): void {
    this.dbgDisposeRoot(this.dbgWorldAxisRoot);
    this.dbgWorldAxisRoot = null;

    const enable = (window as any).__dbgShowWorldAxes === true;
    if (!enable || !this.scene) return;

    const root = new TransformNode('[DBG-WORLD-AXIS-ROOT]', this.scene);
    this.dbgWorldAxisRoot = root;

    const origin = new Vector3(0, 0.1, 0);
    const len = 20;
    const plusX = new Vector3(len, 0.1, 0);
    const plusZ = new Vector3(0, 0.1, len);

    const mkSphere = (pos: Vector3, name: string, color: Color3) => {
      const s = MeshBuilder.CreateSphere(name, { diameter: 0.6 }, this.scene!);
      s.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      s.material = mat;
      s.setParent(root);
    };

    const mkAxis = (start: Vector3, end: Vector3, name: string, color: Color3) => {
      const line = MeshBuilder.CreateLines(name, { points: [start, end] }, this.scene!);
      (line.color as any) = color;
      line.setParent(root);
    };

    mkSphere(origin, '[DBG-WORLD-AXIS] O', new Color3(1, 1, 1)); // white
    mkSphere(plusX, '[DBG-WORLD-AXIS] +X', new Color3(1, 0, 0)); // red
    mkSphere(plusZ, '[DBG-WORLD-AXIS] +Z', new Color3(0, 0, 1)); // blue

    mkAxis(origin, plusX, '[DBG-WORLD-AXIS-LINE] +X', new Color3(1, 0, 0));
    mkAxis(origin, plusZ, '[DBG-WORLD-AXIS-LINE] +Z', new Color3(0, 0, 1));
  }

  private dbgRefreshHeatmapAxes(): void {
    this.dbgDisposeRoot(this.dbgHeatmapAxisRoot);
    this.dbgHeatmapAxisRoot = null;

    const enable = (window as any).__dbgShowHeatmapAxes === true;
    if (!enable || !this.scene || !this.floorMesh) return;

    const meta = readGisHeatmapGrid(this.floorMesh, this.plotlyHeatmapCellSize);
    const hm00 = gisHeatmapSamplePoint(
      meta.min,
      0,
      0,
      this.plotlyHeatmapCellSize,
      this.plotlyHeatmapSliceHeight,
    );
    const hm10 =
      meta.nx > 1
        ? gisHeatmapSamplePoint(meta.min, 1, 0, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight)
        : hm00;
    const hm01 =
      meta.nz > 1
        ? gisHeatmapSamplePoint(meta.min, 0, 1, this.plotlyHeatmapCellSize, this.plotlyHeatmapSliceHeight)
        : hm00;

    const root = new TransformNode('[DBG-HM-AXIS-ROOT]', this.scene);
    this.dbgHeatmapAxisRoot = root;

    const mkSphere = (pos: Vector3, name: string, color: Color3) => {
      const s = MeshBuilder.CreateSphere(name, { diameter: 0.5 }, this.scene!);
      s.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      s.material = mat;
      s.setParent(root);
    };

    const mkAxis = (start: Vector3, end: Vector3, name: string, color: Color3) => {
      const line = MeshBuilder.CreateLines(name, { points: [start, end] }, this.scene!);
      (line.color as any) = color;
      line.setParent(root);
    };

    mkSphere(hm00, '[DBG-HM-AXIS] HM(0,0)', new Color3(1, 1, 1)); // white
    mkSphere(hm10, '[DBG-HM-AXIS] HM(1,0)', new Color3(1, 0, 1)); // magenta
    mkSphere(hm01, '[DBG-HM-AXIS] HM(0,1)', new Color3(0, 1, 1)); // cyan

    mkAxis(hm00, hm10, '[DBG-HM-AXIS-LINE] I', new Color3(1, 0, 1));
    mkAxis(hm00, hm01, '[DBG-HM-AXIS-LINE] J', new Color3(0, 1, 1));
  }

  private dbgRefreshFloorMinAxes(): void {
    this.dbgDisposeRoot(this.dbgFloorMinAxisRoot);
    this.dbgFloorMinAxisRoot = null;

    const enable = (window as any).__dbgShowFloorMinAxes === true;
    if (!enable || !this.scene || !this.floorMesh) return;

    const bb = this.floorMesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const len = 12;

    const origin = new Vector3(min.x, 0.15, min.z);
    const plusX = new Vector3(min.x + len, 0.15, min.z);
    const plusZ = new Vector3(min.x, 0.15, min.z + len);

    const root = new TransformNode('[DBG-FLOOR-MIN-AXIS-ROOT]', this.scene);
    this.dbgFloorMinAxisRoot = root;

    const mkSphere = (pos: Vector3, name: string, color: Color3, diameter: number) => {
      const s = MeshBuilder.CreateSphere(name, { diameter }, this.scene!);
      s.position = pos;
      const mat = new StandardMaterial(name + '_mat', this.scene!);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      mat.disableLighting = true;
      s.material = mat;
      s.isPickable = false;
      s.setParent(root);
    };

    const mkAxis = (start: Vector3, end: Vector3, name: string, color: Color3) => {
      const line = MeshBuilder.CreateLines(name, { points: [start, end] }, this.scene!);
      (line.color as any) = color;
      line.isPickable = false;
      line.setParent(root);
    };

    mkSphere(origin, '[DBG-FLOOR-MIN-AXIS] O', new Color3(1, 1, 1), 1.2);
    mkSphere(plusX, '[DBG-FLOOR-MIN-AXIS] +X', new Color3(1, 0, 0), 0.6);
    mkSphere(plusZ, '[DBG-FLOOR-MIN-AXIS] +Z', new Color3(0, 0, 1), 0.6);
    mkAxis(origin, plusX, '[DBG-FLOOR-MIN-AXIS-LINE] +X', new Color3(1, 0, 0));
    mkAxis(origin, plusZ, '[DBG-FLOOR-MIN-AXIS-LINE] +Z', new Color3(0, 0, 1));
  }

  private dbgWarnIfMissingBBox(): void {
    try {
      const enable = (window as any).__dbgCompareSW === true;
      if (!enable) return;

      const mapCoordinateService = this.getCoordinates() as any;
      if (!this.scene || !this.floorMesh || !mapCoordinateService) return;

      const bbox =
        this.read().mapBounds ?? mapCoordinateService.committedBBox ?? mapCoordinateService.lastBBox;

      if (!bbox || bbox.south == null || bbox.west == null) {
        console.warn('[DBG][SW_COMPARE] bbox not available', bbox);
      }
    } catch (e) {
      console.error('[DBG][SW_COMPARE][ERROR]', e);
    }
  }

  private dbgRefreshHeatmapPointMarkers(): void {
    this.dbgDisposeRoot(this.dbgHeatmapPointRoot);
    this.dbgHeatmapPointRoot = null;

    const enable = (window as any).__dbgShowHeatmapPoints === true;
    if (!enable || !this.scene || !this.floorMesh) return;

    const antennas = collectGisAntennaOwners(this.scene);
    const bs = antennas?.[0] ?? null;

    if (!bs || !this.plotlyHoverMeta || !this.plotlyHoverZ) {
      console.warn('[DBG][HEATMAP_POINTS] missing required data', {
        hasBs: !!bs,
        hasMeta: !!this.plotlyHoverMeta,
        hasZ: !!this.plotlyHoverZ,
      });
      return;
    }

    const root = new TransformNode('[DBG-HEATMAP-POINT-ROOT]', this.scene);
    this.dbgHeatmapPointRoot = root;

    // Use resolveBsWorldPosition to avoid double-offset when row.x/y are already world coords
    const bsRows = this.read().baseStations;
    const bsRow0 = bsRows[0] ?? null;
    const floorBBForDbg = this.floorMesh.getBoundingInfo().boundingBox;
    const floorMinForDbg = floorBBForDbg.minimumWorld;
    const floorMaxForDbg = floorBBForDbg.maximumWorld;
    const bsResolvedDbg =
      bsRow0 != null
        ? resolveBsWorldPosition(
            bsRow0.x,
            bsRow0.y,
            { x: floorMinForDbg.x, z: floorMinForDbg.z },
            { x: floorMaxForDbg.x, z: floorMaxForDbg.z },
          )
        : null;
    const bsWorld =
      bsResolvedDbg != null
        ? new Vector3(bsResolvedDbg.worldX, this.heatmapSliceHeight, bsResolvedDbg.worldZ)
        : null;
    if (!bsWorld) return;

    const bsMarkerPos = new Vector3(bsWorld.x, this.heatmapSliceHeight + 0.6, bsWorld.z);
    this.dbgCreateMarkerSphere(root, '[DBG-HEATMAP-POINT] BS_WORLD', bsMarkerPos, new Color3(1, 0, 0), 1.2);

    const meta = this.plotlyHoverMeta;
    const cellSizeX = (meta as any).cellSizeX ?? meta.cellSize;
    const cellSizeZ = (meta as any).cellSizeZ ?? meta.cellSize;

    const rawFi = (bsWorld.x - meta.min.x) / cellSizeX - 0.5;
    const rawFj = (bsWorld.z - meta.min.z) / cellSizeZ - 0.5;

    const idx = {
      i: Math.max(0, Math.min(meta.nx - 1, Math.floor(rawFi))),
      j: Math.max(0, Math.min(meta.nz - 1, Math.floor(rawFj))),
    };

    const bsCellCenter = new Vector3(
      meta.min.x + (idx.i + 0.5) * cellSizeX,
      this.heatmapSliceHeight,
      meta.min.z + (idx.j + 0.5) * cellSizeZ,
    );
    this.dbgCreateMarkerSphere(
      root,
      '[DBG-HEATMAP-POINT] BS_CELL_CENTER',
      new Vector3(bsCellCenter.x, this.heatmapSliceHeight + 0.9, bsCellCenter.z),
      new Color3(1, 0.5, 0),
      1.0,
    );

    let bestValue = Number.NEGATIVE_INFINITY;
    let bestI = -1; // X-axis index
    let bestJ = -1; // Z-axis index
    // plotlyHoverZ layout: [j][i]  (outer=j/Z-axis, inner=i/X-axis)
    for (let j = 0; j < this.plotlyHoverZ.length; j++) {
      const row = this.plotlyHoverZ[j] ?? [];
      for (let i = 0; i < row.length; i++) {
        const v = row[i];
        if (v === null || !Number.isFinite(v)) continue;
        if (v > bestValue) {
          bestValue = v;
          bestI = i; // X-axis
          bestJ = j; // Z-axis
        }
      }
    }

    const strongestCenter = new Vector3(
      meta.min.x + (bestI + 0.5) * cellSizeX,
      this.heatmapSliceHeight,
      meta.min.z + (bestJ + 0.5) * cellSizeZ,
    );

    if (!strongestCenter) {
      if (this.DEBUG_HEATMAP) {
        console.warn('[DBG][HEATMAP_POINTS] strongest cell not found');
      }
      return;
    }

    this.dbgCreateMarkerSphere(
      root,
      '[DBG-HEATMAP-POINT] STRONGEST_CELL_FINAL',
      new Vector3(strongestCenter.x, this.heatmapSliceHeight + 1.2, strongestCenter.z),
      new Color3(0.6, 0, 1),
      1.0,
    );
  }

  refresh(): void {
    this.dbgRefreshGeoCorners();
    this.dbgRefreshWorldAxes();
    this.dbgRefreshHeatmapAxes();
    this.dbgRefreshFloorMinAxes();
    this.dbgWarnIfMissingBBox();
    this.dbgRefreshHeatmapPointMarkers();
  }
}
