import { Mesh, Vector3 } from '@babylonjs/core';
import type { Subscription } from 'rxjs';
import type { FieldDomainState, FieldRow, ObstacleFieldRow } from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import { sceneToFieldPosition } from '../../../utils/field-coordinate.util';
import { fieldRows, findFieldRow, fieldRowForSceneNode } from '../../../utils/field-scene-identity.util';
import { obstacleSettingsPatch, type ObstacleSettingsChange } from '../field/obstacle-settings';
import type { GlbObjectInteraction } from './glb-object-interaction';
import { GlbObstacleSync, isGlbSyncedObstacle } from './glb-obstacle-sync';
import { GlbRadioSync, isGlbRadioRow } from './glb-radio-sync';
import { GlbRegionSync } from './glb-region-sync';
import type { GlbSceneRuntime } from './glb-scene-runtime';

export function bindGlbOwnerToFieldRow(owner: Mesh, row: FieldRow): void {
  owner.metadata = { ...owner.metadata, rowId: row.id, fieldCategory: row.category };
  for (const child of owner.getDescendants(false)) {
    child.metadata = { ...child.metadata, glbmapOwnerId: owner.uniqueId, rowId: row.id };
  }
}

export class GlbFieldSceneSync {
  readonly obstacles: GlbObstacleSync;
  readonly radio: GlbRadioSync;
  readonly regions: GlbRegionSync;
  private subscription?: Subscription;
  private projecting = false;

  constructor(
    private readonly runtime: GlbSceneRuntime,
    private readonly field: FieldDomainStoreService,
    private readonly interaction: GlbObjectInteraction,
    private readonly beforeDispose: (owner: Mesh) => void,
  ) {
    this.obstacles = new GlbObstacleSync(field);
    this.radio = new GlbRadioSync(field);
    this.regions = new GlbRegionSync(field);
  }

  private get scene() {
    return this.runtime.scene;
  }

  close(): void {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
  }

  connect(isEditMode: () => boolean): void {
    this.close();
    this.subscription = this.field.state$.subscribe((state) => {
      if (!this.scene || !isEditMode()) {
        return;
      }
      this.project(state);
    });
  }

  project(state: FieldDomainState): void {
    this.projecting = true;
    try {
      this.reconcileRemovedSceneObjects(state);
      const activeOwner = this.interaction.activeOwner;
      this.obstacles.project(state.obstacles, (row) => this.findSceneOwner(row), activeOwner);
      this.radio.project(state, (row) => this.findSceneOwner(row), activeOwner);
      this.regions.projectZones(state.zones, (row) => this.findSceneOwner(row), activeOwner);
      this.regions.projectObserves(state, (row) => this.findSceneOwner(row), activeOwner);
    } finally {
      this.projecting = false;
    }
  }

  findSceneOwnerByRowId(rowId: string): Mesh | null {
    const row = findFieldRow(this.field.snapshot, rowId);
    return row ? this.findSceneOwner(row) : null;
  }

  fieldRowForOwner(owner: Mesh): FieldRow | undefined {
    return fieldRowForSceneNode(this.field.snapshot, owner.uniqueId, owner.metadata?.rowId);
  }

  private findSceneOwner(row: FieldRow): Mesh | null {
    if (!this.scene) return null;

    const owner = row.ownerMeshId != null ? this.scene.getMeshByUniqueId(row.ownerMeshId) : null;
    if (owner instanceof Mesh && !owner.isDisposed()) return owner;

    const mesh = row.meshId != null ? this.scene.getMeshByUniqueId(row.meshId) : null;
    return (
      this.interaction.resolveOwner(mesh) ??
      this.collectFieldLinkedOwners().find((candidate) => this.fieldRowForOwner(candidate)?.id === row.id) ??
      null
    );
  }

  /** 收集場域連結的可編輯 owner（去重）。 */
  private collectFieldLinkedOwners(): Mesh[] {
    if (!this.scene) {
      return [];
    }

    const owners: Mesh[] = [];
    const seenOwnerIds = new Set<number>();
    for (const mesh of this.scene.meshes) {
      const owner = this.interaction.resolveOwner(mesh);
      if (!owner || owner.isDisposed() || owner.metadata?.glbmapBase) {
        continue;
      }
      if (seenOwnerIds.has(owner.uniqueId)) {
        continue;
      }
      seenOwnerIds.add(owner.uniqueId);
      owners.push(owner);
    }
    return owners;
  }

  /** 場域設定表單刪除列時，移除畫面上對應的 3D 物件。 */
  private reconcileRemovedSceneObjects(state: FieldDomainState): void {
    if (!this.scene) {
      return;
    }

    const activeRowIds = new Set(Array.from(fieldRows(state), (row) => row.id));
    for (const owner of this.collectFieldLinkedOwners()) {
      const rowId = owner.metadata?.rowId;
      if (!rowId || activeRowIds.has(rowId)) {
        continue;
      }
      this.disposeSceneObjectOwner(owner);
    }
  }

