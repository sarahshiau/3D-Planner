import { AbstractMesh } from '@babylonjs/core';
import { resizeLandscapeDimensions, type ObstacleFieldRow } from '../../../models/field-domain.model';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;
const POSITION_TOLERANCE = 0.0001;

export function isGisLandscapeObstacle(node: unknown): node is AbstractMesh {
  return node instanceof AbstractMesh && node.metadata?.type === 'landscape';
}

export function visibleObstacleModelMeshes(owner: AbstractMesh): AbstractMesh[] {
  return owner
    .getChildMeshes(false)
    .filter((mesh) => mesh.isVisible && mesh.isEnabled() && mesh.getTotalVertices() > 0);
}

export function measureObstacleModel(owner: AbstractMesh) {
  owner.computeWorldMatrix(true);
  const visible = visibleObstacleModelMeshes(owner);
  const meshes = visible.length > 0 ? visible : [owner];
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const mesh of meshes) {
    mesh.computeWorldMatrix(true);
    const { minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
    minX = Math.min(minX, min.x);
    minY = Math.min(minY, min.y);
    minZ = Math.min(minZ, min.z);
    maxX = Math.max(maxX, max.x);
    maxY = Math.max(maxY, max.y);
    maxZ = Math.max(maxZ, max.z);
  }
  return {
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    centerZ: (minZ + maxZ) / 2,
    sizeX: maxX - minX,
    sizeY: maxY - minY,
    sizeZ: maxZ - minZ,
  };
}

function round(value: number): number {
  return Number(value.toFixed(4));
}

export function readObstacleModelGeometry(owner: AbstractMesh, origin?: FieldOrigin) {
  const bounds = measureObstacleModel(owner);
  const { x, y, z } = sceneToFieldPosition({ x: bounds.centerX, y: bounds.minY, z: bounds.centerZ }, origin);
  return {
    position: { x: round(x), y: round(y), z: round(z) },
    length: round(bounds.sizeX),
    width: round(bounds.sizeZ),
    height: round(bounds.sizeY),
  };
}

export function moveObstacleModelAnchor(
  owner: AbstractMesh,
  point: SceneCoord3D,
  bounds = measureObstacleModel(owner),
): void {
  const dx = point.x - bounds.centerX;
  const dy = point.y - bounds.minY;
  const dz = point.z - bounds.centerZ;
  const distance = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
  if (!Number.isFinite(distance) || distance < POSITION_TOLERANCE) return;

  const position = owner.getAbsolutePosition().clone();
  owner.setAbsolutePosition(position.set(position.x + dx, position.y + dy, position.z + dz));
  owner.computeWorldMatrix(true);
}

export function applyLandscapeObstacleRow(
  owner: AbstractMesh,
  row: ObstacleFieldRow,
  origin: FieldOrigin,
  bottomY: number,
): void {
  let bounds = measureObstacleModel(owner);
  const resized =
    Number.isFinite(row.height) &&
    row.height > 0 &&
    bounds.sizeY > 0 &&
    Math.abs(row.height - bounds.sizeY) >= POSITION_TOLERANCE;
  const yaw = (row.angle * Math.PI) / 180;
  const rotated = Number.isFinite(yaw) && Math.abs(owner.rotation.y - yaw) >= 0.0001;
  if (resized) owner.scaling.scaleInPlace(row.height / bounds.sizeY);
  if (rotated) owner.rotation.y = yaw;
  if (resized || rotated) bounds = measureObstacleModel(owner);

  moveObstacleModelAnchor(owner, fieldToScenePosition({ x: row.x, y: row.y, z: bottomY }, origin), bounds);
}

export function readLandscapeObstaclePatch(
  owner: AbstractMesh,
  row: ObstacleFieldRow,
  origin: FieldOrigin,
  includeDimensions: boolean,
): Partial<ObstacleFieldRow> {
  const { position, height } = readObstacleModelGeometry(owner, origin);
  const dimensions = includeDimensions ? resizeLandscapeDimensions(row, 'height', height) : undefined;
  return {
    x: position.x,
    y: position.y,
    startHeight: position.z,
    angle: Number(((owner.rotation.y * 180) / Math.PI).toFixed(2)),
    ...dimensions,
  };
}
