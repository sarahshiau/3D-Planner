import type { CandidateRisFieldRow, IntelligentPanelFieldRow } from '../models/field-domain.model';
type PanelRow = IntelligentPanelFieldRow | CandidateRisFieldRow;

/** v2 `risList`（`defaultRis` / `candidateRis`） */
export type StoreTaskRisListPayload = {
  defaultRis: SerializedRisRow[];
  candidateRis: SerializedRisRow[];
};

/** v2 `risList.defaultRis[]` item (yaml: risId, profileId, floorId, position). */
export interface SerializedRisRow {
  id: number;
  risId: number;
  floorId: number;
  position: [number, number, number];
  profileId: number;
  insHorizontal: number;
  insVertical: number;
}

/** 將 HTTP 回應統一成陣列（支援 `{ data: [] }` 等包裝）。 */
export function unwrapApiListResponse(res: unknown): unknown[] {
  if (Array.isArray(res)) {
    return res;
  }
  if (!res || typeof res !== 'object') {
    return [];
  }
  const record = res as Record<string, unknown>;
  for (const key of ['data', 'result', 'rows', 'list', 'items']) {
    const candidate = record[key];
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }
  return [];
}

function finitePositiveId(value: unknown): number | null {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/** 儲存前補齊列上缺的 lib ris / profile（不覆寫既有有效值）。 */
export function enrichIntelligentPanelRowForStoreTask<T extends PanelRow>(
  row: T,
  libraryDefaults?: { risId: number; profileId: number } | null
): T {
  const risId =
    finitePositiveId(row.risID ?? row.risId) ?? libraryDefaults?.risId ?? null;
  const profileId =
    finitePositiveId(row.profileID ?? row.profileId) ?? libraryDefaults?.profileId ?? null;
  const insHorizontal = row.insHorizontal ?? row.installHorizontalAngle ?? row.angle ?? 0;
  const insVertical = row.insVertical ?? row.installVerticalAngle ??
    (row.category === 'candidateRis' && row.installation === 'Ceiling' ? 90 : 0);

  return {
    ...row,
    risID: risId,
    risId,
    profileID: profileId,
    profileId,
    insHorizontal,
    installHorizontalAngle: insHorizontal,
    insVertical,
    installVerticalAngle: insVertical,
  };
}

/** 由場域列組裝 storeTask `risList`（與 BS `buildStoreTaskBsListV2` 對齊）。 */
export function buildStoreTaskRisListV2(
  defaultRows: IntelligentPanelFieldRow[] = [],
  candidateRows: PanelRow[] = [],
  libraryDefaults?: { risId: number; profileId: number } | null
): StoreTaskRisListPayload {
  const serializer = new RisSerializerBuilder();
  const enrichedDefaults = defaultRows.map((row) =>
    enrichIntelligentPanelRowForStoreTask(row, libraryDefaults)
  );
  const enrichedCandidates = candidateRows.map((row) =>
    enrichIntelligentPanelRowForStoreTask(row, libraryDefaults)
  );
  return {
    defaultRis: serializer.serialize(enrichedDefaults),
    candidateRis: serializer.serialize(enrichedCandidates),
  };
}

export class RisSerializerBuilder {
  serialize(rows: PanelRow[] = []): SerializedRisRow[] {
    return rows
      .map((row) => this.serializeOne(row))
      .filter((row): row is SerializedRisRow => row !== null);
  }

  private serializeOne(row: PanelRow): SerializedRisRow | null {
    const risID = this.asNum(row.risID ?? row.risId);
    const profileID = this.asNum(row.profileID ?? row.profileId);
    const insHorizontal = this.asNum(row.insHorizontal ?? row.installHorizontalAngle ?? 0);
    const insVertical = this.asNum(row.insVertical ?? row.installVerticalAngle ?? 0);

    if (insVertical === null || insVertical < -90 || insVertical > 90) {
      throw new Error('RIS ' + row.seq + ' 安裝垂直角須介於 −90° 與 90° 之間');
    }
    const x = this.asNum(row.position?.x ?? row.x);
    const y = this.asNum(row.position?.y ?? row.y);
    const z = this.asNum(row.position?.z ?? row.z);

    if (
      risID === null ||
      risID <= 0 ||
      profileID === null ||
      profileID <= 0 ||
      insHorizontal === null ||
      insVertical === null ||
      x === null ||
      y === null ||
      z === null
    ) {
      console.warn('[RisSerializer][skip-row-missing-required-field]', {
        rowId: row.id,
        missing: {
          risID: risID === null,
          profileID: profileID === null,
          insHorizontal: insHorizontal === null,
          insVertical: insVertical === null,
          positionX: x === null,
          positionY: y === null,
          positionZ: z === null,
        },
      });
      return null;
    }

    return {
      id: row.category === 'candidateRis' ? row.candidateId ?? row.seq : row.entityId ?? row.seq,
      risId: risID,
      floorId: 1,
      position: [x, y, z],
      profileId: profileID,
      insHorizontal,
      insVertical,
    };
  }

  private asNum(value: unknown): number | null {
    const num = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(num) ? num : null;
  }
}
