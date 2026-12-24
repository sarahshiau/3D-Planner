import { TransformNode, type AbstractMesh, type Node, type Scene, type Vector3 } from '@babylonjs/core';
import type { FieldCategory, FieldRow, ObstacleFieldRow } from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import {
  fieldRowIdHasObjectPrefix,
  formatFieldObjectId,
  isLegacyCategoryFieldRowId,
  isNameBasedFieldRowId,
} from '../../../utils/field-object-id.util';
import { findFieldRow } from '../../../utils/field-scene-identity.util';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';
import { readCandidatePoolRows } from '../project/gis-project-history';
import type { ObjectCardSelectPayload } from '../result/result-sidebar-cards';
import { readGisHistoryLocation } from './gis-history-scene';
import type { GisObstacleScene } from './gis-obstacle-scene';
import { existingBsObjectName } from './gis-scene-editing';
import type { GisSceneObjects, SceneObjectRegistryEntry } from './gis-scene-objects';

export type ContextMenuKind =
  | 'obstacle'
  | 'existingBs'
  | 'candidateBs'
  | 'ris'
  | 'candidateRis'
  | 'ue'
  | 'observe'
  | 'zone';

export type ContextMenuResolvedTarget = {
  rowId: string | null;
  kind: ContextMenuKind | null;
  seq: number | null;
  displayId: string;
  isBuildingObstacle: boolean;
  row: FieldRow | null;
};

type ReadResultPosition = (position: unknown) => { x: number; y: number; world: Vector3 };

export class GisSceneTargets {
  constructor(
    private readonly field: FieldDomainStoreService,
    private readonly objects: GisSceneObjects,
    private readonly scene: () => Scene | null,
    private readonly historyCoordinates: {
      gpsAnchor(): GpsAnchor | null;
      obstacles: Pick<GisObstacleScene, 'floorRowToSceneWorld' | 'sceneWorldToFloorLocalRow'>;
    },
  ) {}

  existingStation(rowId: string | null) {
    return this.field.snapshot.existingBs.find((row) => row.id === rowId);
  }

  stationForAntennaSettings(rowId: string | null) {
    return this.existingStation(rowId) ?? this.field.snapshot.candidateBs.find((row) => row.id === rowId);
  }

  stationTargets(ids: readonly string[]) {
    return ids.map((id) => ({ id, owner: this.forFieldCard('existingBs', id) }));
  }

  risForSettings(rowId: string | null) {
    const { intelligentPanels, candidateRis } = this.field.snapshot;
    return intelligentPanels.find((row) => row.id === rowId) ?? candidateRis.find((row) => row.id === rowId);
  }

  obstacleForSettings(target: ContextMenuResolvedTarget) {
    return target.row?.category === 'obstacle'
      ? target.row
      : this.field.snapshot.obstacles.find((row) => row.id === target.rowId);
  }

  forFieldCard(category: FieldCategory, rowId: string): TransformNode | null {
    const row = findFieldRow(this.field.snapshot, rowId, category);
    const scene = this.scene();
    const target =
      (row && this.objects.findFieldTarget(scene, row)) ?? this.objects.findByMetadata(scene, rowId);
    return target ? (this.objects.resolveOwner(scene, target) ?? target) : null;
  }

  forHeatmapHover(mesh: AbstractMesh): TransformNode | null {
    return this.objects.resolveOwner(this.scene(), mesh) ?? this.findOwnerByMetadata(mesh, 6);
  }

