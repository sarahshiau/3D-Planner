import { TransformNode, Vector3, type AbstractMesh } from '@babylonjs/core';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type MathCoord3D,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';

type FieldOrigin = Pick<SceneCoord3D, 'x' | 'z'>;
type FieldPose = MathCoord3D & { angle?: number };
type FieldRowPose = FieldPose & { height?: number; category?: string; insVertical?: number };

// Babylon's world matrix can round the position to float32.
const POSITION_EPSILON_METERS = 0.0001;

function samePosition(a: MathCoord3D, b: MathCoord3D): boolean {
  return (
    Math.abs(a.x - b.x) < POSITION_EPSILON_METERS &&
    Math.abs(a.y - b.y) < POSITION_EPSILON_METERS &&
    Math.abs(a.z - b.z) < POSITION_EPSILON_METERS
  );
}

export function readFieldScenePose(owner: TransformNode, origin?: FieldOrigin): FieldPose {
  owner.computeWorldMatrix(true);
  return {
    ...sceneToFieldPosition(owner.getAbsolutePosition(), origin),
    angle: Number(((owner.rotation.y * 180) / Math.PI).toFixed(2)),
  };
}

export function applyFieldScenePose(owner: TransformNode, row: FieldRowPose, origin?: FieldOrigin): void {
  if (row.category === 'intelligentPanel') {
    const panel = owner.getChildren().find((child) => child.metadata?.risType === 'panel_assembly');
    if (panel instanceof TransformNode) {
      panel.rotation.x = ((row.insVertical ?? 0) * Math.PI) / 180;
    }
  }
  const angle = Number(row.angle);
  if (Number.isFinite(angle)) {
    const yaw = (angle * Math.PI) / 180;
    if (Math.abs(owner.rotation.y - yaw) >= 0.0001) owner.rotation.y = yaw;
  }

  const position = fieldToScenePosition(
    {
      x: Number(row.x),
      y: Number(row.y),
      z: Number(row.z ?? row.height ?? 0),
    },
    origin,
  );
  if (![position.x, position.y, position.z].every(Number.isFinite)) return;
  owner.computeWorldMatrix(true);
  if (!samePosition(owner.getAbsolutePosition(), position)) {
    owner.setAbsolutePosition(owner.position.clone().set(position.x, position.y, position.z));
  }
}

export function fieldScenePosePatch(
  row: FieldPose,
  owner: TransformNode,
  origin?: FieldOrigin,
): Partial<FieldPose> | null {
  const { angle, ...position } = readFieldScenePose(owner, origin);
  const moved = !samePosition(row, position);
  const rotated = angle !== (row.angle ?? 0);
  if (!moved && !rotated) return null;

  return {
    ...(moved ? position : {}),
    ...(rotated ? { angle } : {}),
  };
}

export function moveOwnerOriginToModelBottom(owner: TransformNode, meshes: AbstractMesh[]): void {
  owner.computeWorldMatrix(true);
  let minY = Infinity;
  for (const mesh of meshes) {
    if (mesh === owner) continue;
    mesh.computeWorldMatrix(true);
    minY = Math.min(minY, mesh.getBoundingInfo().boundingBox.minimumWorld.y);
  }
  if (!Number.isFinite(minY)) return;
  const delta = owner.getAbsolutePosition().y - minY;
  if (Math.abs(delta) < 1e-6) return;
  for (const child of owner.getChildren()) {
    if (!(child instanceof TransformNode)) continue;
    child.computeWorldMatrix(true);
    child.setAbsolutePosition(child.getAbsolutePosition().add(new Vector3(0, delta, 0)));
  }
}
