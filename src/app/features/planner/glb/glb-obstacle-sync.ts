import { Vector3, type AbstractMesh, type Mesh } from '@babylonjs/core';
import {
  isLandscapeObstacleShape,
  obstacleDimensionKeys,
  type ObstacleFieldRow,
} from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import {
  fieldToScenePosition,
  type MathCoord3D,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';
import {
  applyBasicObstacleDimensions,
  placeBasicObstacleAt,
  readBasicObstacleDimensions,
  readBasicObstaclePosition,
} from '../scene/basic-obstacle-geometry';
import {
  moveObstacleModelAnchor,
  readObstacleModelGeometry,
  visibleObstacleModelMeshes,
} from '../scene/obstacle-model-geometry';
import { isGlbFurnitureShape, type GlbFurniture } from './glb-scene-runtime';

type BasicShape = 'box' | 'cylinder';
type Dimensions = Pick<ObstacleFieldRow, 'length' | 'width' | 'height'>;

export function isGlbSyncedObstacle(row: ObstacleFieldRow): boolean {
  return row.shape === 'box' || row.shape === 'cylinder' || usesModelGeometry(row.shape);
}

function usesModelGeometry(shape: ObstacleFieldRow['shape']): boolean {
  return isLandscapeObstacleShape(shape) || isGlbFurnitureShape(shape);
}

function obstacleMesh(owner: Mesh, meshId?: number): AbstractMesh | undefined {
  const children = owner.getChildMeshes(false);
  return (
    children.find((mesh) => mesh.uniqueId === meshId) ?? children.find((mesh) => mesh.getTotalVertices() > 0)
  );
}

export class GlbObstacleSync {
  private committingOwner: Mesh | null = null;
  private readonly modelUnitDimensions = new WeakMap<Mesh, Dimensions>();

  constructor(private readonly field: FieldDomainStoreService) {}

  addPrimitive(owner: Mesh, mesh: Mesh, shape: BasicShape, material: string): ObstacleFieldRow {
    return this.add(
      owner,
      mesh,
      shape,
      material,
      readBasicObstaclePosition(mesh),
      readBasicObstacleDimensions(mesh, owner.scaling),
    );
  }

  addLandscape(owner: Mesh, placement: SceneCoord3D, material: string): ObstacleFieldRow {
    moveObstacleModelAnchor(owner, placement);
    const { position, ...dimensions } = readObstacleModelGeometry(owner);
    const [mesh] = visibleObstacleModelMeshes(owner);
    return this.add(owner, mesh ?? owner, 'tree', material, position, dimensions);
  }

  addFurniture(
    { mesh, sourceName, objectName }: GlbFurniture,
    material: string,
    createOwner: (position: Vector3, size: Vector3) => Mesh,
  ): { owner: Mesh; row: ObstacleFieldRow } {
    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo(false, false);
    const { centerWorld, minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
    const owner = createOwner(
      new Vector3(centerWorld.x, minimumWorld.y, centerWorld.z),
      maximumWorld.subtract(minimumWorld),
    );
    mesh.setParent(owner, true);
    mesh.isPickable = true;
    mesh.metadata = {
      ...mesh.metadata,
      glbmapBase: false,
      movable: true,
      glbmapOwnerId: owner.uniqueId,
      glbmapKind: 'obstacle',
    };
    owner.metadata = { ...owner.metadata, sourceName, sourceType: 'baseFurniture' };
    const { position, ...dimensions } = readObstacleModelGeometry(owner);
    const row = this.add(owner, mesh, objectName, material, position, dimensions, objectName);
    return { owner, row };
  }

  private add(
    owner: Mesh,
    mesh: AbstractMesh,
    shape: string,
    material: string,
    position: MathCoord3D,
    dimensions: Dimensions,
    objectName?: string,
  ): ObstacleFieldRow {
    if (usesModelGeometry(shape)) this.modelUnits(owner, dimensions);
    return this.field.addObstacle({
      ...dimensions,
      x: position.x,
      y: position.y,
      startHeight: position.z,
      position,
      shape,
      ...(objectName && { objectName }),
      material,
      angle: 0,
      ownerMeshId: owner.uniqueId,
      meshId: mesh.uniqueId,
    });
  }

  duplicate(row: ObstacleFieldRow, owner: Mesh): ObstacleFieldRow | undefined {
    const model = usesModelGeometry(row.shape);
    const mesh = model ? (visibleObstacleModelMeshes(owner)[0] ?? owner) : obstacleMesh(owner);
    if (!mesh) return;
    const position = model ? readObstacleModelGeometry(owner).position : readBasicObstaclePosition(mesh);
    if (model) this.modelUnits(owner, row);
    return this.field.duplicateObstacleAt(row, position, {
      ownerMeshId: owner.uniqueId,
      meshId: mesh.uniqueId,
    });
  }

  update(row: ObstacleFieldRow, patch: Partial<ObstacleFieldRow>): void {
    if (
      [patch.x, patch.y, patch.startHeight, patch.angle].some(
        (value) => value !== undefined && !Number.isFinite(value),
      )
    )
      return;
    for (const dimension of obstacleDimensionKeys) {
      const value = patch[dimension];
      if (
        value !== undefined &&
        value !== row[dimension] &&
        (!Number.isFinite(value) || value <= 0 || row[dimension] === 0)
      )
        return;
    }
    if (row.shape === 'cylinder' && (patch.length !== undefined || patch.width !== undefined)) {
      const diameter = Math.max(patch.length ?? 0, patch.width ?? 0);
      patch = { ...patch, length: diameter, width: diameter };
    }
    this.field.updateObstacleGeometry(row.id, patch);
  }

  project(
    rows: ObstacleFieldRow[],
    findOwner: (row: ObstacleFieldRow) => Mesh | null,
    activeOwner: Mesh | null,
  ): void {
    for (const row of rows) {
      if (!isGlbSyncedObstacle(row)) continue;
      const owner = findOwner(row);
      if (!owner || owner === activeOwner || owner === this.committingOwner) continue;
      if (Number.isFinite(row.angle)) owner.rotation.y = (row.angle * Math.PI) / 180;
      owner.rotation.x = row.rotationX ?? 0;
      owner.rotation.z = row.rotationZ ?? 0;
      const position = { x: row.x, y: row.y, z: row.startHeight };
      if (usesModelGeometry(row.shape)) {
        const units = this.modelUnits(owner, row);
        const scale = owner.scaling;
        const projectScale = (extent: number, unit: number, current: number) =>
          unit > 0 && Number.isFinite(unit) ? (Math.sign(current || 1) * extent) / unit : current;
        scale.set(
          projectScale(row.length, units.length, scale.x),
          projectScale(row.height, units.height, scale.y),
          projectScale(row.width, units.width, scale.z),
        );
        moveObstacleModelAnchor(owner, fieldToScenePosition(position));
      } else {
        const mesh = obstacleMesh(owner, row.meshId);
        if (!mesh) continue;
        applyBasicObstacleDimensions(mesh, owner.scaling, row);
        placeBasicObstacleAt(owner, mesh, position);
      }
    }
  }

  commit(row: ObstacleFieldRow, owner: Mesh, includeDimensions: boolean): void {
    if (this.committingOwner) return;
    if (includeDimensions && row.shape === 'cylinder') owner.scaling.z = owner.scaling.x;
    const model = usesModelGeometry(row.shape);
    const mesh = model ? owner : obstacleMesh(owner, row.meshId);
    if (!mesh) return;
    const position = model ? readObstacleModelGeometry(owner).position : readBasicObstaclePosition(mesh);
    const patch: Partial<ObstacleFieldRow> = { x: position.x, y: position.y, startHeight: position.z };
    if (includeDimensions) {
      const dimensions = model
        ? this.readModelDimensions(owner, row)
        : readBasicObstacleDimensions(mesh, owner.scaling);
      Object.assign(patch, dimensions, {
        angle: Number(((owner.rotation.y * 180) / Math.PI).toFixed(2)),
      });
      if (owner.rotation.x !== (row.rotationX ?? 0)) patch.rotationX = owner.rotation.x;
      if (owner.rotation.z !== (row.rotationZ ?? 0)) patch.rotationZ = owner.rotation.z;
    }
    this.committingOwner = owner;
    try {
      this.field.updateObstacleGeometry(row.id, patch);
    } finally {
      this.committingOwner = null;
    }
  }

  // The row dimensions follow the owner's local scale, even when its visible bounds rotate.
  private modelUnits(owner: Mesh, dimensions: Dimensions): Dimensions {
    const existing = this.modelUnitDimensions.get(owner);
    if (existing) return existing;
    const units = {
      length: dimensions.length / Math.abs(owner.scaling.x),
      width: dimensions.width / Math.abs(owner.scaling.z),
      height: dimensions.height / Math.abs(owner.scaling.y),
    };
    this.modelUnitDimensions.set(owner, units);
    return units;
  }

  private readModelDimensions(owner: Mesh, row: ObstacleFieldRow): Dimensions {
    const units = this.modelUnits(owner, row);
    const readDimension = (unit: number, scale: number) => Number((unit * Math.abs(scale)).toFixed(4));
    return {
      length: readDimension(units.length, owner.scaling.x),
      width: readDimension(units.width, owner.scaling.z),
      height: readDimension(units.height, owner.scaling.y),
    };
  }
}
