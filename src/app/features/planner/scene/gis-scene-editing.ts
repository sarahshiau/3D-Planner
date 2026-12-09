import { AbstractMesh, StandardMaterial, Vector3, type Scene, type TransformNode } from '@babylonjs/core';
import type {
  FieldRow,
  IntelligentPanelFieldRow,
  ObstacleFieldRow,
} from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import { GIS_BUILDING_MATERIAL_ID } from '../project/gis-task-obstacle';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';
import type { RelativeMeters } from '../../../utils/gps-coordinate.util';
import { fieldRowForSceneNode, findFieldRow } from '../../../utils/field-scene-identity.util';
import {
  OBSTACLE_MATERIAL_DEFAULT_ID_LANDSCAPE,
  resolveObstacleMaterialFields,
} from '../../../utils/obstacle-material.util';
import {
  isGisBasicObstacle,
  readBasicObstacleDimensions,
  readBasicObstaclePosition,
} from './gis-basic-obstacle-sync';
import { readTrackedBuildingFootprint } from './gis-building-sync';
import {
  isGisLandscapeObstacle,
  measureObstacleModel,
  moveObstacleModelAnchor,
  readObstacleModelGeometry,
} from './obstacle-model-geometry';
import { moveOwnerOriginToModelBottom, readFieldScenePose } from './field-scene-pose';
import { readGisObservationPosition } from './gis-observation-sync';
import { commitGisSceneFieldTransform, type GisTransformReason } from './gis-scene-field-transform';
import { applyObstacleColorToScene } from './gis-obstacle-appearance';
import type { GisObstacleScene } from './gis-obstacle-scene';
import { PLACEABLE_MARKER_VISUAL_SCALE } from './gis-radio-scene-placement';
import type { GisPlacementSurface } from './gis-placement';
import {
  createGisObjectOwner,
  createGisPrimitive,
  createGisRegionBox,
  type GisSceneObjects,
  type SceneObjectRegistryEntry,
} from './gis-scene-objects';
import {
  attachMeshesToOwner,
  clampOwnerPositionToFloorBounds,
  GIS_MODEL_VISIBLE_CATEGORIES,
  getWorldBoundsInfo,
  readGisFloorBounds,
  refreshMeshWorldBounds,
  reparentLooseChildrenToOwner,
} from './gis-scene-geometry';
import { readGisRegionRectangle, readGisZoneGeometry, readGisZonePosition } from './gis-zone-sync';

interface CopyLocation {
  scene: Scene;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
  sceneScale: number;
  cameraYaw: number;
}

interface ObjectPlacement {
  scene: Scene;
  origin: CopyLocation['origin'];
  point: Vector3;
  surface: GisPlacementSurface;
}

interface ModelPlacement extends ObjectPlacement {
  floor: AbstractMesh | null;
}

interface SceneCopy {
  row: FieldRow;
  root: AbstractMesh | null;
  type: string;
  registryType: string;
  itemId?: string | number | null;
  antennaLabel?: string;
}

export function existingBsObjectName(itemId: unknown, row?: { protocol?: string } | null): string {
  return String(itemId ?? '') === 'das_antenna' ||
    String(row?.protocol ?? '')
      .toLowerCase()
      .includes('wifi')
    ? 'das_antenna'
    : 'antenna';
}

function translateFootprint(points: readonly unknown[], dx: number, dz: number) {
  return points.flatMap((value) => {
    if (typeof value !== 'object' || !value) return [];
    const point = value as { x?: unknown; z?: unknown };
    const x = Number(point.x);
    const z = Number(point.z);
    return Number.isFinite(x) && Number.isFinite(z) ? [{ x: x + dx, z: z + dz }] : [];
  });
}

function copyObstacleFootprint(clone: TransformNode, source: ObstacleFieldRow, dx: number, dz: number) {
  const tracked = clone instanceof AbstractMesh ? readTrackedBuildingFootprint(clone) : undefined;
  if (tracked) {
    clone.metadata = { ...clone.metadata, footprintVertices: tracked, footprintSpace: 'scene-world' };
    return { ...source.metadata, footprintVertices: tracked, footprintSpace: 'scene-world' };
  }
  if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return source.metadata;
  const vertices = clone.metadata?.footprintVertices;
  if (Array.isArray(vertices)) {
    clone.metadata.footprintVertices = translateFootprint(vertices, dx, dz);
    clone.metadata.footprintSpace ??= 'scene-world';
  }
  const rowVertices = source.metadata?.['footprintVertices'];
  return Array.isArray(rowVertices) && rowVertices.length >= 3
    ? { ...source.metadata, footprintVertices: translateFootprint(rowVertices, dx, dz) }
    : source.metadata;
}

