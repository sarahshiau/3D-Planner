import type { AbstractMesh, Mesh } from '@babylonjs/core';
import type {
  FieldDomainState,
  ObserveFieldRow,
  SubfieldRow,
  ZoneFieldRow,
} from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import {
  placeBasicObstacleAt,
  readBasicObstacleDimensions,
  readBasicObstaclePosition,
} from '../scene/basic-obstacle-geometry';
import { applyFieldScenePose, fieldScenePosePatch, readFieldScenePose } from '../scene/field-scene-pose';

function regionMesh(owner: Mesh, kind: 'customZone' | 'observeZone', meshId?: number) {
  const children = owner.getChildMeshes(false);
  return (
    children.find((mesh) => mesh.uniqueId === meshId) ??
    children.find((mesh) => mesh.metadata?.regionKind === kind)
  );
}

function applyDimensions(owner: Mesh, mesh: AbstractMesh, length: number, width: number): void {
  const { extendSize } = mesh.getBoundingInfo().boundingBox;
  if (extendSize.x > 0 && Number.isFinite(length))
    owner.scaling.x = (Math.sign(owner.scaling.x || 1) * length) / (2 * extendSize.x);
  if (extendSize.z > 0 && Number.isFinite(width))
    owner.scaling.z = (Math.sign(owner.scaling.z || 1) * width) / (2 * extendSize.z);
}

