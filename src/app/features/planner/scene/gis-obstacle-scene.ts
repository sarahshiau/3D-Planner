import {
  AbstractMesh,
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Vector3,
  type Scene,
  type TransformNode,
} from '@babylonjs/core';
import earcut from 'earcut';
import {
  isBasicObstacleShape,
  isLandscapeObstacleShape,
  isPolygonObstacleShape,
  type ObstacleFieldRow,
} from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';
import { normalizeBuildingObstacle } from '../../../utils/building-obstacle-normalize.helper';
import { obstacleSettingsPatch, type ObstacleSettingsChange } from '../field/obstacle-settings';
import { GIS_BUILDING_MATERIAL_ID } from '../project/gis-task-obstacle';
import { normalizeObstacleColorHex, resolveObstacleMaterialId } from '../../../utils/obstacle-material.util';
import { clipPolygonToAxisAlignedRect, polygonXZAreaAbs } from '../../../utils/polygon-clip.util';
import {
  applyBasicObstacleRow,
  isGisBasicObstacle,
  readBasicObstacleDimensions,
} from './gis-basic-obstacle-sync';
import {
  commitBuildingScenePose,
  projectPolygonBuilding,
  readPolygonBuildingPosition,
  readTrackedBuildingFootprint,
} from './gis-building-sync';
import { applyLandscapeObstacleRow, isGisLandscapeObstacle } from './obstacle-model-geometry';
import { applyObstacleColorToScene } from './gis-obstacle-appearance';
import type { GisTransformReason } from './gis-scene-field-transform';
import { getWorldBoundsInfo, readGisFloorBounds, refreshMeshWorldBounds } from './gis-scene-geometry';
import type { GisSceneObjects } from './gis-scene-objects';

export const GIS_BUILDING_MATERIAL_NAME = 'Reinforced concrete';
export const GIS_OSM_BUILDING_COLOR = '#bfc0c7';

interface ObstacleSceneContext {
  scene: Scene | null;
  floor: AbstractMesh | null;
  origin(): Pick<SceneCoord3D, 'x' | 'z'>;
  buildingsRoot?: TransformNode | null;
  attachedMesh?: AbstractMesh | null;
  reattachBuilding?(building: AbstractMesh): void;
}

export class GisObstacleScene {
  private readonly editedByScene = new WeakMap<Scene, Set<string>>();

  constructor(
    private readonly fieldDomainStore: FieldDomainStoreService,
    private readonly objects: GisSceneObjects,
    private readonly context: () => ObstacleSceneContext,
  ) {}

  applySettings(target: ObstacleFieldRow, change: ObstacleSettingsChange): ObstacleFieldRow {
    if (change.rowId !== target.id) return target;
    const patch = obstacleSettingsPatch(target, change);
    this.fieldDomainStore.updateObstacle(target.id, patch);
    const { scene } = this.context();
    const node = this.objects.findFieldTarget(scene, target) ?? this.objects.findByMetadata(scene, target.id);
    applyObstacleColorToScene(node, patch.color);
    return { ...target, ...patch };
  }

  markGeometryEdited(rowId: string): void {
    const { scene } = this.context();
    if (!scene) return;
    const edited = this.editedByScene.get(scene) ?? new Set<string>();
    edited.add(rowId);
    this.editedByScene.set(scene, edited);
  }

  editProperties(row: ObstacleFieldRow, patch: Partial<ObstacleFieldRow>): void {
    this.markGeometryEdited(row.id);
    this.updateFieldRow(row, patch);
  }

  updateFieldRow(row: ObstacleFieldRow, patch: Partial<ObstacleFieldRow>): void {
    if (
      isBasicObstacleShape(row.shape) ||
      isLandscapeObstacleShape(row.shape) ||
      isPolygonObstacleShape(row.shape)
    ) {
      this.fieldDomainStore.updateObstacleGeometry(row.id, patch);
    } else {
      this.fieldDomainStore.updateObstacle(row.id, patch);
    }
  }

  editPropertyMetric(
    row: ObstacleFieldRow,
    key: 'height' | 'length' | 'width' | 'angle',
    value: number,
  ): void {
    if (!Number.isFinite(value)) return;
    const next = key === 'angle' ? Math.round(value * 100) / 100 : value;
    const patch =
      row.shape === 'cylinder' && (key === 'length' || key === 'width')
        ? { length: next, width: next }
        : { [key]: next };
    this.editProperties(row, patch);
  }

  private isOsmBuildingFieldRow(
    row: ObstacleFieldRow | Record<string, any> | null | undefined,
    target?: AbstractMesh | TransformNode | null,
  ): boolean {
    if (!row && !target) return false;
    const rowMeta = (row as any)?.metadata ?? {};
    if (rowMeta.osmId != null || rowMeta.osm_id != null) return true;
    if (target) {
      const tm = (target as any).metadata ?? {};
      if (tm.osmId != null || tm.osm_id != null) return true;
    }
    return false;
  }

  private isExtrudedPolygonBuilding(
    row: ObstacleFieldRow | Record<string, any> | null | undefined,
    target?: AbstractMesh | TransformNode | null,
  ): boolean {
    if (this.isOsmBuildingFieldRow(row, target)) return true;
    const rowMeta = (row as any)?.metadata ?? {};
    const targetMeta = (target as any)?.metadata ?? {};
    const footprint =
      rowMeta.footprintVertices ??
      rowMeta.footprintPoints ??
      targetMeta.footprintVertices ??
      targetMeta.footprintPoints;
    const hasPolygonFootprint = Array.isArray(footprint) && footprint.length >= 3;
    const isBuilding =
      (row as any)?.isBuildingObstacle === true ||
      String((row as any)?.shape ?? '').toLowerCase() === 'building' ||
      targetMeta.isBuildingObstacle === true ||
      targetMeta.type === 'building' ||
      targetMeta.obstacleKind === 'building';
    return isBuilding && hasPolygonFootprint;
  }

  private applyOsmBuildingMaterial(mesh: Mesh): void {
    const mat = new StandardMaterial(`osm_building_mat_${mesh.uniqueId}`, mesh.getScene());
    mat.diffuseColor = new Color3(0.75, 0.75, 0.78);
    mat.emissiveColor = new Color3(0.12, 0.12, 0.12);
    mat.specularColor = Color3.Black();
    mat.specularPower = 16;
    mat.backFaceCulling = false;
    mesh.material = mat;
  }

