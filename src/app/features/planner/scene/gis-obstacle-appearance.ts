import { AbstractMesh, Color3, StandardMaterial, type TransformNode } from '@babylonjs/core';

import { normalizeObstacleColorHex } from '../../../utils/obstacle-material.util';

export function color3FromRegionColor(color: unknown, fallback = '#8c8c8c'): Color3 {
  try {
    return Color3.FromHexString(normalizeObstacleColorHex(color, fallback));
  } catch {
    return Color3.FromHexString(normalizeObstacleColorHex(fallback, '#8c8c8c'));
  }
}

function paintableMaterial(mesh: AbstractMesh): StandardMaterial | null {
  const scene = mesh.getScene();
  const current = mesh.material;
  if (current instanceof StandardMaterial && current !== scene.defaultMaterial) {
    if (!scene.meshes.some((other) => other !== mesh && other.material === current)) return current;
    const clone = current.clone(`obstacle_color_${mesh.uniqueId}`);
    if (clone) mesh.material = clone;
    return clone;
  }
  // Preserve imported GLB, PBR and multi-material surfaces.
  if (current && current !== scene.defaultMaterial) return null;
  const created = new StandardMaterial(`obstacle_color_${mesh.uniqueId}`, scene);
  created.backFaceCulling = false;
  mesh.material = created;
  return created;
}

export function applyObstacleColorToScene(target: TransformNode | null | undefined, color: unknown): void {
  if (!target) return;
  const nextColor = color3FromRegionColor(color, '#73805c');
  const children = target.getChildMeshes(false);
  const meshes = target instanceof AbstractMesh ? [target, ...children] : children;
  for (const mesh of meshes) {
    if (mesh.isDisposed() || !mesh.isVisible) continue;
    const material = paintableMaterial(mesh);
    if (!material) continue;
    material.diffuseColor = nextColor.clone();
    material.emissiveColor = nextColor.scale(0.18);
    material.specularColor = Color3.Black();
  }
}
