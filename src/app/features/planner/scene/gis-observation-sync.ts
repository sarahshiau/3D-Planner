import type { AbstractMesh, TransformNode } from '@babylonjs/core';
import type { ObserveFieldRow } from '../../../models/field-domain.model';
import type { MathCoord3D, SceneCoord3D } from '../../../utils/field-coordinate.util';
import { applyFieldScenePose, readFieldScenePose } from './field-scene-pose';
import { readGisRegionRectangle } from './gis-zone-sync';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;
type ObservationPosition = Pick<ObserveFieldRow, 'x' | 'y' | 'z'>;

function measuredCoordinate(value: number, previous?: number): number {
  // Retain the stored value when a world-matrix round trip is the only difference.
  return previous !== undefined && Math.abs(value - previous) < 0.0001 ? previous : Number(value.toFixed(4));
}

export function readGisObservationPosition(
  mesh: AbstractMesh,
  origin: FieldOrigin,
  previous?: ObservationPosition,
): MathCoord3D {
  const { x, y, z } = readFieldScenePose(mesh, origin);
  return {
    x: measuredCoordinate(x, previous?.x),
    y: measuredCoordinate(y, previous?.y),
    z: measuredCoordinate(z, previous?.z),
  };
}

export function readGisObservationEdit(
  mesh: AbstractMesh,
  row: ObservationPosition,
  origin: FieldOrigin,
  readShape: boolean,
) {
  return {
    position: readGisObservationPosition(mesh, origin, row),
    rectangle: readShape ? readGisRegionRectangle(mesh) : undefined,
  };
}

export function applyGisObservationPosition(
  mesh: TransformNode,
  row: ObservationPosition & { height?: number },
  origin: FieldOrigin,
): void {
  const z = row.z ?? row.height ?? mesh.getAbsolutePosition().y;
  applyFieldScenePose(mesh, { x: row.x, y: row.y, z }, origin);
}
