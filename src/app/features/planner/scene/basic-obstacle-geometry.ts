import type { AbstractMesh, Mesh, Vector3 } from '@babylonjs/core';
import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type MathCoord3D,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;
type Dimensions = Pick<ObstacleFieldRow, 'length' | 'width' | 'height'>;

function worldObstacleAnchor(mesh: AbstractMesh): SceneCoord3D {
  mesh.computeWorldMatrix(true);
  const { centerWorld, minimumWorld } = mesh.getBoundingInfo().boundingBox;
  return { x: centerWorld.x, y: minimumWorld.y, z: centerWorld.z };
}

export function readBasicObstaclePosition(mesh: AbstractMesh, origin?: FieldOrigin): MathCoord3D {
  const { x, y, z } = sceneToFieldPosition(worldObstacleAnchor(mesh), origin);
  return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), z: Number(z.toFixed(4)) };
}

export function readBasicObstacleDimensions(mesh: AbstractMesh, scaling = mesh.scaling): Dimensions {
  const { extendSize } = mesh.getBoundingInfo().boundingBox;
  return {
    length: Number((2 * extendSize.x * Math.abs(scaling.x)).toFixed(4)),
    width: Number((2 * extendSize.z * Math.abs(scaling.z)).toFixed(4)),
    height: Number((2 * extendSize.y * Math.abs(scaling.y)).toFixed(4)),
  };
}

export function applyBasicObstacleDimensions(mesh: AbstractMesh, scaling: Vector3, row: Dimensions): void {
  const { extendSize } = mesh.getBoundingInfo().boundingBox;
  if (row.length > 0 && row.width > 0 && Number.isFinite(row.length) && Number.isFinite(row.width)) {
    if (extendSize.x > 0) scaling.x = row.length / (2 * extendSize.x);
    if (extendSize.z > 0) scaling.z = row.width / (2 * extendSize.z);
  }
  if (extendSize.y > 0 && row.height > 0 && Number.isFinite(row.height)) {
    scaling.y = row.height / (2 * extendSize.y);
  }
}

export function placeBasicObstacleAt(
  owner: Mesh,
  mesh: AbstractMesh,
  position: MathCoord3D,
  origin?: FieldOrigin,
): void {
  const desired = fieldToScenePosition(position, origin);
  const current = worldObstacleAnchor(mesh);
  const dx = Number.isFinite(desired.x) ? desired.x - current.x : 0;
  const dy = desired.y - current.y;
  const dz = Number.isFinite(desired.z) ? desired.z - current.z : 0;
  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) < 0.0001) return;

  const absolute = owner.getAbsolutePosition().clone();
  owner.setAbsolutePosition(absolute.set(absolute.x + dx, absolute.y + dy, absolute.z + dz));
}