  forResultCard(
    payload: Omit<ObjectCardSelectPayload, 'backendId'> & { backendId: number | string | null },
    input: any,
  ): TransformNode | null {
    if (payload.objectKind !== 'bs' && payload.objectKind !== 'ris') return null;
    const candidate = payload.sourceType === 'candidate';
    const state = this.field.snapshot;
    const isRis = payload.objectKind === 'ris';
    const position: ReadResultPosition = (raw) =>
      readGisHistoryLocation(raw, this.historyCoordinates.gpsAnchor(), this.historyCoordinates.obstacles);
    const defaults = isRis ? state.intelligentPanels : state.existingBs;
    const candidates = isRis ? state.candidateRis : state.candidateBs;
    const category = isRis
      ? candidate
        ? 'candidateRis'
        : 'intelligentPanel'
      : candidate
        ? 'candidateBs'
        : 'existingBs';
    if (payload.rowId) {
      const owner = this.forFieldCard(category, payload.rowId);
      if (owner) return owner;
    }

    const direct = this.ownerForRow([...defaults, ...candidates].find((row) => row.id === payload.backendId));
    if (direct) return direct;

    const rows = candidate ? candidates : defaults;
    const list = isRis
      ? this.resultRows(candidate ? input?.risList?.candidateRis : input?.risList?.defaultRis)
      : candidate
        ? [
            ...readCandidatePoolRows(input?.bsList?.candidateBs),
            ...readCandidatePoolRows(input?.apList?.candidateAp),
          ]
        : [...this.resultRows(input?.bsList?.defaultBs), ...this.resultRows(input?.apList?.defaultAp)];
    if (isRis) {
      const byPosition = this.resultRisOwner(rows, payload.rawPosition, position);
      if (byPosition) return byPosition;
      if (payload.rowIndex != null) {
        const entry = list[Number(payload.rowIndex)];
        const byIndex = this.resultRisOwner(rows, entry?.position ?? entry, position);
        if (byIndex) return byIndex;
      }
    }

    if (payload.backendId == null || !input) return null;
    const hit = list.find((row) => {
      const id = isRis
        ? (row?.risId ?? row?.risID ?? row?.modelId ?? row?.id ?? row?.ID)
        : (row?.id ?? row?.ID);
      return Number(id) === Number(payload.backendId);
    });
    const raw = hit?.position ?? (candidate ? hit : null);
    return raw ? this.ownerForRow(this.rowNear(rows, position(raw), 0.6)) : null;
  }

  private resultRows(raw: unknown): any[] {
    return Array.isArray(raw) ? raw : [];
  }

  private resultRisOwner(
    rows: readonly FieldRow[],
    raw: unknown,
    position: ReadResultPosition,
  ): TransformNode | null {
    if (raw == null) return null;
    const coordinates = position(raw);
    if (!Number.isFinite(coordinates.x) || !Number.isFinite(coordinates.y)) return null;
    return (
      this.ownerForRow(this.rowNear(rows, coordinates, 1.5)) ??
      this.objects.findOwnerNear(this.scene(), coordinates.world, ['ris', 'ris_placeable'])
    );
  }

  private rowNear(
    rows: readonly FieldRow[],
    position: { x: number; y: number },
    tolerance: number,
  ): FieldRow | undefined {
    return rows.find(
      (row) =>
        Math.abs((Number(row.x) || 0) - position.x) < tolerance &&
        Math.abs((Number(row.y) || 0) - position.y) < tolerance,
    );
  }

  private ownerForRow(row: FieldRow | undefined): TransformNode | null {
    if (!row) return null;
    const scene = this.scene();
    const target = this.objects.findFieldTarget(scene, row);
    return target ? (this.objects.resolveOwner(scene, target) ?? target) : null;
  }

  resolve(activeOwner: TransformNode | null, picked: AbstractMesh | null): ContextMenuResolvedTarget {
    const owner =
      activeOwner && this.hasObjectMetadata(activeOwner)
        ? activeOwner
        : (this.findOwnerByMetadata(picked, 5) ?? activeOwner);
    if (!owner) {
      return {
        rowId: null,
        kind: null,
        seq: null,
        displayId: '未選取物件',
        isBuildingObstacle: false,
        row: null,
      };
    }

    const meta = owner.metadata ?? {};
    const entry = this.objects.getByTarget(owner);
    const baseRowId = meta.fieldRowId ?? entry?.rowId ?? null;
    const state = this.field.snapshot;
    const primaryKind = this.primaryKind(meta, baseRowId);
    const kind =
      primaryKind ?? this.inferContextMenuKindFallback(meta, baseRowId, entry, owner.name, picked?.name);
    let row: FieldRow | null = null;
    let isBuildingObstacle = false;
    switch (kind) {
      case 'obstacle': {
        const obstacle = this.resolveObstacleRow(owner);
        row = obstacle?.row ?? null;
        isBuildingObstacle = obstacle?.isBuildingObstacle ?? false;
        break;
      }
      case 'existingBs':
        if (primaryKind) row = this.findOwnedRow(state.existingBs, baseRowId, owner);
        break;
      case 'candidateBs':
        if (primaryKind) row = this.findOwnedRow(state.candidateBs, baseRowId, owner);
        break;
      case 'ris':
        if (primaryKind) row = this.findOwnedRow(state.intelligentPanels, baseRowId, owner);
        break;
      case 'candidateRis':
        if (primaryKind) row = this.findOwnedRow(state.candidateRis, baseRowId, owner);
        break;
      case 'zone':
        row = this.findOwnedRow(state.zones, baseRowId, owner);
        break;
      case 'observe':
        row = this.findOwnedRow(state.observes, baseRowId, owner);
        break;
    }
    const rowId = row?.id ?? baseRowId;
    const seq = typeof row?.seq === 'number' ? row.seq : typeof meta.seq === 'number' ? meta.seq : null;
    return {
      rowId,
      kind,
      seq,
      row,
      isBuildingObstacle,
      displayId: this.friendlyContextDisplayId(kind, rowId, seq, entry?.itemId, row),
    };
  }

