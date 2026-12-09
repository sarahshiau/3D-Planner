import { AbstractMesh, type GizmoManager, type TransformNode } from '@babylonjs/core';
import { isGisPlacementMarker, type SceneObjectGestures } from './scene-object-gestures';
import type { GisObstacleScene } from './gis-obstacle-scene';
import type { GisSceneEditing } from './gis-scene-editing';
import { getWorldBoundsInfo, refreshMeshWorldBounds } from './gis-scene-geometry';
import type { GisSceneObjects } from './gis-scene-objects';

interface GizmoAttachment {
  target: TransformNode | null;
  objects: GisSceneObjects;
  manager: GizmoManager;
  gestures: SceneObjectGestures;
  editing: GisSceneEditing;
  obstacles: GisObstacleScene;
  canvas?: HTMLCanvasElement;
}

export function isGisGizmoHandle(
  mesh: AbstractMesh | null | undefined,
  manager: GizmoManager | null | undefined,
): boolean {
  return !!mesh && !!manager && mesh.getScene() === manager.utilityLayer.utilityLayerScene;
}

export function attachGisObjectGizmo({
  target,
  objects,
  manager,
  gestures,
  editing,
  obstacles,
  canvas,
}: GizmoAttachment): { owner: AbstractMesh | null; clearSelection: boolean } {
  const resolved = target && (objects.resolveOwner(target.getScene(), target) ?? target);
  const owner = resolved instanceof AbstractMesh && !isGisPlacementMarker(resolved) ? resolved : null;
  gestures.reset();
  if (!owner) {
    manager.attachToMesh(null);
    manager.rotationGizmoEnabled = false;
    manager.scaleGizmoEnabled = false;
    return { owner: null, clearSelection: !(resolved instanceof AbstractMesh) };
  }
  const scene = owner.getScene();
  const meta = owner.metadata ?? {};
  const isBuilding =
    meta.type === 'building' || meta.osmId != null || meta.osm_id != null || meta.isBuildingObstacle === true;
  const handle = isBuilding ? obstacles.getBuildingGizmoAnchorMesh(owner) : owner;
  manager.positionGizmoEnabled = false;
  manager.rotationGizmoEnabled = true;
  manager.scaleGizmoEnabled = true;
  manager.attachToMesh(handle);

  const { rotationGizmo, scaleGizmo } = manager.gizmos;
  if (rotationGizmo) {
    rotationGizmo.xGizmo.isEnabled = false;
    rotationGizmo.yGizmo.isEnabled = true;
    rotationGizmo.zGizmo.isEnabled = false;
    rotationGizmo.updateGizmoRotationToMatchAttachedMesh = false;
  }
  if (scaleGizmo) {
    const uniformOnly = editing.isUniformScaleOnlyOwner(owner);
    const cylinder = obstacles.isCylinderObstacleOwner(owner);
    scaleGizmo.xGizmo.isEnabled = !uniformOnly;
    scaleGizmo.yGizmo.isEnabled = !uniformOnly;
    scaleGizmo.zGizmo.isEnabled = !uniformOnly && !cylinder;
    scaleGizmo.uniformScaleGizmo.isEnabled = uniformOnly || !cylinder;
    for (const axis of [
      scaleGizmo.xGizmo,
      scaleGizmo.yGizmo,
      scaleGizmo.zGizmo,
      scaleGizmo.uniformScaleGizmo,
    ]) {
      axis.sensitivity = 2;
    }
  }

  let preservation: { mesh: AbstractMesh; bottom: number } | null = null;
  const keepBottom = () => {
    if (!preservation) return;
    const { mesh, bottom } = preservation;
    refreshMeshWorldBounds(mesh);
    const change = bottom - getWorldBoundsInfo(mesh).minY;
    if (!Number.isFinite(change) || Math.abs(change) < 1e-6) return;
    handle.position.y += change;
    refreshMeshWorldBounds(mesh);
  };
  gestures.bindGizmo(owner, handle, manager, {
    start: (kind) => {
      scene.activeCamera?.detachControl();
      if (kind === 'scale') {
        const mesh = obstacles.resolveBuildingObstacleMesh(owner) ?? owner;
        refreshMeshWorldBounds(mesh);
        preservation = { mesh, bottom: getWorldBoundsInfo(mesh).minY };
      }
    },
    scale: () => {
      if (obstacles.isCylinderObstacleOwner(owner)) owner.scaling.z = owner.scaling.x;
      editing.enforceUniformScaleOwner(owner);
      keepBottom();
    },
    finishScale: () => {
      keepBottom();
      obstacles.enforceCylinderUniformDiameter(owner);
      editing.enforceUniformScaleOwner(owner);
    },
    end: () => {
      preservation = null;
      if (canvas) scene.activeCamera?.attachControl(canvas, true);
    },
  });
  return { owner, clearSelection: false };
}