export type ManualGisTransform =
  | 'scale'
  | 'scaleX'
  | 'scaleY'
  | 'scaleZ'
  | 'height'
  | 'rotationX'
  | 'rotationY'
  | 'rotationZ';

type GisRadioRow = Exclude<FieldRow, { category: 'obstacle' | 'zone' | 'observe' }>;

interface PropertiesTransformSnapshot {
  target: AbstractMesh;
  position: Vector3;
  rotation: Vector3;
  scaling: Vector3;
  ris?: Pick<IntelligentPanelFieldRow, 'id' | 'x' | 'y' | 'z' | 'angle' | 'position'>;
}

interface PropertiesTarget {
  mesh: AbstractMesh | null;
  rowId: string | null;
  kind: string | null;
  displayId: string;
}

function isBuilding(mesh: AbstractMesh): boolean {
  const meta = mesh.metadata;
  return meta?.type === 'building' || meta?.isBuildingObstacle === true || meta?.osmId != null;
}

export class GisSceneEditing {
  private initialTransform: PropertiesTransformSnapshot | null = null;
  private lockedProperties: PropertiesTarget | null = null;

  constructor(
    private readonly field: FieldDomainStoreService,
    private readonly objects: GisSceneObjects,
    private readonly obstacles: GisObstacleScene,
  ) {}

  placePrimitive(
    kind: string,
    { scene, origin, point, surface }: ObjectPlacement,
    fallbackMaterialId = GIS_BUILDING_MATERIAL_ID,
  ) {
    const shape = (kind || 'box').toLowerCase();
    const owner = createGisPrimitive(scene, shape, point, surface);
    owner.computeWorldMatrix(true);
    const { sizeX, sizeY, sizeZ } = getWorldBoundsInfo(owner);
    owner.metadata.fieldSyncRefBounds = { sizeX: sizeX || 1, sizeY: sizeY || 1, sizeZ: sizeZ || 1 };
    owner.metadata.fieldSyncBaseScale = { x: owner.scaling.x, y: owner.scaling.y, z: owner.scaling.z };
    const position = readBasicObstaclePosition(owner, origin);
    const materialName = '304牆壁_殼';
    const material = resolveObstacleMaterialFields(
      { material: materialName, materialName },
      { fallbackId: fallbackMaterialId },
    );
    const color = '#73805c';
    const row = this.field.addObstacle({
      x: position.x,
      y: position.y,
      startHeight: position.z,
      ...readBasicObstacleDimensions(owner),
      angle: Number(((owner.rotation.y * 180) / Math.PI).toFixed(2)),
      material: material.material,
      materialId: material.materialId,
      materialName: material.materialName,
      shape,
      color,
      position,
      meshId: owner.uniqueId,
      ownerMeshId: owner.uniqueId,
      objectName: shape,
    });
    this.objects.register(row.id, row.category, owner, owner, shape);
    applyObstacleColorToScene(owner, color);
    return { row, owner };
  }

  placeRegion(type: 'observeZone' | 'customZone', { scene, origin, point, surface }: ObjectPlacement) {
    const center = new Vector3(point.x, point.y + 7.5, point.z);
    const owner = createGisRegionBox(scene, `${type}_${Date.now()}`, type, center, { placedOn: surface });
    const row =
      type === 'customZone'
        ? this.field.addGisZone({ ...readGisZoneGeometry(owner, origin), meshId: owner.uniqueId })
        : this.field.addGisObservationArea(
            { ...readGisObservationPosition(owner, origin), meshId: owner.uniqueId },
            readGisRegionRectangle(owner),
          );
    this.objects.register(row.id, row.category, owner, owner, type);
    this.objects.bindIdentity(owner, row.id, row.category, type);
    return { row, owner };
  }

