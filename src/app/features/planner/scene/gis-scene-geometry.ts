import { AbstractMesh, TransformNode, Vector3 } from '@babylonjs/core';
import { mathToScene } from '../../../utils/field-coordinate.util';
import { isGisLandscapeObstacle, measureObstacleModel } from './obstacle-model-geometry';
import type { GisSceneObjects, RegistryCategory } from './gis-scene-objects';

export const WIFI_AP_HEIGHT_M = 0.6;

export function refreshMeshWorldBounds(target: TransformNode | null | undefined): void {
  if (!target) return;
  target.computeWorldMatrix(true);
  if (target instanceof AbstractMesh) target.refreshBoundingInfo(true, true);
  for (const child of target.getChildMeshes(false)) {
    child.computeWorldMatrix(true);
    child.refreshBoundingInfo(true, true);
  }
}

export function readGisSceneFieldOrigin(
  floor: AbstractMesh | null,
  fieldSize: { width: number; height: number },
): { x: number; z: number } {
  return (
    readGisFloorBounds(floor)?.floorMin ??
    mathToScene({ x: 0, y: 0, z: 0 }, fieldSize.width, fieldSize.height)
  );
}

export function getWorldBoundsInfo(target: TransformNode | null | undefined) {
  if (isGisLandscapeObstacle(target)) return measureObstacleModel(target);
  if (!target) {
    return {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      sizeX: 0,
      sizeY: 0,
      sizeZ: 0,
      centerX: 0,
      centerY: 0,
      centerZ: 0,
    };
  }

  const children = target.getChildMeshes(false);
  const meshes = target instanceof AbstractMesh ? [target, ...children] : children;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  for (const mesh of meshes) {
    if (!mesh || typeof mesh.getBoundingInfo !== 'function') continue;

    const info = mesh.getBoundingInfo();
    const bb = info?.boundingBox;
    if (!bb) continue;

    const min = bb.minimumWorld;
    const max = bb.maximumWorld;

    minX = Math.min(minX, min.x);
    minY = Math.min(minY, min.y);
    minZ = Math.min(minZ, min.z);
    maxX = Math.max(maxX, max.x);
    maxY = Math.max(maxY, max.y);
    maxZ = Math.max(maxZ, max.z);
  }

  if (!isFinite(minX) || !isFinite(maxX)) {
    const pos = target.position ?? Vector3.Zero();
    return {
      minX: pos.x,
      maxX: pos.x,
      minY: pos.y,
      maxY: pos.y,
      minZ: pos.z,
      maxZ: pos.z,
      sizeX: 0,
      sizeY: 0,
      sizeZ: 0,
      centerX: pos.x,
      centerY: pos.y,
      centerZ: pos.z,
    };
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    sizeX: Number((maxX - minX).toFixed(4)),
    sizeY: Number((maxY - minY).toFixed(4)),
    sizeZ: Number((maxZ - minZ).toFixed(4)),
    centerX: Number(((minX + maxX) / 2).toFixed(4)),
    centerY: Number(((minY + maxY) / 2).toFixed(4)),
    centerZ: Number(((minZ + maxZ) / 2).toFixed(4)),
  };
}

export const GIS_MODEL_VISIBLE_CATEGORIES = new Set<RegistryCategory>([
  'existingBs',
  'intelligentPanel',
  'ue',
  'candidateBs',
  'candidateRis',
]);

export function readGisFloorBounds(floorMesh: AbstractMesh | null): {
  floorMin: Vector3;
  floorMax: Vector3;
  floorW: number;
  floorD: number;
} | null {
  if (floorMesh) {
    refreshMeshWorldBounds(floorMesh);
  }
  const floorBB = floorMesh?.getBoundingInfo()?.boundingBox ?? null;
  if (!floorBB) return null;

  const floorMin = floorBB.minimumWorld;
  const floorMax = floorBB.maximumWorld;

  return {
    floorMin,
    floorMax,
    floorW: floorMax.x - floorMin.x,
    floorD: floorMax.z - floorMin.z,
  };
}

function isVisualScaledActor(owner: AbstractMesh | TransformNode | null | undefined): boolean {
  if (!owner) return false;
  const meta = owner.metadata ?? {};
  const category = String(meta.category ?? '') as RegistryCategory;
  if (GIS_MODEL_VISIBLE_CATEGORIES.has(category)) return true;
  const type = String(meta.type ?? '');
  return (
    type === 'antenna' ||
    type === 'terminal' ||
    type === 'ris' ||
    type === 'intelligentPanel' ||
    type === 'antenna_placeable' ||
    type === 'ris_placeable'
  );
}

