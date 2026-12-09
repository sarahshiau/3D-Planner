import type { GeneratedSceneAssets } from '../../../services/map-preview.service';

/** Keep generated map meshes usable by pick, history, export and propagation. */
export function prepareGisCommittedMap({
  ground,
  buildingsRoot,
}: Pick<GeneratedSceneAssets, 'ground' | 'buildingsRoot'>): void {
  ground.isPickable = true;
  ground.metadata = { ...ground.metadata, type: 'ground', stageBase: 'committed' };
  for (const mesh of buildingsRoot.getChildMeshes()) {
    mesh.isPickable = true;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      if (material && typeof material.backFaceCulling === 'boolean') {
        material.backFaceCulling = false;
      }
    }
    const original = mesh.metadata ?? {};
    mesh.metadata = {
      ...original,
      originalType: original.type ?? null,
      type: 'building',
      height: original.height ?? original.osmHeight ?? original.buildingHeight ?? original.h ?? null,
      attenuationDB: typeof original.attenuationDB === 'number' ? original.attenuationDB : 0,
      stageBase: original.stageBase ?? 'committed',
    };
  }
  ground.computeWorldMatrix(true);
}
