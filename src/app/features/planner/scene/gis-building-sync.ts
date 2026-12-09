import { AbstractMesh, Mesh, Vector3 } from '@babylonjs/core';
import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type MathCoord3D,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;
type FootprintPoint = { x: number; z: number };
type GeometryPose = Pick<
  ObstacleFieldRow,
  'x' | 'y' | 'startHeight' | 'length' | 'width' | 'height' | 'angle'
>;

interface BuildingProjection {
  reference: GeometryPose;
  footprint: FootprintPoint[];
  applied: GeometryPose;
}

const projections = new WeakMap<AbstractMesh, BuildingProjection>();
const properties = ['x', 'y', 'startHeight', 'length', 'width', 'height', 'angle'] as const;

function pose(row: GeometryPose): GeometryPose {
  const { x, y, startHeight, length, width, height, angle } = row;
  return { x, y, startHeight, length, width, height, angle };
}

function rotate(x: number, z: number, radians: number): FootprintPoint {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: x * cos - z * sin, z: x * sin + z * cos };
}

function footprintCenter(footprint: FootprintPoint[]): FootprintPoint {
  const xs = footprint.map((point) => point.x);
  const zs = footprint.map((point) => point.z);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}

function referenceProjection(row: GeometryPose, footprint: FootprintPoint[]): BuildingProjection {
  const reference = pose(row);
  const center = footprintCenter(footprint);
  const inverseAngle = (-(row.angle || 0) * Math.PI) / 180;
  return {
    reference,
    footprint: footprint.map((point) => rotate(point.x - center.x, point.z - center.z, inverseAngle)),
    applied: reference,
  };
}

function setLocalFootprint(building: AbstractMesh, footprint: FootprintPoint[]): void {
  building.computeWorldMatrix(true);
  const inverse = building.getWorldMatrix().clone().invert();
  const bottom = building.getBoundingInfo().boundingBox.minimumWorld.y;
  building.metadata.fieldSyncMeshLocalFootprint = footprint.map((point) =>
    Vector3.TransformCoordinates(new Vector3(point.x, bottom, point.z), inverse).asArray(),
  );
}

export function readTrackedBuildingFootprint(building: AbstractMesh): FootprintPoint[] | undefined {
  const points = building.metadata?.fieldSyncMeshLocalFootprint as [number, number, number][] | undefined;
  if (!points?.length) return;
  building.computeWorldMatrix(true);
  const world = building.getWorldMatrix();
  return points.map((point) => {
    const vertex = Vector3.TransformCoordinates(Vector3.FromArray(point), world);
    return { x: Number(vertex.x.toFixed(4)), z: Number(vertex.z.toFixed(4)) };
  });
}

export function readPolygonBuildingPosition(building: AbstractMesh, origin: FieldOrigin): MathCoord3D {
  const footprint = readTrackedBuildingFootprint(building);
  if (!footprint) building.computeWorldMatrix(true);
  const { centerWorld, minimumWorld } = building.getBoundingInfo().boundingBox;
  const center = footprint ? footprintCenter(footprint) : centerWorld;
  if (footprint) building.metadata.footprintVertices = footprint;
  const { x, y, z } = sceneToFieldPosition({ x: center.x, y: minimumWorld.y, z: center.z }, origin);
  return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)), z: Number(z.toFixed(4)) };
}

export function commitBuildingScenePose(
  building: AbstractMesh,
  row: ObstacleFieldRow,
  geometryChanged: boolean,
): void {
  const projection = projections.get(building);
  if (!projection) return;
  if (geometryChanged) {
    const footprint = readTrackedBuildingFootprint(building);
    if (footprint) {
      projections.set(building, referenceProjection(row, footprint));
      return;
    }
  }
  projection.applied = pose(row);
}

export function projectPolygonBuilding(
  building: AbstractMesh,
  row: ObstacleFieldRow,
  origin: FieldOrigin,
  readFootprint: () => FootprintPoint[],
  createMesh: (footprint: FootprintPoint[], height: number, bottom: number) => Mesh | null,
): boolean {
  if (!(building instanceof Mesh)) return false;
  const projection = projections.get(building);
  if (!projection) {
    const footprint = readFootprint();
    if (footprint.length < 3) return false;
    projections.set(building, referenceProjection(row, footprint));
    setLocalFootprint(building, footprint);
    return true;
  }

  if (properties.every((key) => Object.is(projection.applied[key], row[key]))) return true;
  const { reference } = projection;
  const scaleX = row.length > 0 && reference.length > 0 ? row.length / reference.length : 1;
  const scaleZ = row.width > 0 && reference.width > 0 ? row.width / reference.width : 1;
  const local = projection.footprint.map((point) =>
    rotate(point.x * scaleX, point.z * scaleZ, ((row.angle || 0) * Math.PI) / 180),
  );
  const center = footprintCenter(local);
  const desired = fieldToScenePosition({ x: row.x, y: row.y, z: row.startHeight }, origin);
  const world = local.map((point) => ({
    x: point.x + desired.x - center.x,
    z: point.z + desired.z - center.z,
  }));
  const temporary = createMesh(world, Math.max(0.1, row.height || 1), row.startHeight);
  if (!temporary) return false;

  try {
    if (!temporary.geometry) return false;
    // Attach fresh geometry to the same mesh, leaving any clones on their own geometry.
    const previous = building.geometry;
    temporary.geometry.applyToMesh(building);
    if (previous && previous.meshes.length === 0) previous.dispose();
    building.parent = temporary.parent;
    building.position.copyFrom(temporary.position);
    building.scaling.copyFrom(temporary.scaling);
    building.rotation.copyFrom(temporary.rotation);
    building.rotationQuaternion = temporary.rotationQuaternion?.clone() ?? null;
    building.setPivotMatrix(temporary.getPivotMatrix().clone());
    building.computeWorldMatrix(true);
    const footprint = temporary.metadata.footprintVertices as FootprintPoint[];
    setLocalFootprint(building, footprint);
    building.metadata.footprintVertices = footprint;
    building.metadata.footprintSpace = 'scene-world';
    projection.applied = pose(row);
    return true;
  } finally {
    temporary.dispose(false, false);
  }
}