  placeTerminal(template: TransformNode, { scene, floor, origin, point, surface }: ModelPlacement) {
    if (template.getScene() !== scene || template.isDisposed()) return null;
    const model = template.clone('terminal_instance_root', null);
    if (!model) return null;
    model.setEnabled(true);
    const owner = createGisObjectOwner(scene, 'terminal_owner', 0.01, point, false);
    owner.rotation.set(-Math.PI / 2, 0, 0);
    owner.metadata = { ...owner.metadata, type: 'terminal', placedOn: surface };
    model.parent = owner;
    model.position = Vector3.Zero();
    const meshes = model.getChildMeshes(false);
    for (const mesh of meshes) {
      mesh.setEnabled(true);
      mesh.isPickable = true;
      mesh.metadata = {
        ...mesh.metadata,
        type: 'terminal',
        placedOn: surface,
        ownerMeshUniqueId: owner.uniqueId,
      };
      mesh.computeWorldMatrix(true);
    }
    const height = Math.max(0.001, getWorldBoundsInfo(model).sizeY);
    owner.scaling.setAll(0.5 / height);
    owner.metadata.visualBaseScale = owner.scaling.x;
    moveOwnerOriginToModelBottom(owner, meshes);
    owner.position.y = point.y ?? owner.position.y;
    clampOwnerPositionToFloorBounds(floor, owner);

    const row = this.field.addUe({
      ...readFieldScenePose(owner, origin),
      type: 'terminal',
      objectName: 'phone',
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
    });
    this.objects.register(row.id, row.category, owner, meshes[0] ?? null, 'terminal', 'terminal');
    this.objects.bindIdentity(owner, row.id, row.category, 'terminal');
    return { row, owner };
  }

  placeLandscape(
    template: TransformNode,
    itemId: string,
    { scene, floor, origin, point, surface }: ModelPlacement,
  ) {
    if (template.getScene() !== scene || template.isDisposed()) return null;
    const id = (itemId || 'tree').toLowerCase();
    const name = `landscape_${id}_${Date.now()}`;
    const model = template.clone(`${name}_root`, null);
    if (!model) return null;
    const owner = createGisObjectOwner(scene, `${name}_owner`, 0.1, point, true);
    const metadata = { type: 'landscape', itemId: id, placedOn: surface, blocksSignal: false };
    owner.metadata = { ...owner.metadata, ...metadata };
    model.setEnabled(true);
    model.parent = owner;
    model.scaling.setAll(1);
    owner.computeWorldMatrix(true);
    model.computeWorldMatrix(true);
    const meshes = model.getChildMeshes(false);
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
      mesh.setEnabled(true);
      mesh.isPickable = true;
      mesh.metadata = { ...mesh.metadata, ...metadata, ownerMeshUniqueId: owner.uniqueId };
    }
    attachMeshesToOwner(model, meshes);
    reparentLooseChildrenToOwner(
      this.objects,
      owner,
      (mesh) => mesh.metadata?.ownerMeshUniqueId === owner.uniqueId,
    );