  private removeDuplicateClosingFootprintPoint(
    points: Array<{ x: number; z: number }>,
  ): Array<{ x: number; z: number }> {
    if (points.length < 4) return points;
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.hypot(first.x - last.x, first.z - last.z) < 0.001) {
      return points.slice(0, -1);
    }
    return points;
  }

  private sanitizePolygonSceneVerts(verts: Array<{ x: number; z: number }>): Array<{ x: number; z: number }> {
    if (verts.length < 3) return verts;

    const bounds = readGisFloorBounds(this.context().floor);
    const maxEdge = bounds != null ? Math.hypot(bounds.floorW, bounds.floorD) * 1.25 : 2000;

    let cleaned = this.removeDuplicateClosingFootprintPoint(verts);
    if (cleaned.length < 3) return verts;

    for (let pass = 0; pass < 2; pass++) {
      const next: Array<{ x: number; z: number }> = [];
      let removed = false;
      for (let i = 0; i < cleaned.length; i++) {
        const prev = cleaned[(i - 1 + cleaned.length) % cleaned.length];
        const cur = cleaned[i];
        const nxt = cleaned[(i + 1) % cleaned.length];
        const edgeA = Math.hypot(cur.x - prev.x, cur.z - prev.z);
        const edgeB = Math.hypot(nxt.x - cur.x, nxt.z - cur.z);
        if (edgeA > maxEdge || edgeB > maxEdge) {
          removed = true;
          continue;
        }
        next.push(cur);
      }
      if (!removed || next.length < 3) break;
      cleaned = next;
    }

    return cleaned.length >= 3 ? cleaned : verts;
  }

  resolveFootprintSceneVertices(
    footprintPoints: Array<{ x?: number; z?: number }>,
  ): Array<{ x: number; z: number }> {
    const parsed = footprintPoints
      .map((fp) => ({ x: Number(fp?.x), z: Number(fp?.z) }))
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z));
    if (parsed.length < 3) return [];

    const bounds = readGisFloorBounds(this.context().floor);
    if (bounds) {
      const asField = parsed.map((p) => {
        const w = this.floorRowToSceneWorld(p.x, p.z, 0);
        return { x: w.x, z: w.z };
      });
      const fieldVerts = this.sanitizePolygonSceneVerts(asField);
      if (fieldVerts.length >= 3) {
        return fieldVerts;
      }
    }

    const asField = parsed.map((p) => {
      const w = this.floorRowToSceneWorld(p.x, p.z, 0);
      return { x: w.x, z: w.z };
    });
    const asScene = parsed;

    if (!bounds) {
      return this.sanitizePolygonSceneVerts(asField);
    }

    const scoreFootprint = (verts: Array<{ x: number; z: number }>): number => {
      const pad = Math.max(bounds.floorW, bounds.floorD) * 0.75;
      let inCount = 0;
      for (const v of verts) {
        if (
          v.x >= bounds.floorMin.x - pad &&
          v.x <= bounds.floorMax.x + pad &&
          v.z >= bounds.floorMin.z - pad &&
          v.z <= bounds.floorMax.z + pad
        ) {
          inCount++;
        }
      }
      return inCount;
    };

    const chosen = scoreFootprint(asField) >= scoreFootprint(asScene) ? asField : asScene;
    return this.sanitizePolygonSceneVerts(chosen);
  }

  private getFloorClipRectForBuildings(): {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
  } | null {
    const bounds = readGisFloorBounds(this.context().floor);
    if (!bounds) return null;
    return {
      minX: bounds.floorMin.x,
      minZ: bounds.floorMin.z,
      maxX: bounds.floorMax.x,
      maxZ: bounds.floorMax.z,
    };
  }

  createPolygonBuilding(
    name: string,
    sceneVerts: Array<{ x: number; z: number }>,
    height: number,
    startHeight = 0,
    applyMaterial = true,
  ): Mesh | null {
    const { scene, buildingsRoot } = this.context();
    if (!scene || sceneVerts.length < 3) return null;

    let cleaned = this.sanitizePolygonSceneVerts(sceneVerts);
    if (cleaned.length < 3) return null;

    const clipRect = this.getFloorClipRectForBuildings();
    if (clipRect) {
      const clipped = clipPolygonToAxisAlignedRect(cleaned, clipRect);
      if (clipped.length < 3 || polygonXZAreaAbs(clipped) < 0.5) {
        return null;
      }
      cleaned = clipped;
    }

    const shape = cleaned.map((v) => new Vector3(v.x, 0, v.z));
    let mesh: Mesh;
    try {
      mesh = MeshBuilder.ExtrudePolygon(name, { shape, depth: Math.max(0.1, height) }, scene, earcut);
    } catch (e) {
      console.warn('[Building][ExtrudePolygon] failed', {
        name,
        pointCount: shape.length,
        error: e,
      });
      return null;
    }
    mesh.refreshBoundingInfo(false, false);
    const localMinY = mesh.getBoundingInfo().boundingBox.minimum.y;
    mesh.setPivotPoint(new Vector3(0, localMinY, 0));
    mesh.position.y = startHeight - localMinY;
    mesh.isPickable = true;
    if (applyMaterial) this.applyOsmBuildingMaterial(mesh);

    if (buildingsRoot) {
      mesh.setParent(buildingsRoot);
    }

    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      footprintVertices: cleaned.map((v) => ({
        x: this.roundFootprintCoord(v.x),
        z: this.roundFootprintCoord(v.z),
      })),
    };
    this.assignBuildingSceneWorldFootprint(mesh);

    return mesh;
  }

  getObstacleGroundSurfaceY(): number {
    if (this.context().floor) {
      refreshMeshWorldBounds(this.context().floor);
    }
    return this.context().floor?.getBoundingInfo()?.boundingBox?.minimumWorld?.y ?? 0;
  }

  private resolveObstacleBottomSurfaceY(row: { startHeight?: number | null }): number {
    const raw = row?.startHeight;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw;
    }
    return this.getObstacleGroundSurfaceY();
  }

  alignObstacleMeshToRowBottom(
    target: TransformNode,
    row: { startHeight?: number | null } | null | undefined,
  ): void {
    const surfaceY = row ? this.resolveObstacleBottomSurfaceY(row) : this.getObstacleGroundSurfaceY();
    refreshMeshWorldBounds(target);
    const currentMinY = getWorldBoundsInfo(target).minY;
    if (Math.abs(currentMinY - surfaceY) < 1e-4) {
      return;
    }
    this.alignObstacleBottomToWorldY(target, surfaceY);
  }

  isCylinderObstacleOwner(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    if (!owner) return false;
    const meta = (owner as any).metadata ?? {};
    const kind = String(meta.obstacleKind ?? meta.shape ?? '').toLowerCase();
    if (kind === 'cylinder' || kind === '2') return true;
    const name = String((owner as any).name ?? '').toLowerCase();
    return name.includes('cylinder') || name.includes('圓柱');
  }

  enforceCylinderUniformDiameter(owner: TransformNode): void {
    if (!this.isCylinderObstacleOwner(owner)) return;
    owner.scaling.z = owner.scaling.x;
    refreshMeshWorldBounds(owner);
  }

  resolveBuildingObstacleMesh(target: AbstractMesh | TransformNode | null | undefined): AbstractMesh | null {
    if (!target) return null;
    const meta = (target as any).metadata ?? {};
    const { scene } = this.context();
    if (meta.isGizmoAnchor && meta.__buildingMeshUid != null && scene) {
      const building = scene.getMeshByUniqueId(meta.__buildingMeshUid) as AbstractMesh | null;
      if (building && !(building as any).isDisposed?.()) {
        return building;
      }
    }
    return target instanceof AbstractMesh && !target.isDisposed() ? target : null;
  }

  private alignObstacleBottomToWorldY(owner: TransformNode, bottomY: number): void {
    refreshMeshWorldBounds(owner);
    const bounds = getWorldBoundsInfo(owner);
    const deltaY = bottomY - bounds.minY;
    if (!Number.isFinite(deltaY) || Math.abs(deltaY) < 1e-6) return;

    const moveNode = this.resolveGizmoMoveNodeForOwner(owner);
    moveNode.position.y += deltaY;
    refreshMeshWorldBounds(owner);
  }

  private resolveGizmoMoveNodeForOwner(owner: TransformNode): TransformNode {
    const parent = owner.parent as any;
    if (parent?.metadata?.isGizmoAnchor) {
      return parent;
    }
    return owner;
  }

  private detachBuildingGizmoAnchor(building: AbstractMesh): void {
    const parent: any = building.parent;
    if (!parent?.metadata?.isGizmoAnchor) return;

    const nextParent = parent.parent ?? this.context().buildingsRoot ?? null;
    building.setParent(nextParent, true);
    try {
      parent.dispose();
    } catch {
      /* ignore */
    }
    if (building.metadata) {
      delete building.metadata.__gizmoAnchorUid;
    }
  }

  private resolveBuildingFootprintSceneVertices(
    row: ObstacleFieldRow,
    building: AbstractMesh,
  ): Array<{ x: number; z: number }> {
    const tracked = readTrackedBuildingFootprint(building);
    if (tracked) return tracked;

    const meta = { ...((building as any).metadata ?? {}) };
    const rowMeta = { ...((row as any).metadata ?? {}) };

    if (Array.isArray(meta.footprintVertices) && meta.footprintVertices.length >= 3) {
      if (meta.footprintSpace === 'scene-world') {
        const sceneVerts = meta.footprintVertices
          .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
          .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z));
        if (sceneVerts.length >= 3) {
          return this.sanitizePolygonSceneVerts(sceneVerts);
        }
      }

      const worldVerts = this.promoteBuildingFootprintToSceneWorld(building);
      if (worldVerts && worldVerts.length >= 3) {
        return this.sanitizePolygonSceneVerts(worldVerts);
      }
    }

    const raw =
      Array.isArray(rowMeta.footprintVertices) && rowMeta.footprintVertices.length >= 3
        ? rowMeta.footprintVertices
        : Array.isArray((row as any).footprintPoints) && (row as any).footprintPoints.length >= 3
          ? (row as any).footprintPoints
          : [];

    return raw.length >= 3 ? this.resolveFootprintSceneVertices(raw) : [];
  }

  footprintCentroidXZ(verts: Array<{ x: number; z: number }>): { x: number; z: number } {
    if (!verts.length) return { x: 0, z: 0 };
    let sumX = 0;
    let sumZ = 0;
    for (const v of verts) {
      sumX += v.x;
      sumZ += v.z;
    }
    return { x: sumX / verts.length, z: sumZ / verts.length };
  }

  rotateFootprintVertsXZ(
    verts: Array<{ x: number; z: number }>,
    angleDeg: number,
    center: { x: number; z: number } = { x: 0, z: 0 },
  ): Array<{ x: number; z: number }> {
    if (!Number.isFinite(angleDeg) || Math.abs(angleDeg) < 1e-6) {
      return verts.map((v) => ({ x: v.x, z: v.z }));
    }
    const rad = (angleDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return verts.map((v) => {
      const dx = v.x - center.x;
      const dz = v.z - center.z;
      return {
        x: center.x + dx * cos - dz * sin,
        z: center.z + dx * sin + dz * cos,
      };
    });
  }

  footprintAxisExtentsXZ(verts: Array<{ x: number; z: number }>): {
    sizeX: number;
    sizeZ: number;
  } {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minZ = Number.POSITIVE_INFINITY;
    let maxZ = Number.NEGATIVE_INFINITY;
    for (const v of verts) {
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minZ = Math.min(minZ, v.z);
      maxZ = Math.max(maxZ, v.z);
    }
    return {
      sizeX: Math.max(maxX - minX, 0.1),
      sizeZ: Math.max(maxZ - minZ, 0.1),
    };
  }

  private normalizeObstacleAngleDeg(angle: number): number {
    return ((angle % 180) + 180) % 180;
  }

  estimateFootprintAngleDegFromSceneVerts(sceneVerts: Array<{ x: number; z: number }>): number {
    if (sceneVerts.length < 2) return 0;

    let maxLen = 0;
    let bestAngle = 0;
    for (let i = 0; i < sceneVerts.length; i++) {
      const a = sceneVerts[i];
      const b = sceneVerts[(i + 1) % sceneVerts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len > maxLen) {
        maxLen = len;
        bestAngle = (Math.atan2(dz, dx) * 180) / Math.PI;
      }
    }
    return this.normalizeObstacleAngleDeg(bestAngle);
  }

  private readBuildingObstacleAngleDeg(building: AbstractMesh, row?: ObstacleFieldRow): number {
    const sceneVerts = this.resolveBuildingFootprintSceneVertices(row ?? ({} as ObstacleFieldRow), building);
    if (sceneVerts.length >= 3) {
      return this.roundFieldNum(this.estimateFootprintAngleDegFromSceneVerts(sceneVerts), 2);
    }
    return this.getObstacleAngleDeg(building);
  }

  readBuildingFootprintDimensions(
    building: AbstractMesh,
    angleDeg: number,
    bounds: { sizeX: number; sizeZ: number },
  ): { length: number; width: number } {
    const meta = (building as any).metadata ?? {};
    const rawVerts: Array<{ x?: unknown; z?: unknown } | null> = Array.isArray(meta.footprintVertices)
      ? meta.footprintVertices
      : [];
    if (rawVerts.length >= 3) {
      const sceneVerts = rawVerts
        .map((v) => ({ x: Number(v?.x), z: Number(v?.z) }))
        .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z));
      if (sceneVerts.length >= 3) {
        const center = this.footprintCentroidXZ(sceneVerts);
        let localVerts = sceneVerts.map((v) => ({
          x: v.x - center.x,
          z: v.z - center.z,
        }));
        if (Number.isFinite(angleDeg) && Math.abs(angleDeg) > 1e-6) {
          localVerts = this.rotateFootprintVertsXZ(localVerts, -angleDeg);
        }
        const extents = this.footprintAxisExtentsXZ(localVerts);
        return { length: extents.sizeX, width: extents.sizeZ };
      }
    }
    return { length: bounds.sizeX, width: bounds.sizeZ };
  }

  backfillObstacleDisplayedDimensions(row: ObstacleFieldRow, target: AbstractMesh): void {
    const lengthMissing = !(Number(row.length) > 0);
    const widthMissing = !(Number(row.width) > 0);
    if (!lengthMissing && !widthMissing) return;

    const bounds = getWorldBoundsInfo(target);
    const isExtruded = this.isExtrudedPolygonBuilding(row, target);
    const angleDeg = isExtruded
      ? this.readBuildingObstacleAngleDeg(target, row)
      : this.getObstacleAngleDeg(target);

    let nextLength = Number(row.length);
    let nextWidth = Number(row.width);
    if (isExtruded) {
      const dims = this.readBuildingFootprintDimensions(target, angleDeg, bounds);
      if (lengthMissing) nextLength = this.roundFieldNum(dims.length);
      if (widthMissing) nextWidth = this.roundFieldNum(dims.width);
    } else {
      const semantic = this.readObstacleSemanticDimensions(target);
      if (lengthMissing) nextLength = semantic.length;
      if (widthMissing) nextWidth = semantic.width;
    }

    if (this.isCylinderObstacleOwner(target)) {
      const diameter = Math.max(nextLength, nextWidth);
      nextLength = diameter;
      nextWidth = diameter;
    }

    const patch: Partial<ObstacleFieldRow> = {};
    if (lengthMissing && nextLength > 0) patch.length = nextLength;
    if (widthMissing && nextWidth > 0) patch.width = nextWidth;
    if (patch.length == null && patch.width == null) return;
    this.fieldDomainStore.updateObstacle(row.id, patch);
  }

  private applyExtrudedBuildingRowScaleFallback(
    row: ObstacleFieldRow,
    building: AbstractMesh,
    startHeight: number,
    targetHeight: number,
  ): void {
    if (!building.metadata) {
      building.metadata = {};
    }
    if (!building.metadata.fieldSyncBaseDepth) {
      refreshMeshWorldBounds(building);
      const bounds = getWorldBoundsInfo(building);
      const sy = Math.max(building.scaling?.y ?? 1, 0.0001);
      building.metadata.fieldSyncBaseDepth = Math.max(0.1, bounds.sizeY / sy);
    }

    const baseDepth = Number(building.metadata.fieldSyncBaseDepth) || 1;
    const nextScaleY = targetHeight / baseDepth;
    if (Number.isFinite(nextScaleY)) {
      building.scaling.y = Math.max(0.01, nextScaleY);
    }

    refreshMeshWorldBounds(building);
    const currentRotationY = building.rotation?.y ?? 0;
    if (building.rotation) {
      building.rotation.y = 0;
      building.computeWorldMatrix?.(true);
    }

    const bounds = getWorldBoundsInfo(building);
    if (!building.metadata.fieldSyncRefBounds) {
      building.metadata.fieldSyncRefBounds = {
        sizeX: bounds.sizeX || 1,
        sizeY: bounds.sizeY || 1,
        sizeZ: bounds.sizeZ || 1,
      };
      building.metadata.fieldSyncBaseScale = {
        x: building.scaling.x,
        y: building.scaling.y,
        z: building.scaling.z,
      };
    }

    const ref = building.metadata.fieldSyncRefBounds;
    const base = building.metadata.fieldSyncBaseScale ?? {
      x: building.scaling.x,
      y: building.scaling.y,
      z: building.scaling.z,
    };
    const rowLength = Math.max(Number(row.length ?? ref.sizeX), 0.1);
    const rowWidth = Math.max(Number(row.width ?? ref.sizeZ), 0.1);
    const nextScaleX = base.x * (rowLength / (ref.sizeX || 1));
    const nextScaleZ = base.z * (rowWidth / (ref.sizeZ || 1));

    building.scaling.x = Number.isFinite(nextScaleX) ? Math.max(0.01, nextScaleX) : building.scaling.x;
    building.scaling.z = Number.isFinite(nextScaleZ) ? Math.max(0.01, nextScaleZ) : building.scaling.z;

    const angleRadians =
      typeof row.angle === 'number' && Number.isFinite(row.angle)
        ? (row.angle * Math.PI) / 180
        : currentRotationY;
    if (building.rotation) {
      building.rotation.y = angleRadians;
    }

    this.alignObstacleBottomToWorldY(building, startHeight);

    const targetCenter = this.floorRowToSceneWorld(Number(row.x), Number(row.y), 0);
    refreshMeshWorldBounds(building);
    const afterBounds = getWorldBoundsInfo(building);
    const moveNode = this.resolveGizmoMoveNodeForOwner(building);
    moveNode.position.x += targetCenter.x - afterBounds.centerX;
    moveNode.position.z += targetCenter.z - afterBounds.centerZ;

    applyObstacleColorToScene(building, row.color);
  }

  project(row: ObstacleFieldRow, activeOwner: TransformNode | null): void {
    const { scene, attachedMesh, reattachBuilding } = this.context();
    if (!scene) return;
    const target = this.objects.findFieldTarget(scene, row) ?? this.resolveObstacleMeshFromRow(row);
    if (!target) return;
    if (activeOwner && (target === activeOwner || this.objects.resolveOwner(scene, target) === activeOwner))
      return;

    const isLandscape = this.isLandscapeFieldRowTarget(target);
    const isExtrudedBuilding = this.isExtrudedPolygonBuilding(row, target);

    // [Step2A][MaterialSync] Keep row.material identity attached on scene node metadata
    if (!target.metadata) {
      target.metadata = {};
    }
    target.metadata.material = row.material;
    target.metadata.materialId = resolveObstacleMaterialId(row, {
      fallbackId: GIS_BUILDING_MATERIAL_ID,
    });
    const obstacleChildMeshes = target.getChildMeshes ? target.getChildMeshes(false) : [];
    for (const child of obstacleChildMeshes) {
      child.metadata = {
        ...(child.metadata ?? {}),
        material: row.material,
      };
    }

    // OSM / ExtrudePolygon 建物：僅在使用者於面板修改幾何欄位時才重建/位移
    if (isExtrudedBuilding) {
      const buildingTarget =
        this.resolveBuildingObstacleMesh(target) ?? (target instanceof AbstractMesh ? target : null);
      if (buildingTarget) {
        const wasEdited = this.editedByScene.get(scene)?.delete(row.id);
        let reattachGizmo = false;
        const synced = projectPolygonBuilding(
          buildingTarget,
          row,
          this.context().origin(),
          () => this.resolveBuildingFootprintSceneVertices(row, buildingTarget),
          (vertices, height, bottom) => {
            const temporary = this.createPolygonBuilding(
              buildingTarget.name,
              vertices,
              height,
              bottom,
              false,
            );
            if (temporary) {
              reattachGizmo =
                attachedMesh === buildingTarget.parent &&
                buildingTarget.parent?.metadata?.isGizmoAnchor === true;
              this.detachBuildingGizmoAnchor(buildingTarget);
            }
            return temporary;
          },
        );
        if (!synced && wasEdited) {
          this.applyExtrudedBuildingRowScaleFallback(
            row,
            buildingTarget,
            row.startHeight,
            Math.max(0.1, row.height || 1),
          );
        }
        this.backfillObstacleDisplayedDimensions(row, buildingTarget);
        applyObstacleColorToScene(buildingTarget, row.color);
        if (reattachGizmo) reattachBuilding?.(buildingTarget);
      }
      return;
    }

    if (isGisBasicObstacle(target)) {
      applyBasicObstacleRow(target, row, this.context().origin(), this.resolveObstacleBottomSurfaceY(row));
      applyObstacleColorToScene(target, row.color);
      return;
    }

    if (isGisLandscapeObstacle(target)) {
      applyLandscapeObstacleRow(
        target,
        row,
        this.context().origin(),
        this.resolveObstacleBottomSurfaceY(row),
      );
      applyObstacleColorToScene(target, row.color);
      return;
    }

    this.applySimpleFieldPosition(target, row);

    const angleRadians =
      typeof row.angle === 'number' && Number.isFinite(row.angle) ? (row.angle * Math.PI) / 180 : null;

    // Landscape / GLB-like objects do not run primitive scale sync, so their angle can be applied immediately.
    if (isLandscape && angleRadians != null && target.rotation) {
      target.rotation.y = angleRadians;
    }

    if (!isLandscape) {
      refreshMeshWorldBounds(target);

      const currentRotationY = target.rotation?.y ?? 0;
      if (target.rotation && angleRadians != null) {
        target.rotation.y = 0;
        target.computeWorldMatrix?.(true);
      }

      const bounds = getWorldBoundsInfo(target);
      if (!target.metadata) {
        target.metadata = {};
      }
      if (!target.metadata.fieldSyncRefBounds) {
        target.metadata.fieldSyncRefBounds = {
          sizeX: bounds.sizeX || 1,
          sizeY: bounds.sizeY || 1,
          sizeZ: bounds.sizeZ || 1,
        };
        target.metadata.fieldSyncBaseScale = {
          x: target.scaling.x,
          y: target.scaling.y,
          z: target.scaling.z,
        };
      }

      const ref = target.metadata.fieldSyncRefBounds;
      const base = target.metadata.fieldSyncBaseScale ?? {
        x: target.scaling.x,
        y: target.scaling.y,
        z: target.scaling.z,
      };
      const refSizeX = ref.sizeX || 1;
      const refSizeY = ref.sizeY || 1;
      const refSizeZ = ref.sizeZ || 1;

      const isCylinder = this.isCylinderObstacleOwner(target);
      const rowLength = isCylinder ? Math.max(row.length, row.width) : row.length;
      const rowWidth = isCylinder ? Math.max(row.length, row.width) : row.width;

      const hasPlanSize = rowLength > 0 && rowWidth > 0;
      if (!hasPlanSize && target instanceof AbstractMesh) {
        this.backfillObstacleDisplayedDimensions(row, target);
      }

      const nextScaleX = hasPlanSize ? base.x * (rowLength / refSizeX) : target.scaling.x;
      const nextScaleY = base.y * (row.height / refSizeY);
      const nextScaleZ = hasPlanSize ? base.z * (rowWidth / refSizeZ) : target.scaling.z;

      target.scaling.x = Number.isFinite(nextScaleX) ? nextScaleX : target.scaling.x;
      target.scaling.y = Number.isFinite(nextScaleY) && row.height > 0 ? nextScaleY : target.scaling.y;
      target.scaling.z = Number.isFinite(nextScaleZ) ? nextScaleZ : target.scaling.z;

      if (isCylinder) {
        this.enforceCylinderUniformDiameter(target);
      }

      if (target.rotation) {
        target.rotation.y = angleRadians ?? currentRotationY;
      }

      refreshMeshWorldBounds(target);
    }

    this.alignObstacleMeshToRowBottom(target, row);

    applyObstacleColorToScene(target, row.color);
  }

  commit(target: AbstractMesh, row: ObstacleFieldRow, reason: GisTransformReason): void {
    const obstacleMesh = this.resolveBuildingObstacleMesh(target) ?? target;
    if (this.isExtrudedPolygonBuilding(row, obstacleMesh)) {
      const position = readPolygonBuildingPosition(obstacleMesh, this.context().origin());
      const angle = reason === 'position' ? row.angle : this.readBuildingObstacleAngleDeg(obstacleMesh, row);
      const patch: Partial<ObstacleFieldRow> = {
        x: position.x,
        y: position.y,
        startHeight: position.z,
        angle,
      };
      if (reason === 'scale' || reason === 'manual') {
        const bounds = getWorldBoundsInfo(obstacleMesh);
        const dimensions = this.readBuildingFootprintDimensions(obstacleMesh, angle, bounds);
        patch.height = this.roundFieldNum(bounds.sizeY);
        patch.length = this.roundFieldNum(dimensions.length);
        patch.width = this.roundFieldNum(dimensions.width);
      }
      this.fieldDomainStore.updateObstacleGeometry(row.id, patch);
      const updated = this.fieldDomainStore.snapshot.obstacles.find((obstacle) => obstacle.id === row.id);
      if (updated) commitBuildingScenePose(obstacleMesh, updated, reason !== 'position' && updated !== row);
      return;
    }

    const bounds = getWorldBoundsInfo(obstacleMesh);
    const scenePos = {
      x: bounds.centerX,
      y: bounds.minY,
      z: bounds.centerZ,
    };
    const mathPos = sceneToFieldPosition(scenePos, this.context().origin());

    const floorBBWrite = this.context().floor?.getBoundingInfo().boundingBox ?? null;
    const floorMinWrite = floorBBWrite?.minimumWorld ?? null;

    const fieldX = this.roundFieldNum(floorMinWrite ? scenePos.x - floorMinWrite.x : mathPos.x);
    const fieldY = this.roundFieldNum(floorMinWrite ? scenePos.z - floorMinWrite.z : mathPos.y);
    const fieldZ = this.roundFieldNum(scenePos.y);

    const patch: Record<string, any> = {
      x: fieldX,
      y: fieldY,
      startHeight: fieldZ,
      position: {
        x: fieldX,
        y: fieldY,
        z: fieldZ,
      },
      angle: this.roundFieldNum(this.getObstacleAngleDeg(obstacleMesh), 2),
    };

    // Only scale edits should rewrite dimensions. Use the same scaling model as
    // project (refBounds × scaling ratio), not world AABB extents —
    // AABB reads distort length/width under rotation or non-uniform gizmo scaling.
    if (reason === 'scale' || reason === 'manual') {
      const isCylinder = this.isCylinderObstacleOwner(obstacleMesh);
      if (isCylinder) this.enforceCylinderUniformDiameter(obstacleMesh);
      const dimensions = this.readObstacleSemanticDimensions(obstacleMesh);
      if (isCylinder) {
        const diameter = Math.max(dimensions.length, dimensions.width);
        dimensions.length = diameter;
        dimensions.width = diameter;
      }
      Object.assign(patch, dimensions);
    }

    this.fieldDomainStore.updateObstacle(row.id, patch);
  }

  private roundFootprintCoord(value: number): number {
    return Math.round(value * 10000) / 10000;
  }

  resolveObstacleMeshFromRow(row: any): AbstractMesh | null {
    const { scene } = this.context();
    if (!scene || !row) return null;
    const meshUid = Number(row.meshId ?? row.ownerMeshId ?? 0);
    if (!Number.isFinite(meshUid) || meshUid <= 0) return null;
    return scene.getMeshByUniqueId(meshUid) ?? scene.meshes.find((m) => m.uniqueId === meshUid) ?? null;
  }

  promoteBuildingFootprintToSceneWorld(mesh: AbstractMesh): Array<{ x: number; z: number }> | null {
    const meta = (mesh as any).metadata ?? {};
    const raw: Array<{ x?: unknown; z?: unknown } | null> = Array.isArray(meta.footprintVertices)
      ? meta.footprintVertices
      : [];
    if (raw.length < 3) return null;

    if (meta.footprintSpace === 'scene-world') {
      return raw
        .map((v) => ({ x: Number(v?.x), z: Number(v?.z) }))
        .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z));
    }

    mesh.computeWorldMatrix(true);
    const wm = mesh.getWorldMatrix();
    const worldVerts = raw
      .map((v) => {
        const lx = Number(v?.x);
        const lz = Number(v?.z);
        if (!Number.isFinite(lx) || !Number.isFinite(lz)) return null;
        const w = Vector3.TransformCoordinates(new Vector3(lx, 0, lz), wm);
        return {
          x: this.roundFootprintCoord(w.x),
          z: this.roundFootprintCoord(w.z),
        };
      })
      .filter((p): p is { x: number; z: number } => p != null);

    return worldVerts.length >= 3 ? worldVerts : null;
  }

  assignBuildingSceneWorldFootprint(mesh: AbstractMesh): void {
    const worldVerts = this.promoteBuildingFootprintToSceneWorld(mesh);
    if (!worldVerts || worldVerts.length < 3) return;
    if (!mesh.metadata) {
      mesh.metadata = {};
    }
    mesh.metadata.footprintVertices = worldVerts;
    mesh.metadata.footprintSpace = 'scene-world';
  }

  floorRowToSceneWorld(
    rowX: number,
    rowY: number,
    rowZ = 0,
  ): {
    x: number;
    y: number;
    z: number;
    path: 'floor-local' | 'legacy-mathToScene';
    inBounds: boolean;
  } {
    const bounds = readGisFloorBounds(this.context().floor);
    const tol = 50;

    if (bounds) {
      const { x, y, z } = fieldToScenePosition({ x: rowX, y: rowY, z: rowZ }, bounds.floorMin);

      return {
        x,
        y,
        z,
        path: 'floor-local',
        inBounds:
          x >= bounds.floorMin.x - tol &&
          x <= bounds.floorMax.x + tol &&
          z >= bounds.floorMin.z - tol &&
          z <= bounds.floorMax.z + tol,
      };
    }

    const legacy = fieldToScenePosition({ x: rowX, y: rowY, z: rowZ }, this.context().origin());

    return {
      x: legacy.x,
      y: legacy.y,
      z: legacy.z,
      path: 'legacy-mathToScene',
      inBounds: false,
    };
  }

  private readObstacleSemanticDimensions(target: AbstractMesh): {
    length: number;
    width: number;
    height: number;
  } {
    if (isGisBasicObstacle(target)) return readBasicObstacleDimensions(target);
    if (this.isLandscapeFieldRowTarget(target)) {
      const bounds = getWorldBoundsInfo(target);
      return {
        length: this.roundFieldNum(bounds.sizeX),
        width: this.roundFieldNum(bounds.sizeZ),
        height: this.roundFieldNum(bounds.sizeY),
      };
    }

    if (!target.metadata) {
      target.metadata = {};
    }

    const base = target.metadata.fieldSyncBaseScale ?? {
      x: target.scaling?.x ?? 1,
      y: target.scaling?.y ?? 1,
      z: target.scaling?.z ?? 1,
    };
    if (!target.metadata.fieldSyncBaseScale) {
      target.metadata.fieldSyncBaseScale = { ...base };
    }

    let ref = target.metadata.fieldSyncRefBounds as
      | { sizeX: number; sizeY: number; sizeZ: number }
      | undefined;
    if (!ref?.sizeX || !ref?.sizeY || !ref?.sizeZ) {
      const savedRotY = target.rotation?.y ?? 0;
      if (target.rotation) {
        target.rotation.y = 0;
        target.computeWorldMatrix?.(true);
      }
      const bounds = getWorldBoundsInfo(target);
      const sx = target.scaling?.x || 1;
      const sy = target.scaling?.y || 1;
      const sz = target.scaling?.z || 1;
      const bx = base.x || 1;
      const by = base.y || 1;
      const bz = base.z || 1;
      ref = {
        sizeX: (bounds.sizeX || 1) / (sx / bx),
        sizeY: (bounds.sizeY || 1) / (sy / by),
        sizeZ: (bounds.sizeZ || 1) / (sz / bz),
      };
      target.metadata.fieldSyncRefBounds = ref;
      if (target.rotation) {
        target.rotation.y = savedRotY;
        target.computeWorldMatrix?.(true);
      }
    }

    const bx = base.x || 1;
    const by = base.y || 1;
    const bz = base.z || 1;
    const sx = target.scaling?.x ?? 1;
    const sy = target.scaling?.y ?? 1;
    const sz = target.scaling?.z ?? 1;

    return {
      length: this.roundFieldNum(ref.sizeX * (sx / bx)),
      width: this.roundFieldNum(ref.sizeZ * (sz / bz)),
      height: this.roundFieldNum(ref.sizeY * (sy / by)),
    };
  }

  private roundFieldNum(value: number, digits = 4): number {
    return Number((value ?? 0).toFixed(digits));
  }

  private getObstacleAngleDeg(target: { rotation?: Vector3 | null } | null | undefined): number {
    return this.roundFieldNum(((target?.rotation?.y ?? 0) * 180) / Math.PI, 2);
  }

  private isLandscapeFieldRowTarget(target: any): boolean {
    const meta = target?.metadata || {};
    return meta?.type === 'landscape' || meta?.itemId === 'tree' || meta?.itemId?.includes?.('tree');
  }

  private applySimpleFieldPosition(target: any, row: { x?: number; y?: number; startHeight?: number }): void {
    if (!target?.position) return;

    if (typeof row.x === 'number' && typeof row.y === 'number') {
      const rowX = Number(row.x);
      const rowY = Number(row.y);
      const rowZ = typeof row.startHeight === 'number' ? row.startHeight : 0;

      const scenePos = this.floorRowToSceneWorld(rowX, rowY, rowZ);

      // 列上存的是包圍盒中心。原點不在中心時，若直接寫 position 會每次同步都再偏一段，物件就越拖越遠。
      if (
        typeof target.getAbsolutePosition === 'function' &&
        typeof target.setAbsolutePosition === 'function'
      ) {
        refreshMeshWorldBounds(target);
        const bounds = getWorldBoundsInfo(target);
        const dx = scenePos.x - bounds.centerX;
        const dz = scenePos.z - bounds.centerZ;
        if (Math.abs(dx) < 0.05 && Math.abs(dz) < 0.05) {
          return;
        }
        const abs = target.getAbsolutePosition();
        target.setAbsolutePosition(new Vector3(abs.x + dx, abs.y, abs.z + dz));
        return;
      }

      target.position.x = scenePos.x;
      target.position.z = scenePos.z;
    } else {
      if (typeof row.x === 'number') {
        target.position.x = row.x;
      }
      if (typeof row.y === 'number') {
        target.position.z = row.y;
      }
    }
  }

  sceneWorldToFloorLocalRow(
    worldX: number,
    worldZ: number,
  ): { x: number; y: number; path: 'floor-local' | 'legacy-fallback' } {
    const bounds = readGisFloorBounds(this.context().floor);

    if (bounds) {
      const { x, y } = sceneToFieldPosition({ x: worldX, y: 0, z: worldZ }, bounds.floorMin);
      return { x, y, path: 'floor-local' };
    }

    const fallback = sceneToFieldPosition({ x: worldX, y: 0, z: worldZ }, this.context().origin());
    return {
      x: fallback.x,
      y: fallback.y,
      path: 'legacy-fallback',
    };
  }

  sceneXZToFieldFootprintPoint(worldX: number, worldZ: number): { x: number; z: number } {
    const local = this.sceneWorldToFloorLocalRow(worldX, worldZ);
    return {
      x: this.roundFootprintCoord(local.x),
      z: this.roundFootprintCoord(local.y),
    };
  }

  footprintVerticesToFieldFootprintPoints(
    vertices: Array<{ x?: number; z?: number }>,
    mesh?: AbstractMesh | null,
  ): Array<{ x: number; z: number }> {
    if (!Array.isArray(vertices) || vertices.length < 3) return [];

    if (mesh) {
      const tracked = readTrackedBuildingFootprint(mesh);
      if (tracked) return tracked.map((point) => this.sceneXZToFieldFootprintPoint(point.x, point.z));
      const meta = (mesh as any).metadata ?? {};
      if (meta.footprintSpace === 'scene-world') {
        return vertices
          .map((v) => {
            const wx = Number(v?.x ?? NaN);
            const wz = Number(v?.z ?? NaN);
            if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
            return this.sceneXZToFieldFootprintPoint(wx, wz);
          })
          .filter((p): p is { x: number; z: number } => p != null);
      }

      const worldVerts = this.promoteBuildingFootprintToSceneWorld(mesh);
      if (worldVerts && worldVerts.length >= 3) {
        return worldVerts.map((p) => this.sceneXZToFieldFootprintPoint(p.x, p.z));
      }
    }

    if (mesh) {
      mesh.computeWorldMatrix(true);
      const wm = mesh.getWorldMatrix();
      return vertices
        .map((v) => {
          const lx = Number(v?.x ?? NaN);
          const lz = Number(v?.z ?? NaN);
          if (!Number.isFinite(lx) || !Number.isFinite(lz)) return null;
          const world = Vector3.TransformCoordinates(new Vector3(lx, 0, lz), wm);
          return this.sceneXZToFieldFootprintPoint(world.x, world.z);
        })
        .filter((p): p is { x: number; z: number } => p != null);
    }

    return vertices
      .map((v) => {
        const wx = Number(v?.x ?? NaN);
        const wz = Number(v?.z ?? NaN);
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
        return this.sceneXZToFieldFootprintPoint(wx, wz);
      })
      .filter((p): p is { x: number; z: number } => p != null);
  }

  readObstacleFieldPosition(row: ObstacleFieldRow, mesh: AbstractMesh | null): [number, number, number] {
    const startHeight = Number(row?.startHeight ?? row?.position?.z ?? 0);
    if (mesh) {
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);
      const cw = mesh.getBoundingInfo()?.boundingBox?.centerWorld;
      if (cw) {
        const local = this.sceneWorldToFloorLocalRow(cw.x, cw.z);
        return [this.roundFieldNum(local.x), this.roundFieldNum(local.y), this.roundFieldNum(startHeight)];
      }
    }

    const rawX = Number(row?.x ?? row?.position?.x ?? 0);
    const rawY = Number(row?.y ?? row?.position?.y ?? 0);
    const bounds = readGisFloorBounds(this.context().floor);
    if (bounds) {
      const inField = rawX >= -1 && rawY >= -1 && rawX <= bounds.floorW + 1 && rawY <= bounds.floorD + 1;
      if (!inField) {
        const local = this.sceneWorldToFloorLocalRow(rawX, rawY);
        return [this.roundFieldNum(local.x), this.roundFieldNum(local.y), this.roundFieldNum(startHeight)];
      }
    }

    return [this.roundFieldNum(rawX), this.roundFieldNum(rawY), this.roundFieldNum(startHeight)];
  }

  registerMapBuildings(): void {
    const { buildingsRoot, scene } = this.context();
    if (!buildingsRoot || !scene) {
      return;
    }

    const children = buildingsRoot.getChildMeshes(false);

    for (const mesh of children) {
      if (mesh.isDisposed?.()) {
        continue;
      }

      const existingMeta: Record<string, any> = { ...(mesh.metadata ?? {}) };
      if (existingMeta.fieldRowId) {
        continue;
      }

      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);

      const osmId = String(existingMeta.osmId ?? existingMeta.osm_id ?? mesh.name ?? mesh.uniqueId);
      const tuple = normalizeBuildingObstacle({
        source: 'mesh',
        key: osmId,
        mesh: mesh,
      });
      if (!tuple) {
        continue;
      }

      const [, , baseHeight, width, length, height, angle] = tuple;
      const bounds = getWorldBoundsInfo(mesh);
      const floorCenter = this.sceneWorldToFloorLocalRow(bounds.centerX, bounds.centerZ);

      this.assignBuildingSceneWorldFootprint(mesh);
      const promotedFootprint = Array.isArray(mesh.metadata?.footprintVertices)
        ? mesh.metadata.footprintVertices
        : existingMeta.footprintVertices;
      const sceneFootprint = Array.isArray(promotedFootprint)
        ? promotedFootprint
            .map((v: any) => ({ x: Number(v?.x), z: Number(v?.z) }))
            .filter((p: { x: number; z: number }) => Number.isFinite(p.x) && Number.isFinite(p.z))
        : [];

      const angleDeg =
        Number.isFinite(angle) && Math.abs(angle) > 1e-6
          ? this.roundFieldNum(angle)
          : sceneFootprint.length >= 3
            ? this.roundFieldNum(this.estimateFootprintAngleDegFromSceneVerts(sceneFootprint))
            : 0;

      let resolvedLength = this.roundFieldNum(length);
      let resolvedWidth = this.roundFieldNum(width);
      if (sceneFootprint.length >= 3) {
        const fpCenter = this.footprintCentroidXZ(sceneFootprint);
        let localVerts = sceneFootprint.map((v) => ({
          x: v.x - fpCenter.x,
          z: v.z - fpCenter.z,
        }));
        if (Math.abs(angleDeg) > 1e-6) {
          localVerts = this.rotateFootprintVertsXZ(localVerts, -angleDeg);
        }
        const fpExtents = this.footprintAxisExtentsXZ(localVerts);
        resolvedLength = this.roundFieldNum(fpExtents.sizeX);
        resolvedWidth = this.roundFieldNum(fpExtents.sizeZ);
      }
      if (!(resolvedLength > 0) || !(resolvedWidth > 0)) {
        const dims = this.readBuildingFootprintDimensions(mesh, angleDeg, bounds);
        if (!(resolvedLength > 0)) resolvedLength = this.roundFieldNum(dims.length);
        if (!(resolvedWidth > 0)) resolvedWidth = this.roundFieldNum(dims.width);
      }

      const footprintField = this.footprintVerticesToFieldFootprintPoints(
        sceneFootprint.length >= 3
          ? sceneFootprint
          : Array.isArray(existingMeta.footprintVertices)
            ? existingMeta.footprintVertices
            : [],
        mesh,
      );
      const obstacleRow = this.fieldDomainStore.addObstacle({
        x: this.roundFieldNum(floorCenter.x),
        y: this.roundFieldNum(floorCenter.y),
        startHeight: this.roundFieldNum(baseHeight),
        height: this.roundFieldNum(height),
        length: resolvedLength,
        width: resolvedWidth,
        angle: angleDeg,
        material: GIS_BUILDING_MATERIAL_NAME,
        materialId: GIS_BUILDING_MATERIAL_ID,
        materialName: GIS_BUILDING_MATERIAL_NAME,
        shape: 'building',
        color: GIS_OSM_BUILDING_COLOR,
        isBuildingObstacle: true,
        position: { x: floorCenter.x, y: floorCenter.y, z: baseHeight },
        meshId: mesh.uniqueId,
        ownerMeshId: mesh.uniqueId,
        metadata: {
          osmId,
          footprintVertices: footprintField.length >= 3 ? footprintField : existingMeta.footprintVertices,
          ...existingMeta,
        },
        objectName: 'building',
      });

      mesh.metadata = {
        ...existingMeta,
        isSceneObjectOwner: true,
        ownerMeshUniqueId: mesh.uniqueId,
        type: 'building',
        category: 'building',
        isBuildingObstacle: true,
        fieldRowId: obstacleRow.id,
        materialId: GIS_BUILDING_MATERIAL_ID,
        material: GIS_BUILDING_MATERIAL_NAME,
        stageBase: existingMeta.stageBase ?? 'committed',
        ...(sceneFootprint.length >= 3
          ? {
              footprintVertices: sceneFootprint.map((v) => ({
                x: this.roundFootprintCoord(v.x),
                z: this.roundFootprintCoord(v.z),
              })),
            }
          : {}),
      };
      this.objects.register(obstacleRow.id, 'obstacle', mesh, mesh, 'building', osmId);
    }
  }

  restorePolygonBuilding(
    fieldFootprint: { x: number; z: number }[],
    patch: Record<string, unknown>,
    apiName: string,
  ): void {
    if (fieldFootprint.length < 3) throw new Error('無法重建建物外框 ' + apiName);

    const startHeight = Number(patch['startHeight'] ?? 0);
    const height = Math.max(0.1, Number(patch['height'] ?? 1));
    const sceneVerts = this.resolveFootprintSceneVertices(fieldFootprint);

    if (sceneVerts.length < 3) throw new Error('無法重建建物外框 ' + apiName);

    const mesh = this.createPolygonBuilding(
      `building_history_${apiName || Date.now()}`,
      sceneVerts,
      height,
      startHeight,
    );
    if (!mesh) throw new Error('無法重建建物外框 ' + apiName);

    const sceneFootprint = (mesh.metadata?.footprintVertices ?? []).map((v: any) => ({
      x: this.roundFootprintCoord(Number(v?.x)),
      z: this.roundFootprintCoord(Number(v?.z)),
    }));

    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      type: 'building',
      obstacleKind: 'building',
      isBuildingObstacle: true,
      placedOn: 'ground',
      footprintVertices: sceneFootprint,
      footprintSpace: 'scene-world',
    };

    const fieldXs = fieldFootprint.map((p) => Number(p.x)).filter((n) => Number.isFinite(n));
    const fieldZs = fieldFootprint.map((p) => Number(p.z)).filter((n) => Number.isFinite(n));
    const rowX =
      fieldXs.length > 0
        ? this.roundFieldNum((Math.min(...fieldXs) + Math.max(...fieldXs)) / 2)
        : Number(patch['x'] ?? 0);
    const rowY =
      fieldZs.length > 0
        ? this.roundFieldNum((Math.min(...fieldZs) + Math.max(...fieldZs)) / 2)
        : Number(patch['y'] ?? 0);

    const obstacleRow = this.fieldDomainStore.addObstacle({
      x: rowX,
      y: rowY,
      startHeight,
      height,
      length: this.resolveHistoryBuildingPlanSize(mesh, patch, 'length'),
      width: this.resolveHistoryBuildingPlanSize(mesh, patch, 'width'),
      angle: Number(patch['angle'] ?? 0),
      material: String(patch['material'] ?? GIS_BUILDING_MATERIAL_NAME),
      materialId: Number(patch['materialId'] ?? GIS_BUILDING_MATERIAL_ID),
      materialName: String(patch['materialName'] ?? GIS_BUILDING_MATERIAL_NAME),
      shape: 'building',
      color: normalizeObstacleColorHex(patch['color'], GIS_OSM_BUILDING_COLOR),
      isBuildingObstacle: true,
      position: { x: rowX, y: rowY, z: startHeight },
      meshId: mesh.uniqueId,
      ownerMeshId: mesh.uniqueId,
      metadata: {
        footprintVertices: sceneFootprint.length >= 3 ? sceneFootprint : fieldFootprint,
        footprintSpace: 'scene-world',
      },
      objectName: 'building',
    });

    let finalRowId = obstacleRow.id;
    if (apiName && apiName !== obstacleRow.id) {
      finalRowId = this.fieldDomainStore.restoreObstacle({ ...obstacleRow, id: apiName }, obstacleRow.id).id;
    }

    this.objects.register(finalRowId, 'obstacle', mesh, mesh, 'building');
  }

  private resolveHistoryBuildingPlanSize(
    mesh: AbstractMesh,
    patch: Record<string, unknown>,
    key: 'length' | 'width',
  ): number {
    const stored = Number(patch[key] ?? 0);
    if (Number.isFinite(stored) && stored > 0) return this.roundFieldNum(stored);
    const bounds = getWorldBoundsInfo(mesh);
    const angleDeg = Number(patch['angle'] ?? 0);
    const dims = this.readBuildingFootprintDimensions(mesh, Number.isFinite(angleDeg) ? angleDeg : 0, bounds);
    return this.roundFieldNum(key === 'length' ? dims.length : dims.width);
  }

  getBuildingGizmoAnchorMesh(building: AbstractMesh): AbstractMesh {
    const scene = building.getScene();
    const parent = building.parent;
    if (parent instanceof Mesh && parent.metadata?.isGizmoAnchor) {
      return parent as Mesh;
    }

    const meta: Record<string, any> = { ...((building as any).metadata ?? {}) };
    const existingUid = meta.__gizmoAnchorUid;
    if (existingUid != null && scene) {
      const existing = scene.getMeshByUniqueId(existingUid) as Mesh | null;
      if (existing && !(existing as any).isDisposed?.()) {
        return existing;
      }
    }

    building.computeWorldMatrix(true);
    const centerWorld = building.getBoundingInfo().boundingBox.centerWorld.clone();
    const absPos = building.absolutePosition.clone();
    const absScale = building.absoluteScaling.clone();
    const localRot = building.rotation.clone();

    const anchor = MeshBuilder.CreateBox(`building_gizmo_anchor_${building.uniqueId}`, { size: 0.01 }, scene);
    anchor.isVisible = false;
    anchor.isPickable = false;
    anchor.position.copyFrom(centerWorld);

    building.setParent(anchor);
    building.setAbsolutePosition(absPos);
    building.rotation.copyFrom(localRot);
    building.scaling.copyFrom(absScale);

    meta.__gizmoAnchorUid = anchor.uniqueId;
    building.metadata = meta;
    anchor.metadata = {
      type: 'building',
      isGizmoAnchor: true,
      __buildingMeshUid: building.uniqueId,
      fieldRowId: meta.fieldRowId,
      osmId: meta.osmId ?? meta.osm_id,
      ownerMeshUniqueId: building.uniqueId,
      isSceneObjectOwner: true,
    };

    return anchor;
  }
}