  findOwnerByMetadata(start: TransformNode | null | undefined, maxDepth: number): TransformNode | null {
    let node: Node | null = start ?? null;
    for (let depth = 0; node && depth < maxDepth; depth++, node = node.parent) {
      if (node instanceof TransformNode && this.hasObjectMetadata(node)) {
        return this.objects.resolveOwner(this.scene(), node) ?? node;
      }
    }
    return null;
  }

  private hasObjectMetadata(node: TransformNode): boolean {
    const meta = node.metadata ?? {};
    return !!(
      meta.type ||
      meta.category ||
      meta.fieldRowId ||
      (meta.itemId != null && String(meta.itemId).trim())
    );
  }

  private findOwnedRow(
    rows: readonly FieldRow[],
    rowId: string | null,
    owner: TransformNode,
  ): FieldRow | null {
    return (
      (typeof rowId === 'string' ? rows.find((row) => row.id === rowId) : undefined) ??
      rows.find((row) => row.meshId === owner.uniqueId || row.ownerMeshId === owner.uniqueId) ??
      null
    );
  }

  private primaryKind(meta: TransformNode['metadata'], rowId: string | null): ContextMenuKind | null {
    const { type, category } = meta;
    const hasObstacleId =
      typeof rowId === 'string' &&
      (isLegacyCategoryFieldRowId(rowId, 'obs') ||
        (isNameBasedFieldRowId(rowId) &&
          fieldRowIdHasObjectPrefix(rowId, [
            'tree',
            'box',
            'sphere',
            'cylinder',
            'obstacle',
            'landscape',
            'building',
          ])) ||
        rowId.startsWith('obstacle_') ||
        rowId.startsWith('landscape_'));
    if (
      type === 'obstacle' ||
      type === 'landscape' ||
      type === 'building' ||
      meta.osmId != null ||
      meta.tags?.building != null ||
      category === 'obstacle' ||
      category === 'landscape' ||
      hasObstacleId
    )
      return 'obstacle';
    if (type === 'antenna_placeable' || type === 'candidateBs' || category === 'candidateBs')
      return 'candidateBs';
    if (type === 'antenna' || type === 'existingBs') return 'existingBs';
    if (type === 'ris_placeable' || type === 'candidateRis' || category === 'candidateRis')
      return 'candidateRis';
    if (type === 'ris' || type === 'intelligentPanel') return 'ris';
    if (type === 'terminal' || type === 'ue') return 'ue';
    if (type === 'observeZone' || type === 'observe') return 'observe';
    if (type === 'customZone' || type === 'zone') return 'zone';
    return null;
  }

