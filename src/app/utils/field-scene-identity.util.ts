import type { FieldCategory, FieldDomainState, FieldRow } from '../models/field-domain.model';

const fieldKeys = {
  obstacle: 'obstacles',
  existingBs: 'existingBs',
  intelligentPanel: 'intelligentPanels',
  candidateBs: 'candidateBs',
  candidateRis: 'candidateRis',
  ue: 'ueList',
  zone: 'zones',
  observe: 'observes',
} as const satisfies Record<FieldCategory, keyof FieldDomainState>;

export function* fieldRows(state: FieldDomainState): IterableIterator<FieldRow> {
  for (const key of Object.values(fieldKeys)) yield* state[key];
}

export function findFieldRow(
  state: FieldDomainState,
  rowId: string,
  category?: FieldCategory,
): FieldRow | undefined {
  if (category) return state[fieldKeys[category]].find((row) => row.id === rowId);
  for (const row of fieldRows(state)) {
    if (row.id === rowId) return row;
  }
  return undefined;
}

export function fieldRowForSceneNode(
  state: FieldDomainState,
  nodeId: number,
  metadataRowId?: string,
): FieldRow | undefined {
  let meshMatch: FieldRow | undefined;
  let legacyMatch: FieldRow | undefined;
  for (const row of fieldRows(state)) {
    if (row.ownerMeshId === nodeId) return row;
    if (row.meshId === nodeId) meshMatch = row;
    if (row.id === metadataRowId && row.ownerMeshId == null && row.meshId == null) legacyMatch = row;
  }
  return meshMatch ?? legacyMatch;
}
