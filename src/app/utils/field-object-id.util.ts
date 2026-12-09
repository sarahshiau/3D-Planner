/** 場域物件列 ID：物件名稱_三位數序號，例如 tree_001、antenna_001 */

export const FIELD_OBJECT_ID_PATTERN = /^([a-z0-9]+(?:_[a-z0-9]+)*)_(\d{3,})$/;

export function sanitizeFieldObjectName(value: string): string {
  const normalized = String(value ?? '').trim().toLowerCase();
  const cleaned = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'object';
}

export function formatFieldObjectId(objectName: string, sequence: number): string {
  const name = sanitizeFieldObjectName(objectName);
  const paddedSeq = String(Math.max(1, sequence)).padStart(3, '0');
  return `${name}_${paddedSeq}`;
}

export function isNameBasedFieldRowId(rowId: string | null | undefined): boolean {
  return typeof rowId === 'string' && FIELD_OBJECT_ID_PATTERN.test(rowId);
}

/** 由既有列 ID 還原「物件名稱」前綴（不含 _001） */
export function fieldObjectNameFromRowId(rowId: string): string | null {
  if (!isNameBasedFieldRowId(rowId)) {
    return null;
  }
  return rowId.slice(0, rowId.lastIndexOf('_'));
}

export function fieldRowIdHasObjectPrefix(rowId: string, prefixes: string[]): boolean {
  const base = fieldObjectNameFromRowId(rowId);
  if (!base) {
    return false;
  }
  return prefixes.some((prefix) => base === sanitizeFieldObjectName(prefix));
}

/** 舊版 obs_1 / bs_2 等格式（向後相容） */
export function isLegacyCategoryFieldRowId(rowId: string, legacyPrefix: string): boolean {
  return rowId.startsWith(`${legacyPrefix}_`);
}