  /**
   * 當 metadata.type 未命中主鏈時，用 category / itemId / fieldRowId 前綴 / registry entry / mesh 名稱推斷 context menu kind。
   */
  private inferContextMenuKindFallback(
    meta: any,
    rowId: string | null,
    entry: SceneObjectRegistryEntry | null | undefined,
    ownerName: string | null | undefined,
    selectedMeshName: string | null | undefined,
  ): ContextMenuKind | null {
    const cat = meta?.category ?? null;
    if (cat === 'candidateBs') return 'candidateBs';
    if (cat === 'existingBs') return 'existingBs';
    if (cat === 'candidateRis') return 'candidateRis';
    if (cat === 'intelligentPanel') return 'ris';
    if (cat === 'ue') return 'ue';
    if (cat === 'observe') return 'observe';
    if (cat === 'zone' || cat === 'regionalDivision') return 'zone';
    if (cat === 'obstacle' || cat === 'landscape' || cat === 'building') return 'obstacle';

    const itemId = meta?.itemId != null ? String(meta.itemId) : '';
    if (itemId === 'antenna_placeable') return 'candidateBs';
    if (itemId === 'das_antenna') return 'existingBs';
    if (itemId === 'ris_placeable') return 'candidateRis';

    const ridRaw = typeof rowId === 'string' ? rowId : '';
    const rid = ridRaw.toLowerCase();
    if (
      rid.startsWith('bs_') ||
      rid.startsWith('cbs_') ||
      rid.startsWith('ant_') ||
      rid.startsWith('antenna_') ||
      rid.startsWith('candidate_bs_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['antenna', 'antenna_placeable']))
    ) {
      return 'existingBs';
    }
    if (
      rid.startsWith('ris_') ||
      rid.startsWith('cris_') ||
      rid.startsWith('candidate_ris_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['ris', 'ris_panel', 'ris_placeable']))
    ) {
      return 'ris';
    }
    if (
      rid.startsWith('ue_') ||
      rid.startsWith('terminal_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['phone', 'ue', 'terminal']))
    ) {
      return 'ue';
    }
    if (
      rid.startsWith('obs_') ||
      rid.startsWith('obstacle_') ||
      rid.startsWith('tree_') ||
      rid.startsWith('box_') ||
      rid.startsWith('sphere_') ||
      rid.startsWith('landscape_')
    )
      return 'obstacle';
    if (
      rid.startsWith('obv_') ||
      rid.startsWith('observe_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['observe', 'observe_zone']))
    ) {
      return 'observe';
    }
    if (
      rid.startsWith('zone_') ||
      rid.startsWith('rdiv_') ||
      rid.startsWith('region_') ||
      (isNameBasedFieldRowId(rid) && fieldRowIdHasObjectPrefix(rid, ['zone', 'custom_zone']))
    ) {
      return 'zone';
    }

    const ec = entry?.category as string | null | undefined;
    if (ec === 'candidateBs') return 'candidateBs';
    if (ec === 'existingBs') return 'existingBs';
    if (ec === 'candidateRis') return 'candidateRis';
    if (ec === 'intelligentPanel') return 'ris';
    if (ec === 'ue') return 'ue';
    if (ec === 'obstacle' || ec === 'landscape') return 'obstacle';
    if (ec === 'observe') return 'observe';
    if (ec === 'zone' || ec === 'regionalDivision') return 'zone';

    const fromOwner = this.inferContextMenuKindFromMeshName(ownerName);
    if (fromOwner) return fromOwner;
    return this.inferContextMenuKindFromMeshName(selectedMeshName);
  }

  /** 最後手段：由 mesh 名稱推斷 kind（皆轉小寫比對） */
  private inferContextMenuKindFromMeshName(name: string | null | undefined): ContextMenuKind | null {
    if (!name) return null;
    const n = name.toLowerCase();

    if (
      n.includes('ris_panel') ||
      n.includes('ris-') ||
      n.includes('ris_') ||
      n.includes('panel_ris') ||
      n.includes('intelligentpanel')
    ) {
      return 'ris';
    }
    if (
      n.includes('antenna_panel') ||
      n.includes('antenna-') ||
      n.includes('antenna_') ||
      n.includes('bs_panel') ||
      n.includes('bs-') ||
      n.includes('bs_') ||
      n.includes('gnb') ||
      n.includes('existingbs')
    ) {
      return 'existingBs';
    }
    if (n.includes('ue_panel') || n.includes('ue-') || n.includes('ue_') || n.includes('terminal')) {
      return 'ue';
    }
    if (n.includes('obstacle') || n.includes('building') || n.includes('landscape') || n.startsWith('obj_')) {
      return 'obstacle';
    }
    if (
      n.includes('observezone') ||
      n.startsWith('obv_') ||
      n.includes('observe_') ||
      (n.includes('observe') && !n.includes('observer'))
    ) {
      return 'observe';
    }
    if (n.startsWith('rdiv_') || n.includes('region_') || n.includes('customzone') || n.startsWith('zone_')) {
      return 'zone';
    }

    return null;
  }

  private resolveObstacleRow(
    owner: TransformNode | null,
  ): { row: ObstacleFieldRow; isBuildingObstacle: boolean } | null {
    if (!owner) return null;
    const meta = owner.metadata ?? {};
    const rows = this.field.snapshot.obstacles;
    const metadataRow = rows.find((row) => row.id === meta.fieldRowId);
    const registeredId = this.objects.getByTarget(owner)?.rowId;
    const registryRow = metadataRow ? undefined : rows.find((row) => row.id === registeredId);
    const osmId = String(meta.osmId ?? '').trim();
    const osmRow =
      !metadataRow && !registryRow && osmId
        ? rows.find(
            (row) =>
              String(row.id) === osmId ||
              String((row as ObstacleFieldRow & { osmId?: unknown }).osmId ?? '') === osmId ||
              String(row.metadata?.osmId ?? '') === osmId,
          )
        : undefined;
    const row = metadataRow ?? registryRow ?? osmRow;
    if (!row) return null;
    if (!metadataRow) (owner.metadata ??= {}).fieldRowId = row.id;

    if (meta.type === 'building' || meta.osmId != null || meta.tags?.building != null) {
      return {
        row: { ...row, isBuildingObstacle: true, shape: row.shape ?? 'building' },
        isBuildingObstacle: true,
      };
    }
    return {
      row,
      isBuildingObstacle:
        row.isBuildingObstacle === true || String(row.shape ?? '').toLowerCase() === 'building',
    };
  }

  /** 右鍵選單與刪除確認用的物件名稱：基站用 antenna_001，建物用 building_001。 */
  private friendlyContextDisplayId(
    kind: ContextMenuKind | null,
    rowId: string | null,
    seq: number | null,
    itemId: unknown,
    row: FieldRow | null | undefined,
  ): string {
    const obstacle = row?.category === 'obstacle' ? row : null;
    const isBuilding =
      kind === 'obstacle' &&
      (obstacle?.isBuildingObstacle === true ||
        String(obstacle?.shape ?? '').toLowerCase() === 'building' ||
        (typeof rowId === 'string' && /^building_\d{3}$/.test(rowId)));
    if (isBuilding) {
      if (typeof rowId === 'string' && /^building_\d{3}$/.test(rowId)) return rowId;
      if (seq != null) return formatFieldObjectId('building', seq);
    }
    if (kind === 'existingBs') {
      const shape = existingBsObjectName(itemId, row?.category === 'existingBs' ? row : null);
      if (typeof rowId === 'string' && new RegExp(`^${shape}_\\d{3}$`).test(rowId)) return rowId;
      if (seq != null) return formatFieldObjectId(shape, seq);
    }
    if (row?.category === 'candidateBs' && row.pool === 'ap') {
      return 'AP ' + (row.candidateId ?? row.seq);
    }
    if (typeof rowId === 'string' && rowId) return rowId;
    if (
      kind === 'obstacle' &&
      (obstacle?.isBuildingObstacle === true || String(obstacle?.shape ?? '').toLowerCase() === 'building')
    ) {
      return seq != null ? formatFieldObjectId('building', seq) : '建築物';
    }
    return this.buildContextMenuDisplayId(kind, rowId, seq);
  }

  displayName(owner: TransformNode | null): string {
    const obstacle = this.resolveObstacleRow(owner)?.row;
    if (obstacle) {
      const seq = typeof obstacle.seq === 'number' ? obstacle.seq : null;
      const label = this.friendlyContextDisplayId('obstacle', obstacle.id, seq, null, obstacle);
      if (label && label !== '未識別障礙物') return label;
    }

    const rowId =
      String(owner?.metadata?.fieldRowId ?? '').trim() || this.objects.getByTarget(owner)?.rowId || '';
    const entry = rowId ? this.objects.get(rowId) : this.objects.getByTarget(owner);
    const category = entry?.category ?? owner?.metadata?.category ?? null;
    let kind: ContextMenuKind | null = null;
    if (category === 'existingBs' || owner?.metadata?.type === 'antenna') kind = 'existingBs';
    else if (category === 'candidateBs' || owner?.metadata?.type === 'antenna_placeable')
      kind = 'candidateBs';
    else if (
      category === 'obstacle' ||
      owner?.metadata?.type === 'building' ||
      owner?.metadata?.type === 'obstacle'
    ) {
      kind = 'obstacle';
    } else if (category === 'candidateRis' || owner?.metadata?.type === 'ris_placeable')
      kind = 'candidateRis';
    else if (category === 'intelligentPanel' || owner?.metadata?.type === 'ris') kind = 'ris';
    else if (category === 'ue' || owner?.metadata?.type === 'terminal') kind = 'ue';
    else if (category === 'zone') kind = 'zone';
    else if (category === 'observe') kind = 'observe';

    const row = rowId ? findFieldRow(this.field.snapshot, rowId) : null;
    const seq = typeof row?.seq === 'number' ? row.seq : null;
    const label = this.friendlyContextDisplayId(kind, rowId || null, seq, entry?.itemId, row);
    if (label && label !== '未識別物件' && label !== '未識別障礙物') return label;
    return owner?.name ?? '未命名物件';
  }

  private buildContextMenuDisplayId(
    kind: ContextMenuKind | null,
    rowId: string | null,
    seq: number | null,
  ): string {
    const n = seq ?? '—';
    switch (kind) {
      case 'obstacle':
        return rowId || '未識別障礙物';
      case 'existingBs':
        return `基站${n}`;
      case 'candidateBs':
        return `可放置基站位置 ${n}`;
      case 'ris':
        return `智慧反射面板${n}`;
      case 'candidateRis':
        return `可放置RIS位置 ${n}`;
      case 'ue':
        return `行動終端${n}`;
      case 'observe':
        return `觀測區域${n}`;
      case 'zone':
        return `自訂分區${n}`;
      default:
        return '未識別物件';
    }
  }
}