export function clampAbsolutePositionToFloorBounds(
  floorMesh: AbstractMesh | null,
  owner: AbstractMesh,
  absoluteTarget: Vector3,
): void {
  if (!owner || !absoluteTarget) return;
  const floor = readGisFloorBounds(floorMesh);
  if (!floor) return;

  refreshMeshWorldBounds(owner);
  const abs = owner.getAbsolutePosition();
  // 基站／RIS／手機／可放置標記的縮放是給遠看用的，包圍盒會比地圖還大。
  // 若拿這個視覺尺寸去夾限，半寬超過地板時會被吸到地圖中心，拖曳就會亂跑。
  const visualOnly = isVisualScaledActor(owner);
  const world = visualOnly ? null : getWorldBoundsInfo(owner);
  const offsetX = world ? world.centerX - abs.x : 0;
  const offsetZ = world ? world.centerZ - abs.z : 0;
  const halfX = world ? Math.max(0, world.sizeX * 0.5) : 0;
  const halfZ = world ? Math.max(0, world.sizeZ * 0.5) : 0;

  const floorW = floor.floorMax.x - floor.floorMin.x;
  const floorD = floor.floorMax.z - floor.floorMin.z;
  const insetX = halfX * 2 <= floorW ? halfX : 0;
  const insetZ = halfZ * 2 <= floorD ? halfZ : 0;
  const minCenterX = floor.floorMin.x + insetX;
  const maxCenterX = floor.floorMax.x - insetX;
  const minCenterZ = floor.floorMin.z + insetZ;
  const maxCenterZ = floor.floorMax.z - insetZ;

  const proposedCenterX = absoluteTarget.x + offsetX;
  const proposedCenterZ = absoluteTarget.z + offsetZ;

  const clampCenterX = Math.min(Math.max(proposedCenterX, minCenterX), maxCenterX);
  const clampCenterZ = Math.min(Math.max(proposedCenterZ, minCenterZ), maxCenterZ);

  absoluteTarget.x += clampCenterX - proposedCenterX;
  absoluteTarget.z += clampCenterZ - proposedCenterZ;
}

export function clampOwnerPositionToFloorBounds(floorMesh: AbstractMesh | null, owner: AbstractMesh): void {
  if (!owner) return;
  const floor = readGisFloorBounds(floorMesh);
  if (!floor) return;

  const abs = owner.getAbsolutePosition().clone();
  clampAbsolutePositionToFloorBounds(floorMesh, owner, abs);
  owner.setAbsolutePosition(abs);
  owner.computeWorldMatrix(true);
}

export function attachMeshesToOwner(
  owner: TransformNode | AbstractMesh,
  meshes: Array<AbstractMesh | null | undefined>,
): void {
  if (!owner) return;

  for (const mesh of meshes) {
    if (!mesh) continue;
    if (mesh === owner) continue;
    mesh.parent = owner;
  }
}

export function reparentLooseChildrenToOwner(
  objects: GisSceneObjects,
  owner: TransformNode | AbstractMesh,
  predicate: (mesh: AbstractMesh) => boolean,
): void {
  const scene = owner.getScene();

  const ownerUid = owner.uniqueId;

  for (const mesh of scene.meshes) {
    if (!mesh) continue;
    if (mesh === owner) continue;
    if (mesh.parent === owner) continue;
    if (mesh.parent && objects.resolveOwner(scene, mesh.parent as TransformNode)?.uniqueId === ownerUid) {
      continue;
    }

    if (predicate(mesh)) {
      mesh.parent = owner;
    }
  }
}

export function getGisAntennaLabelAnchor(owner: AbstractMesh): Vector3 {
  owner.computeWorldMatrix(true);
  const hv = owner.getHierarchyBoundingVectors?.(true);
  const min = hv?.min;
  const max = hv?.max;
  if (
    min &&
    max &&
    Number.isFinite(min.x) &&
    Number.isFinite(max.x) &&
    Number.isFinite(max.y) &&
    Number.isFinite(min.z) &&
    Number.isFinite(max.z)
  ) {
    return new Vector3((min.x + max.x) * 0.5, max.y, (min.z + max.z) * 0.5);
  }
  const abs = owner.getAbsolutePosition();
  return new Vector3(abs.x, abs.y, abs.z);
}
