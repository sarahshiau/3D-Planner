import type { Mesh } from '@babylonjs/core';
import { getExistingBsFieldDefaults } from '../../../models/existing-bs-defaults.helper';
import type {
  CandidateBsFieldRow,
  CandidateRisFieldRow,
  ExistingBsFieldRow,
  FieldDomainState,
  FieldRow,
  IntelligentPanelFieldRow,
  UeFieldRow,
} from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import {
  applyFieldScenePose,
  fieldScenePosePatch,
  moveOwnerOriginToModelBottom,
  readFieldScenePose,
} from '../scene/field-scene-pose';

type GlbRadioRow =
  | CandidateBsFieldRow
  | CandidateRisFieldRow
  | ExistingBsFieldRow
  | IntelligentPanelFieldRow
  | UeFieldRow;

export function isGlbRadioRow(row: FieldRow): row is GlbRadioRow {
  return (
    row.category === 'ue' ||
    row.category === 'existingBs' ||
    row.category === 'candidateBs' ||
    row.category === 'candidateRis' ||
    row.category === 'intelligentPanel'
  );
}

function visibleRadioMeshes(owner: Mesh) {
  return owner.getChildMeshes(false).filter((mesh) => mesh.isVisible && mesh.getTotalVertices() > 0);
}

export class GlbRadioSync {
  private committingOwner: Mesh | null = null;

  constructor(private readonly field: FieldDomainStoreService) {}

  addUe(owner: Mesh, surfaceY: number): UeFieldRow {
    return this.field.addUe({ ...this.placement(owner, surfaceY), type: 'phone', objectName: 'phone' });
  }

  addExistingBs(owner: Mesh, surfaceY: number, band: string | undefined): ExistingBsFieldRow {
    return this.field.addExistingBs({
      ...getExistingBsFieldDefaults(null, band),
      ...this.placement(owner, surfaceY),
      antennaName: 'antenna',
    });
  }

  addCandidateBs(owner: Mesh, surfaceY: number): CandidateBsFieldRow {
    return this.field.addCandidateBs({ ...this.placement(owner, surfaceY), objectName: 'antenna_placeable' });
  }

  addCandidateRis(owner: Mesh, surfaceY: number): CandidateRisFieldRow {
    return this.field.addCandidateRis({ ...this.placement(owner, surfaceY), objectName: 'ris_placeable' });
  }

  addExistingRis(owner: Mesh, panel: Mesh, surfaceY: number): IntelligentPanelFieldRow {
    const placement = this.placement(owner, surfaceY);
    const { x, y, z } = placement;
    return this.field.addIntelligentPanel({
      ...placement,
      position: { x, y, z },
      objectName: 'ris_panel',
      installHorizontalAngle: 0,
      installVerticalAngle: 0,
      meshId: panel.uniqueId,
    });
  }

  private placement(owner: Mesh, surfaceY: number) {
    const meshes = visibleRadioMeshes(owner);
    moveOwnerOriginToModelBottom(owner, meshes);
    owner.position.y = surfaceY;
    return {
      ...readFieldScenePose(owner),
      ownerMeshId: owner.uniqueId,
      meshId: meshes[0]?.uniqueId,
    };
  }

  duplicate(row: GlbRadioRow, owner: Mesh): GlbRadioRow {
    const { x, y, z } = readFieldScenePose(owner);
    const identity = { ownerMeshId: owner.uniqueId, meshId: visibleRadioMeshes(owner)[0]?.uniqueId };
    const position = { x, y, z };
    switch (row.category) {
      case 'ue':
        return this.field.duplicateUe(row, position, identity);
      case 'existingBs':
        return this.field.duplicateExistingBs(row, { ...position, ...identity });
      case 'candidateBs':
        return this.field.duplicateCandidateBs(row, position, identity);
      case 'candidateRis':
        return this.field.duplicateCandidateRis(row, position, identity);
      case 'intelligentPanel':
        return this.field.duplicateIntelligentPanel(row, position, identity);
    }
  }

  project(
    state: FieldDomainState,
    findOwner: (row: GlbRadioRow) => Mesh | null,
    activeOwner: Mesh | null,
  ): void {
    for (const rows of [
      state.ueList,
      state.existingBs,
      state.candidateBs,
      state.intelligentPanels,
      state.candidateRis,
    ]) {
      for (const row of rows) {
        const owner = findOwner(row);
        if (owner && owner !== activeOwner && owner !== this.committingOwner) applyFieldScenePose(owner, row);
      }
    }
  }

  commit(row: GlbRadioRow, owner: Mesh): void {
    if (this.committingOwner) return;
    const patch = fieldScenePosePatch(row, owner);
    if (!patch) return;
    this.committingOwner = owner;
    try {
      this.field.updateRadioPose(row, patch);
    } finally {
      this.committingOwner = null;
    }
  }
}