function readPairedRectangle(pair: SubfieldRow | undefined) {
  if (pair?.shapeType !== 'rectangle' || pair.vertices.length < 4) return null;
  const radians = (pair.rotateAngle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const [centerX, centerY] = pair.rotateCenter;
  const local = pair.vertices.map(([x, y]) => [
    (x - centerX) * cos + (y - centerY) * sin,
    (y - centerY) * cos - (x - centerX) * sin,
  ]);
  const extent = (axis: number) => {
    const coordinates = local.map((point) => point[axis]);
    return Number((Math.max(...coordinates) - Math.min(...coordinates)).toFixed(4));
  };
  return { length: extent(0), width: extent(1), radians };
}

export class GlbRegionSync {
  private committingOwner: Mesh | null = null;

  constructor(private readonly field: FieldDomainStoreService) {}

  addZone(owner: Mesh, mesh: Mesh): ZoneFieldRow {
    const { x, y } = readFieldScenePose(owner);
    const { length, width } = readBasicObstacleDimensions(mesh, owner.scaling);
    return this.field.addZone({
      x,
      y,
      length,
      width,
      angle: 0,
      objectName: 'zone',
      meshId: mesh.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
  }

  duplicateZone(row: ZoneFieldRow, owner: Mesh): ZoneFieldRow {
    const { x, y } = readFieldScenePose(owner);
    return this.field.duplicateZone(row, {
      x,
      y,
      meshId: regionMesh(owner, 'customZone')?.uniqueId,
      ownerMeshId: owner.uniqueId,
    });
  }

  projectZones(
    rows: readonly ZoneFieldRow[],
    findOwner: (row: ZoneFieldRow) => Mesh | null,
    activeOwner: Mesh | null,
  ): void {
    for (const row of rows) {
      const owner = findOwner(row);
      if (!owner || owner === activeOwner || owner === this.committingOwner) continue;
      const mesh = regionMesh(owner, 'customZone', row.meshId);
      if (!mesh) continue;
      applyDimensions(owner, mesh, row.length, row.width);
      const { z } = readFieldScenePose(owner);
      // Field +y maps to Babylon +z, so planar degrees use the opposite sign of Babylon yaw.
      applyFieldScenePose(owner, { x: row.x, y: row.y, z, angle: -row.angle });
    }
  }

  commitZone(row: ZoneFieldRow, owner: Mesh, includeGeometry: boolean): void {
    if (this.committingOwner) return;
    const mesh = regionMesh(owner, 'customZone', row.meshId);
    if (!mesh) return;
    const { z } = readFieldScenePose(owner);
    const movement = fieldScenePosePatch({ x: row.x, y: row.y, z, angle: -row.angle }, owner);
    const patch: Partial<ZoneFieldRow> = {};
    if (movement?.x !== undefined) {
      patch.x = movement.x;
      patch.y = movement.y;
    }
    if (includeGeometry) {
      const { length, width } = readBasicObstacleDimensions(mesh, owner.scaling);
      if (Math.abs(length - row.length) >= 0.00005) patch.length = length;
      if (Math.abs(width - row.width) >= 0.00005) patch.width = width;
      if (movement?.angle !== undefined && Math.abs(movement.angle + row.angle) >= 0.005)
        patch.angle = -movement.angle;
    }
    if (Object.keys(patch).length === 0) return;
    this.committingOwner = owner;
    try {
      this.field.updateZone(row.id, patch);
    } finally {
      this.committingOwner = null;
    }
  }

  addObserve(owner: Mesh, mesh: Mesh): ObserveFieldRow {
    return this.field.addObserve({
      ...readBasicObstaclePosition(mesh),
      objectName: 'observe',
      ownerMeshId: owner.uniqueId,
      meshId: mesh.uniqueId,
    });
  }

  duplicateObserve(row: ObserveFieldRow, owner: Mesh): ObserveFieldRow {
    const mesh = regionMesh(owner, 'observeZone');
    const { x, y, z } = mesh ? readBasicObstaclePosition(mesh) : readFieldScenePose(owner);
    return this.field.duplicateObservation(row, {
      x,
      y,
      z,
      ownerMeshId: owner.uniqueId,
      meshId: mesh?.uniqueId,
    });
  }

  projectObserves(
    state: FieldDomainState,
    findOwner: (row: ObserveFieldRow) => Mesh | null,
    activeOwner: Mesh | null,
  ): void {
    for (const row of state.observes) {
      const owner = findOwner(row);
      if (!owner || owner === activeOwner || owner === this.committingOwner) continue;
      const mesh = regionMesh(owner, 'observeZone', row.meshId);
      if (!mesh) continue;
      const bottom = row.z ?? readBasicObstaclePosition(mesh).z;
      const rectangle = readPairedRectangle(this.field.findObservationSubfield(state, row));
      if (rectangle) {
        applyDimensions(owner, mesh, rectangle.length, rectangle.width);
        if (Number.isFinite(rectangle.radians)) owner.rotation.y = -rectangle.radians;
      }
      placeBasicObstacleAt(owner, mesh, { x: row.x, y: row.y, z: bottom });
    }
  }

  commitObserve(row: ObserveFieldRow, owner: Mesh, includeGeometry: boolean): void {
    if (this.committingOwner) return;
    const mesh = regionMesh(owner, 'observeZone', row.meshId);
    if (!mesh) return;
    const position = readBasicObstaclePosition(mesh);
    const patch: Partial<ObserveFieldRow> = {};
    for (const axis of ['x', 'y', 'z'] as const) {
      const previous = row[axis];
      if (previous === undefined || Math.abs(previous - position[axis]) >= 0.0001)
        patch[axis] = position[axis];
    }
    const paired = includeGeometry
      ? readPairedRectangle(this.field.findObservationSubfield(this.field.snapshot, row))
      : null;
    let rectangle;
    if (paired) {
      const { length: width, width: length } = readBasicObstacleDimensions(mesh, owner.scaling);
      const angleDeg = -(readFieldScenePose(owner).angle ?? 0);
      if (
        Math.abs(width - paired.length) >= 0.00015 ||
        Math.abs(length - paired.width) >= 0.00015 ||
        Math.abs(angleDeg - (paired.radians * 180) / Math.PI) >= 0.005
      ) {
        rectangle = { width, length, angleDeg };
      }
    }
    this.committingOwner = owner;
    try {
      this.field.updateObserve(row.id, patch, rectangle);
    } finally {
      this.committingOwner = null;
    }
  }
}
