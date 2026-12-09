import { Mesh } from '@babylonjs/core';
import { isBasicObstacleShape, type ObstacleFieldRow } from '../../../models/field-domain.model';
import type { SceneCoord3D } from '../../../utils/field-coordinate.util';
import {
  applyBasicObstacleDimensions,
  placeBasicObstacleAt,
  readBasicObstacleDimensions,
  readBasicObstaclePosition,
} from './basic-obstacle-geometry';

export { readBasicObstacleDimensions, readBasicObstaclePosition } from './basic-obstacle-geometry';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;

export function isGisBasicObstacle(target: unknown): target is Mesh {
  return (
    target instanceof Mesh &&
    target.metadata?.type === 'obstacle' &&
    isBasicObstacleShape(target.metadata?.obstacleKind)
  );
}

export function applyBasicObstacleRow(
  mesh: Mesh,
  row: ObstacleFieldRow,
  origin: FieldOrigin,
  bottomY: number,
): void {
  const cylinder = mesh.metadata.obstacleKind === 'cylinder';
  const length = cylinder ? Math.max(row.length, row.width) : row.length;
  applyBasicObstacleDimensions(mesh, mesh.scaling, {
    length,
    width: cylinder ? length : row.width,
    height: row.height,
  });
  if (Number.isFinite(row.angle)) mesh.rotation.y = (row.angle * Math.PI) / 180;
  placeBasicObstacleAt(mesh, mesh, { x: row.x, y: row.y, z: bottomY }, origin);
}

export function readBasicObstaclePatch(
  mesh: Mesh,
  origin: FieldOrigin,
  includeDimensions: boolean,
): Partial<ObstacleFieldRow> {
  if (includeDimensions && mesh.metadata.obstacleKind === 'cylinder') mesh.scaling.z = mesh.scaling.x;
  const { x, y, z } = readBasicObstaclePosition(mesh, origin);
  return {
    x,
    y,
    startHeight: z,
    angle: Number(((mesh.rotation.y * 180) / Math.PI).toFixed(2)),
    ...(includeDimensions ? readBasicObstacleDimensions(mesh) : {}),
  };
}
