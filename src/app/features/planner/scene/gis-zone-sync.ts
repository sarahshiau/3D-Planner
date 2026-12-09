import type { AbstractMesh } from '@babylonjs/core';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';
import type { GisZoneGeometry } from '../../../utils/gis-zone.util';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;
type ZoneSceneEdit = 'position' | 'rotation' | 'scale' | 'manual';

function localPlanSize(mesh: AbstractMesh): { x: number; z: number } {
  const { minimum, maximum } = mesh.getBoundingInfo().boundingBox;
  return { x: maximum.x - minimum.x, z: maximum.z - minimum.z };
}

function readCenter(mesh: AbstractMesh, origin: FieldOrigin) {
  mesh.computeWorldMatrix(true);
  return sceneToFieldPosition(mesh.getBoundingInfo().boundingBox.centerWorld, origin);
}

function measuredValue(value: number, digits: number, previous?: number): number {
  const rounded = Number(value.toFixed(digits));
  // Babylon's world matrix can round a field value even if the mesh did not move.
  return previous !== undefined && Math.abs(value - previous) < 0.5 * 10 ** -digits ? previous : rounded;
}

export function readGisZonePosition(
  mesh: AbstractMesh,
  origin: FieldOrigin,
): Pick<GisZoneGeometry, 'x' | 'y'> {
  const { x, y } = readCenter(mesh, origin);
  return { x: measuredValue(x, 4), y: measuredValue(y, 4) };
}

export function readGisRegionRectangle(mesh: AbstractMesh): {
  width: number;
  length: number;
  angleDeg: number;
} {
  const plan = localPlanSize(mesh);
  return {
    width: measuredValue(plan.x * Math.abs(mesh.scaling.x || 1) || 50, 4),
    length: measuredValue(plan.z * Math.abs(mesh.scaling.z || 1) || 50, 4),
    angleDeg: measuredValue((-mesh.rotation.y * 180) / Math.PI, 2),
  };
}

export function readGisZoneGeometry(mesh: AbstractMesh, origin: FieldOrigin): GisZoneGeometry {
  const { width, length, angleDeg } = readGisRegionRectangle(mesh);
  return { ...readGisZonePosition(mesh, origin), length: width, width: length, angle: angleDeg };
}

export function readGisZoneScenePatch(
  mesh: AbstractMesh,
  row: GisZoneGeometry,
  origin: FieldOrigin,
  edit: ZoneSceneEdit,
): Partial<GisZoneGeometry> {
  const { x, y } = readCenter(mesh, origin);
  const patch: Partial<GisZoneGeometry> = { x: measuredValue(x, 4, row.x), y: measuredValue(y, 4, row.y) };
  if (edit === 'scale' || edit === 'manual') {
    const plan = localPlanSize(mesh);
    patch.length = measuredValue(plan.x * Math.abs(mesh.scaling.x), 4, row.length);
    patch.width = measuredValue(plan.z * Math.abs(mesh.scaling.z), 4, row.width);
  }
  if (edit === 'rotation' || edit === 'manual') {
    // Positive Babylon yaw turns +x toward -z, while field +y is world +z.
    patch.angle = measuredValue((-mesh.rotation.y * 180) / Math.PI, 2, row.angle);
  }
  return patch;
}

export function applyGisZoneGeometry(mesh: AbstractMesh, row: GisZoneGeometry, origin: FieldOrigin): void {
  const plan = localPlanSize(mesh);
  if (plan.x > 0 && Number.isFinite(row.length)) mesh.scaling.x = row.length / plan.x;
  if (plan.z > 0 && Number.isFinite(row.width)) mesh.scaling.z = row.width / plan.z;
  if (Number.isFinite(row.angle)) mesh.rotation.y = (-row.angle * Math.PI) / 180;

  mesh.computeWorldMatrix(true);
  const center = mesh.getBoundingInfo().boundingBox.centerWorld;
  const desired = fieldToScenePosition({ x: row.x, y: row.y, z: center.y }, origin);
  const dx = Number.isFinite(desired.x) ? desired.x - center.x : 0;
  const dz = Number.isFinite(desired.z) ? desired.z - center.z : 0;
  if (Math.max(Math.abs(dx), Math.abs(dz)) < 0.000001) return;

  const position = mesh.getAbsolutePosition().clone();
  mesh.setAbsolutePosition(position.set(position.x + dx, position.y, position.z + dz));
}