  private disposeSceneObjectOwner(owner: Mesh): void {
    if (!owner || owner.isDisposed() || owner.metadata?.glbmapBase) {
      return;
    }

    this.beforeDispose(owner);
    this.interaction.release(owner);
    owner.dispose(false, false);
  }

  duplicateOwner(owner: Mesh): Mesh | null {
    const source = this.interaction.resolveOwner(owner) ?? owner;
    const clonedOwner = source.clone(`${source.name}_copy`, source.parent, false);
    if (!clonedOwner) return null;

    clonedOwner.position = source.position.add(new Vector3(1, 0, 1));
    clonedOwner.metadata = {
      ...(source.metadata ?? {}),
      rowId: null,
      glbmapOwnerId: clonedOwner.uniqueId,
      label: `${source.metadata?.label ?? '物件'} 複製`,
    };
    for (const node of clonedOwner.getDescendants(false)) {
      node.metadata = { ...(node.metadata ?? {}), rowId: null, glbmapOwnerId: clonedOwner.uniqueId };
    }

    this.duplicateFieldRowForOwner(source, clonedOwner);
    return clonedOwner;
  }

  private duplicateFieldRowForOwner(source: Mesh, clone: Mesh): void {
    const row = this.fieldRowForOwner(source);
    if (!row) return;
    if (row.category === 'obstacle' && isGlbSyncedObstacle(row)) {
      const copy = this.obstacles.duplicate(row, clone);
      if (copy) bindGlbOwnerToFieldRow(clone, copy);
      return;
    }
    if (isGlbRadioRow(row)) {
      bindGlbOwnerToFieldRow(clone, this.radio.duplicate(row, clone));
      return;
    }
    if (row.category === 'zone') {
      bindGlbOwnerToFieldRow(clone, this.regions.duplicateZone(row, clone));
      return;
    }
    if (row.category === 'observe') {
      bindGlbOwnerToFieldRow(clone, this.regions.duplicateObserve(row, clone));
      return;
    }

    const position = sceneToFieldPosition(clone.position);
    const { x, y, z } = position;
    const identity = { x, y, ownerMeshId: clone.uniqueId, meshId: clone.getChildMeshes(false)[0]?.uniqueId };
    const { id, seq, category, ...data } = structuredClone(row);
    bindGlbOwnerToFieldRow(clone, this.field.addObstacle({ ...data, ...identity, startHeight: z, position }));
  }

  deleteOwner(owner: Mesh): void {
    const target = this.interaction.resolveOwner(owner) ?? owner;
    const row = this.fieldRowForOwner(target);
    if (row) this.field.removeFieldRow(row);
    this.disposeSceneObjectOwner(target);
  }

  commitOwner(owner: Mesh, includeDimensions = false): void {
    if (this.projecting) return;
    const row = this.fieldRowForOwner(owner);
    if (!row) return;
    if (row.category === 'obstacle' && isGlbSyncedObstacle(row)) {
      this.obstacles.commit(row, owner, includeDimensions);
      return;
    }
    if (isGlbRadioRow(row)) {
      this.radio.commit(row, owner);
      return;
    }
    if (row.category === 'zone') {
      this.regions.commitZone(row, owner, includeDimensions);
      return;
    }
    if (row.category === 'observe') {
      this.regions.commitObserve(row, owner, includeDimensions);
      return;
    }

    const { x, y, z } = sceneToFieldPosition(owner.position);
    const position = { x, y, z };
    const { id, category } = row;
    const angle = owner.rotation.y;
    const store = this.field;
    switch (category) {
      case 'obstacle':
        store.updateObstacle(id, {
          x,
          y,
          startHeight: z,
          angle,
          position,
          sizeX: owner.scaling.x,
          sizeY: owner.scaling.y,
          sizeZ: owner.scaling.z,
          rotationX: owner.rotation.x,
          rotationY: owner.rotation.y,
          rotationZ: owner.rotation.z,
        });
        break;
    }
  }

  updateObstacle(row: ObstacleFieldRow, patch: Partial<ObstacleFieldRow>): void {
    if (isGlbSyncedObstacle(row)) this.obstacles.update(row, patch);
    else this.field.updateObstacle(row.id, patch);
  }

  applyObstacleSettings(payload: ObstacleSettingsChange): void {
    const row = this.field.snapshot.obstacles.find((item) => item.id === payload.rowId);
    if (row && isGlbSyncedObstacle(row)) {
      this.obstacles.update(row, obstacleSettingsPatch(row, payload));
    } else if (row) {
      this.field.updateObstacle(row.id, {
        material: payload.materialName,
        height: payload.height,
        length: payload.length,
        width: payload.width,
        startHeight: payload.startHeight,
      });
    }
  }
}