    owner.scaling.setAll(14.5 / Math.max(0.001, measureObstacleModel(owner).sizeY));
    moveObstacleModelAnchor(owner, point);
    clampOwnerPositionToFloorBounds(floor, owner);
    const { position, length, width, height } = readObstacleModelGeometry(owner, origin);
    const material = resolveObstacleMaterialFields(
      { material: 'Wood', materialName: 'Wood' },
      { fallbackId: OBSTACLE_MATERIAL_DEFAULT_ID_LANDSCAPE },
    );
    const row = this.field.addObstacle({
      x: position.x,
      y: position.y,
      startHeight: position.z,
      length,
      width,
      height,
      angle: Number(((owner.rotation.y * 180) / Math.PI).toFixed(2)),
      material: material.material,
      materialId: material.materialId,
      materialName: material.materialName,
      shape: id || 'landscape',
      color: '#73805c',
      position,
      ownerMeshId: owner.uniqueId,
    });
    this.objects.bindIdentity(owner, row.id, row.category, 'landscape');
    this.objects.register(row.id, row.category, owner, owner, row.shape);
    return { row, owner };
  }

  rowFor(owner: TransformNode): FieldRow | undefined {
    const entry = this.objects.getByOwnerId(owner.uniqueId);
    const state = this.field.snapshot;
    return (
      fieldRowForSceneNode(state, owner.uniqueId, owner.metadata?.fieldRowId) ??
      (entry ? findFieldRow(state, entry.rowId, entry.category) : undefined)
    );
  }

  restoreObstacleId(row: ObstacleFieldRow, id: string): void {
    const restored = this.field.restoreObstacle({ ...row, id }, row.id);
    if (restored.id !== row.id) this.objects.rename(row.id, restored.id);
  }

  remove(target: TransformNode, scene: Scene, beforeDispose: (owner: TransformNode) => void): boolean {
    const owner = this.objects.resolveOwner(scene, target);
    if (!owner) return false;
    const entry = this.objects.getByOwnerId(owner.uniqueId);
    const row = this.rowFor(owner);
    beforeDispose(owner);
    if (entry) this.objects.take(entry.rowId);
    this.objects.remove(owner, entry?.rootMesh);
    if (row) this.field.removeFieldRow(row);
    return true;
  }

  removeStations(
    targets: ReadonlyArray<{ id: string; owner: TransformNode | null }>,
    removeFromScene: (owner: TransformNode) => void,
  ): void {
    for (const { id, owner } of targets) {
      if (owner) removeFromScene(owner);
      else {
        this.field.removeExistingBs(id);
        this.objects.take(id);
      }
    }
  }

  commitTransform(
    target: AbstractMesh,
    scene: Scene,
    origin: CopyLocation['origin'],
    reason: GisTransformReason,
  ): void {
    const owner = this.objects.resolveOwner(scene, target);
    if (!owner) return;
    commitGisSceneFieldTransform({
      owner,
      pickedMesh: target,
      row: this.rowFor(owner),
      field: this.field,
      origin,
      reason,
      updateBuilding: (mesh, row, edit) => this.obstacles.commit(mesh, row, edit),
    });
  }

  commitOwnedTransform(
    target: TransformNode | null,
    fallback: AbstractMesh | null,
    scene: Scene,
    origin: CopyLocation['origin'],
    reason: GisTransformReason,
  ): void {
    if (!target) return;
    const owner = this.objects.resolveOwner(scene, target) ?? target;
    const mesh = owner instanceof AbstractMesh ? this.getTransformTargetMesh(owner) : fallback;
    if (mesh) this.commitTransform(mesh, scene, origin, reason);
  }

  duplicate(
    target: TransformNode,
    location: CopyLocation,
  ): { row: FieldRow; owner: TransformNode; antennaLabel?: string } | null {
    const owner = this.objects.resolveOwner(location.scene, target);
    if (!owner) return null;
    const entry = this.objects.getByOwnerId(owner.uniqueId);
    const source = this.rowFor(owner);
    if (!source) return null;

    refreshMeshWorldBounds(owner);
    const bounds = getWorldBoundsInfo(owner);
    const spacing = Math.max(
      (location.sceneScale || 100) * 0.015,
      Math.max(bounds.sizeX, bounds.sizeZ, bounds.sizeY) * 0.5,
      1.5,
    );
    const clone = this.objects.clone(owner, spacing, location.cameraYaw);
    if (!clone) return null;

    let copy: SceneCopy | undefined;
    try {
      copy = this.copyRow(source, clone, owner, entry, location.origin);
      const { row, root, type, registryType, itemId, antennaLabel } = copy;
      this.objects.register(row.id, row.category, clone, root, registryType, itemId);
      this.objects.bindIdentity(clone, row.id, row.category, type);
      return { row, owner: clone, antennaLabel };
    } catch (error) {
      if (copy) this.objects.take(copy.row.id);
      this.objects.remove(clone);
      if (copy) this.field.removeFieldRow(copy.row);
      throw error;
    }
  }

  private copyRow(
    source: FieldRow,
    clone: TransformNode,
    owner: TransformNode,
    entry: SceneObjectRegistryEntry | null,
    origin: CopyLocation['origin'],
  ): SceneCopy {
    if (source.category === 'obstacle') {
      const row = this.copyObstacleRow(source, clone, origin);
      const type = clone.metadata?.type ?? 'obstacle';
      const registryType = entry?.metadataType ?? source.shape ?? type;
      return {
        row,
        root: clone instanceof AbstractMesh ? clone : null,
        type,
        registryType,
        itemId: entry?.itemId ?? source.shape ?? registryType,
      };
    }

    if (source.category === 'zone') {
      const mesh = clone as AbstractMesh;
      const position = readGisZonePosition(mesh, origin);
      if (mesh.material instanceof StandardMaterial) mesh.material = mesh.material.clone(`${clone.name}_mat`);
      const row = this.field.duplicateGisZone(source, { ...position, meshId: clone.uniqueId });
      return { row, root: mesh, type: 'customZone', registryType: 'customZone' };
    }
    if (source.category === 'observe') {
      const mesh = clone as AbstractMesh;
      const position = readGisObservationPosition(mesh, origin);
      const row = this.field.duplicateGisObservationArea(
        source,
        { ...position, meshId: clone.uniqueId },
        readGisRegionRectangle(mesh),
      );
      return { row, root: mesh, type: 'observeZone', registryType: 'observeZone' };
    }

    const { x, y, z } = readFieldScenePose(clone, origin);
    const position = { x, y, z };
    const root = clone.getChildMeshes(false)[0] ?? null;
    switch (source.category) {
      case 'existingBs': {
        const objectName = existingBsObjectName(entry?.itemId, source);
        const row = this.field.duplicateExistingBs(source, {
          ...position,
          ownerMeshId: clone.uniqueId,
          objectName,
        });
        return {
          row,
          root,
          type: 'antenna',
          registryType: 'antenna',
          itemId: entry?.itemId ?? 'antenna',
          antennaLabel: objectName === 'das_antenna' ? 'WiFi AP' : '基站',
        };
      }
      case 'intelligentPanel': {
        const row = this.field.duplicateIntelligentPanel(source, position, { ownerMeshId: clone.uniqueId });
        return { row, root, type: 'ris', registryType: 'ris', itemId: entry?.itemId ?? 'ris_panel' };
      }
      case 'candidateBs':
      case 'candidateRis': {
        const station = source.category === 'candidateBs';
        const type = owner.metadata?.itemId ?? (station ? 'antenna_placeable' : 'ris_placeable');
        const row = station
          ? this.field.duplicateCandidateBs(source, position, { ownerMeshId: clone.uniqueId })
          : this.field.duplicateCandidateRis(source, position, { ownerMeshId: clone.uniqueId });
        return { row, root, type, registryType: row.category, itemId: type };
      }
      case 'ue': {
        const row = this.field.duplicateUe(source, position, { ownerMeshId: clone.uniqueId });
        return { row, root, type: 'terminal', registryType: 'terminal', itemId: 'terminal' };
      }
    }
  }

  private copyObstacleRow(
    source: ObstacleFieldRow,
    clone: TransformNode,
    origin: CopyLocation['origin'],
  ): ObstacleFieldRow {
    if (isGisLandscapeObstacle(clone)) {
      return this.field.duplicateObstacleAt(source, readObstacleModelGeometry(clone, origin).position, {
        meshId: clone.uniqueId,
      });
    }
    if (isGisBasicObstacle(clone)) {
      return this.field.duplicateObstacleAt(source, readBasicObstaclePosition(clone, origin), {
        meshId: clone.uniqueId,
      });
    }
    const bounds = getWorldBoundsInfo(clone);
    const world = { x: bounds.centerX, y: bounds.minY, z: bounds.centerZ };
    const relative = sceneToFieldPosition(world, origin);
    const position = {
      x: Number(relative.x.toFixed(4)),
      y: Number(relative.y.toFixed(4)),
      z: Number(relative.z.toFixed(4)),
    };
    const previous = fieldToScenePosition(
      { x: Number(source.x ?? 0), y: Number(source.y ?? 0), z: 0 },
      origin,
    );
    const metadata = copyObstacleFootprint(clone, source, world.x - previous.x, world.z - previous.z);
    const isBuilding =
      clone.metadata?.type === 'building' ||
      clone.metadata?.isBuildingObstacle === true ||
      String(source.shape ?? '').toLowerCase() === 'building' ||
      source.isBuildingObstacle === true;
    return this.field.duplicateObstacleAt(
      source,
      position,
      { meshId: clone.uniqueId },
      {
        objectName: isBuilding ? 'building' : (source.objectName ?? source.shape ?? 'obstacle'),
        ...(metadata ? { metadata } : {}),
      },
    );
  }

  getTransformTargetMesh(mesh: AbstractMesh): AbstractMesh {
    const uid = mesh.metadata?.ownerMeshUniqueId;
    if (typeof uid !== 'number') return mesh;
    const scene = mesh.getScene();
    const owner = scene.getMeshByUniqueId(uid) ?? scene.getTransformNodeByUniqueId(uid);
    return owner instanceof AbstractMesh ? owner : mesh;
  }

  get propertyTarget(): Readonly<PropertiesTarget> | null {
    return this.lockedProperties;
  }

  beginProperties(
    selection: { selected: AbstractMesh | null; owner: TransformNode | null; context: TransformNode | null },
    descriptor: Omit<PropertiesTarget, 'mesh'>,
  ): void {
    const mesh =
      (selection.selected && !selection.selected.isDisposed() ? selection.selected : null) ??
      (selection.owner instanceof AbstractMesh ? selection.owner : null) ??
      (selection.context instanceof AbstractMesh ? selection.context : null);
    const rowId = typeof descriptor.rowId === 'string' && descriptor.rowId ? descriptor.rowId : null;
    this.lockedProperties = { ...descriptor, rowId, mesh };
    const row = this.obstaclePropertyRow();
    if (row && mesh)
      this.obstacles.backfillObstacleDisplayedDimensions(row, this.getTransformTargetMesh(mesh));
    this.rememberTransform(mesh, rowId);
  }

  endProperties(): void {
    this.lockedProperties = null;
    this.clearTransformSnapshot();
  }

  propertyMesh(active: boolean, selected: AbstractMesh | null): AbstractMesh | null {
    const mesh = this.lockedProperties?.mesh;
    return active && mesh && !mesh.isDisposed() ? mesh : selected;
  }

  obstaclePropertyRow(): ObstacleFieldRow | null {
    return this.field.snapshot.obstacles.find((row) => row.id === this.lockedProperties?.rowId) ?? null;
  }

  propertyRow(rowId: string | null = this.lockedProperties?.rowId ?? null): FieldRow | undefined {
    return rowId ? findFieldRow(this.field.snapshot, rowId) : undefined;
  }

  private actorPropertyRow(): GisRadioRow | undefined {
    const id = this.lockedProperties?.rowId;
    if (!id) return;
    const { existingBs, candidateBs, intelligentPanels, candidateRis, ueList } = this.field.snapshot;
    return (
      existingBs.find((row) => row.id === id) ??
      candidateBs.find((row) => row.id === id) ??
      intelligentPanels.find((row) => row.id === id) ??
      candidateRis.find((row) => row.id === id) ??
      ueList.find((row) => row.id === id)
    );
  }

  omitsPropertySize(): boolean {
    const kind = this.lockedProperties?.kind;
    return kind === 'existingBs' || kind === 'ris' || kind === 'ue' || !!this.actorPropertyRow();
  }

  omitsPropertyRotation(): boolean {
    const target = this.lockedProperties;
    if (!target) return false;
    if (target.kind === 'candidateBs' || target.kind === 'candidateRis') return true;
    const { candidateBs, candidateRis } = this.field.snapshot;
    return (
      candidateBs.some((row) => row.id === target.rowId) ||
      candidateRis.some((row) => row.id === target.rowId)
    );
  }

  propertyYaw(mesh: AbstractMesh | null): number {
    const angle = Number(this.actorPropertyRow()?.angle);
    return Number.isFinite(angle) ? angle : this.readPropertiesRotation(mesh, 'y');
  }

  editPropertyYaw(value: number): void {
    const row = this.actorPropertyRow();
    if (row) this.editFieldYaw(row, Number(value));
  }

  readPropertyPosition(row: FieldRow | undefined, mesh: AbstractMesh | null, floor: AbstractMesh | null) {
    if (!row)
      return {
        ...this.readPropertiesMeshPosition(mesh, floor),
        showZ: true,
        zLabel: 'Z',
        key: String(mesh?.uniqueId ?? 'none'),
      };
    const z = Number(row.category === 'obstacle' ? (row.startHeight ?? 0) : 'z' in row ? (row.z ?? 0) : 0);
    return {
      x: Number(row.x ?? 0),
      y: Number(row.y ?? 0),
      z: Number.isFinite(z) ? z : 0,
      showZ: row.category !== 'zone' && row.category !== 'observe',
      zLabel: row.category === 'obstacle' ? '起始高度' : 'Z',
      key: row.id,
    };
  }

  editPropertyPosition(
    row: FieldRow | undefined,
    mesh: AbstractMesh | null,
    input: RelativeMeters,
  ): 'scene' | 'field' | undefined {
    const position = { x: Number(input.x), y: Number(input.y), z: Number(input.z) };
    if (!Object.values(position).every(Number.isFinite)) return;
    if (row) {
      this.editFieldPosition(row, position);
      return 'field';
    }
    if (mesh) {
      this.moveUnregisteredToFieldPosition(mesh, position);
      return 'scene';
    }
  }

  private rememberTransform(mesh: AbstractMesh | null, rowId: string | null): void {
    this.clearTransformSnapshot();
    if (!mesh) return;
    const target = this.getTransformTargetMesh(mesh);
    const ris = rowId ? this.field.snapshot.intelligentPanels.find((row) => row.id === rowId) : undefined;
    this.initialTransform = {
      target,
      position: target.position.clone(),
      rotation: target.rotation.clone(),
      scaling: target.scaling.clone(),
    };
    if (ris) {
      const { id, x, y, z, angle, position } = ris;
      this.initialTransform.ris = { id, x, y, z, angle, position: position && { ...position } };
    }
  }

  clearTransformSnapshot(): void {
    this.initialTransform = null;
  }

  restoreTransformSnapshot(): void {
    const transform = this.initialTransform;
    this.clearTransformSnapshot();
    if (!transform || transform.target.isDisposed()) return;
    const { target, ris } = transform;
    if (ris) {
      const { id, ...pose } = ris;
      this.field.updateIntelligentPanel(id, pose);
    }
    // An unset legacy angle leaves the mesh rotation to the scene snapshot.
    target.position.copyFrom(transform.position);
    target.rotation.copyFrom(transform.rotation);
    target.scaling.copyFrom(transform.scaling);
  }

  moveUnregisteredToFieldPosition(mesh: AbstractMesh, position: { x: number; y: number; z: number }): void {
    const world = this.obstacles.floorRowToSceneWorld(position.x, position.y, position.z);
    this.getTransformTargetMesh(mesh).position.set(world.x, world.y, world.z);
  }

  readPropertiesMeshPosition(mesh: AbstractMesh | null, floor: AbstractMesh | null): RelativeMeters {
    if (!mesh) return { x: 0, y: 0, z: 0 };
    const target = this.getTransformTargetMesh(mesh);
    const position = target.getAbsolutePosition?.() ?? target.position;
    const floorOrigin = readGisFloorBounds(floor)?.floorMin ?? { x: 0, z: 0 };
    return sceneToFieldPosition(position, floorOrigin);
  }

  readPropertiesRotation(mesh: AbstractMesh | null, axis: 'x' | 'y' | 'z'): number {
    if (!mesh) return 0;
    const degrees = this.getTransformTargetMesh(mesh).rotation[axis] * (180 / Math.PI);
    return Math.round(degrees * 10) / 10;
  }

  readPropertiesScale(mesh: AbstractMesh | null, axis: 'x' | 'y' | 'z'): number {
    if (!mesh) return 1;
    return Math.round(this.getTransformTargetMesh(mesh).scaling[axis] * 100) / 100;
  }

  editFieldPosition(row: FieldRow, position: RelativeMeters): void {
    switch (row.category) {
      case 'obstacle':
        this.obstacles.editProperties(row, { x: position.x, y: position.y, startHeight: position.z });
        break;
      case 'zone':
        this.field.updateZone(row.id, { x: position.x, y: position.y });
        break;
      case 'observe':
        this.field.updateObserve(row.id, { x: position.x, y: position.y });
        break;
      default:
        this.field.updateRadioPose(row, position);
    }
  }

  editFieldYaw(row: GisRadioRow, value: number): void {
    if (!Number.isFinite(value)) return;
    this.field.updateRadioPose(row, { angle: Math.round(value * 100) / 100 });
  }

  isUniformScaleOnlyOwner(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    if (!owner) return false;
    const meta = (owner as any).metadata ?? {};
    const t = String(meta.type ?? meta.category ?? '').toLowerCase();
    if (t === 'antenna' || t === 'terminal' || t === 'ris' || t === 'intelligentpanel' || t === 'landscape') {
      return true;
    }
    const itemId = String(meta.itemId ?? meta.shape ?? '').toLowerCase();
    if (
      itemId === 'antenna_1' ||
      itemId === 'das_antenna' ||
      itemId === 'phone' ||
      itemId === 'ris_panel' ||
      itemId === 'tree' ||
      itemId === 'landscape' ||
      itemId.includes('tree')
    ) {
      return true;
    }
    const entry = this.objects.getByOwnerId(owner.uniqueId);
    const cat = String(entry?.category ?? '').toLowerCase();
    if (cat === 'existingbs' || cat === 'ue' || cat === 'ris' || cat === 'intelligentpanel') {
      return true;
    }
    // 景觀樹寫入 obstacle store，需再看 itemId／metadata
    if (cat === 'obstacle') {
      const shape = String(entry?.itemId ?? meta.shape ?? meta.itemId ?? '').toLowerCase();
      if (shape === 'tree' || shape === 'landscape' || shape.includes('tree')) {
        return true;
      }
    }
    return false;
  }

  enforceUniformScaleOwner(owner: AbstractMesh): void {
    if (!this.isUniformScaleOnlyOwner(owner)) return;
    const s = Math.max(0.1, owner.scaling.x);
    owner.scaling.x = s;
    owner.scaling.y = s;
    owner.scaling.z = s;
  }

  private alignToGround(target: AbstractMesh, surfaceY: number = 0): void {
    if (!target) return;

    try {
      // Ensure world matrix is up to date
      target.computeWorldMatrix(true);

      // Get bounding box in world coordinates
      const boundingVectors = target.getHierarchyBoundingVectors();
      const minBoundY = boundingVectors.min.y;

      // Calculate difference between current bottom and surface
      const diff = surfaceY - minBoundY;

      // Compensate position to align bottom to surface
      target.position.y += diff;
    } catch (error) {
      console.error('[alignToGround] Error aligning mesh:', error);
    }
  }

  private readonly MODEL_VISIBLE_REF_M = 2;

  private readonly MODEL_VISIBLE_MIN_PX = 44;

  private readonly MODEL_VISIBLE_MAX_FACTOR = 12;

  applyModelVisibilityScale(scene: Scene): void {
    const camera = scene?.activeCamera;
    if (!camera) return;
    const fov = Number((camera as any).fov) || 0.8;
    const screenH = Math.max(1, scene.getEngine().getRenderHeight());
    const tanHalf = Math.tan(fov / 2);
    const camPos = camera.globalPosition;

    for (const entry of this.objects.values()) {
      if (!GIS_MODEL_VISIBLE_CATEGORIES.has(entry.category)) continue;
      const owner = entry.ownerNode as TransformNode;
      if (!owner || owner.isDisposed()) continue;
      const meta = (owner.metadata ??= {});
      if (entry.category === 'candidateBs' || entry.category === 'candidateRis') {
        const legacyBase = Number(meta.visualBaseScale);
        const previousScale = 0.65;
        const previousPatched = previousScale * (1.27 / 2.8);
        const largeGeomScale = PLACEABLE_MARKER_VISUAL_SCALE * (1.27 / 2.8);
        if (Math.abs(legacyBase - previousScale) < 0.04) {
          meta.visualBaseScale = PLACEABLE_MARKER_VISUAL_SCALE;
        } else if (
          Math.abs(legacyBase - previousPatched) < 0.04 ||
          legacyBase > PLACEABLE_MARKER_VISUAL_SCALE + 0.05
        ) {
          meta.visualBaseScale = largeGeomScale;
        }
      }
      const base = Number(meta.visualBaseScale);
      if (!Number.isFinite(base) || base <= 0) continue;

      const dist = Math.max(0.01, Vector3.Distance(camPos, owner.getAbsolutePosition()));
      const refPx = (this.MODEL_VISIBLE_REF_M * screenH) / (2 * dist * tanHalf);
      const factor = Math.min(this.MODEL_VISIBLE_MAX_FACTOR, Math.max(1, this.MODEL_VISIBLE_MIN_PX / refPx));
      const target = base * factor;
      if (Math.abs(owner.scaling.x - target) > target * 1e-3) {
        owner.scaling.setAll(target);
      }
    }
  }

  applyManualTransform(mesh: AbstractMesh, property: ManualGisTransform, value: number): GisTransformReason {
    const target = this.getTransformTargetMesh(mesh);
    if (property === 'height') {
      target.position.y = Math.max(0, value);
      if (!isBuilding(target)) target.computeWorldMatrix(true);
      return 'position';
    }
    const radians = (value * Math.PI) / 180;
    if (property === 'rotationX') {
      target.rotation.x = radians;
      return 'rotation';
    }
    if (property === 'rotationY') {
      target.rotation.y = radians;
      return 'rotation';
    }
    if (property === 'rotationZ') {
      target.rotation.z = radians;
      return 'rotation';
    }
    const scale = Math.max(0.1, value);
    if (property === 'scale' || this.isUniformScaleOnlyOwner(target)) target.scaling.setAll(scale);
    else if (property === 'scaleX') target.scaling.x = scale;
    else if (property === 'scaleY') target.scaling.y = scale;
    else target.scaling.z = scale;
    if (!isBuilding(target)) {
      const rowId = target.metadata?.fieldRowId;
      const row = rowId ? this.field.snapshot.obstacles.find((item) => item.id === rowId) : undefined;
      if (row) this.obstacles.alignObstacleMeshToRowBottom(target, row);
      else this.alignToGround(target, this.obstacles.getObstacleGroundSurfaceY());
    }
    return 'scale';
  }

  clearCandidateMeshes(scene: Scene): void {
    for (const mesh of scene.meshes.slice()) {
      const type = mesh.metadata?.type;
      const candidate = type === 'antenna_placeable' || type === 'ris_placeable';
      if (!candidate && !mesh.name.startsWith('antenna_placeable') && !mesh.name.startsWith('ris_placeable'))
        continue;
      try {
        mesh.dispose(false, true);
      } catch {
        try {
          mesh.dispose();
        } catch {}
      }
    }
  }
}
