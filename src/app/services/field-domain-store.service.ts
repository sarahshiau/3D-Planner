/**
 * Field Domain Store Service
 * 
 * Manages the single source of truth for all field domain objects.
 * Provides add, remove, update, and query methods for all field entities.
 * 
 * This service is used by:
 * - Panels to display field data
 * - Scene to render 3D objects
 * - Serializers to transform to API payloads
 */

import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

import {
  FieldCategory,
  FieldDomainCounts,
  FieldDomainState,
  FieldSeqState,
  EMPTY_FIELD_DOMAIN_STATE,
  EMPTY_FIELD_SEQ_STATE,
  ObstacleFieldRow,
  ExistingBsFieldRow,
  IntelligentPanelFieldRow,
  CandidateBsFieldRow,
  CandidateRisFieldRow,
  UeFieldRow,
  ZoneFieldRow,
  ObserveFieldRow,
  RegionalDivisionFieldRow,
  RegionalDivisionFieldRowPatch,
  RegionalDivisionRowInput,
  SubfieldRow,
  SubfieldRowInput,
  SubfieldRowPatch,
} from '../models/field-domain.model';
import {
  formatFieldObjectId,
  sanitizeFieldObjectName,
} from '../utils/field-object-id.util';

@Injectable({
  providedIn: 'root',
})
export class FieldDomainStoreService {
  private readonly stateSubject = new BehaviorSubject<FieldDomainState>({
    ...EMPTY_FIELD_DOMAIN_STATE,
  });

  readonly state$: Observable<FieldDomainState> = this.stateSubject.asObservable();

  private seqState: FieldSeqState = {
    ...EMPTY_FIELD_SEQ_STATE,
  };

  // New Map-based sequential state for name-based ID generation (e.g., "tree_001", "antenna_001")
  private nameSeqState: Map<string, number> = new Map();

  /* ================== Getters ================== */

  /** Current immutable snapshot (includes regionalDivisions, subfields). */
  get snapshot(): FieldDomainState {
    return this.stateSubject.value;
  }

  /* ================== Private Helpers ================== */

  private setState(next: FieldDomainState): void {
    this.stateSubject.next(next);
  }

  private takeNextSeq(category: FieldCategory): number {
    const current = this.seqState[category];
    this.seqState[category] += 1;
    return current;
  }

  /**
   * 產生「物件名稱_###」ID（001 起算），同類同名稱各自累加。
   */
  private takeNextObjectId(category: FieldCategory, objectName: string): string {
    const safeName = sanitizeFieldObjectName(objectName || 'object');
    const key = `${category}_${safeName}`;
    const current = this.nameSeqState.get(key) ?? 0;
    const next = current + 1;
    this.nameSeqState.set(key, next);
    return formatFieldObjectId(safeName, next);
  }

  private resolveUeObjectName(type?: string): string {
    const normalized = sanitizeFieldObjectName(type ?? 'phone');
    if (normalized === 'terminal') {
      return 'phone';
    }
    return normalized;
  }

  private takeNextRegionalDivisionNumericId(): number {
    const current = this.seqState.regionalDivision;
    this.seqState.regionalDivision += 1;
    return current;
  }

  private takeNextSubfieldNumericId(): number {
    const current = this.seqState.subfield;
    this.seqState.subfield += 1;
    return current;
  }

  private removeById<T extends { id: string }>(list: T[], rowId: string): T[] {
    return list.filter(item => item.id !== rowId);
  }

  // ===== PATCH 5-pre =====
  // Generic immutable row updater
  private updateRowById<T extends { id: string }>(
    rows: T[],
    id: string,
    patch: Partial<T>,
  ): T[] {
    return rows.map((row) =>
      row.id === id ? { ...row, ...patch } : row
    );
  }

  /* ================== Add Methods ================== */

  addObstacle(
    data: Omit<ObstacleFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): ObstacleFieldRow {
    const objectName = data.objectName ?? data.shape ?? 'obstacle';
    const id = this.takeNextObjectId('obstacle', objectName);
    const seq = this.takeNextSeq('obstacle');

    const newRow: ObstacleFieldRow = {
      id,
      seq,
      category: 'obstacle',
      ...data,
    };

    const next = {
      ...this.snapshot,
      obstacles: [...this.snapshot.obstacles, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addExistingBs(
    data: Omit<ExistingBsFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): ExistingBsFieldRow {
    const objectName = data.objectName ?? data.antennaName ?? 'antenna';
    const id = this.takeNextObjectId('existingBs', objectName);
    const seq = this.takeNextSeq('existingBs');

    const newRow: ExistingBsFieldRow = {
      id,
      seq,
      category: 'existingBs',
      ...data,
    };

    const next = {
      ...this.snapshot,
      existingBs: [...this.snapshot.existingBs, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addIntelligentPanel(
    data: Omit<IntelligentPanelFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): IntelligentPanelFieldRow {
    const objectName = data.objectName ?? 'ris_panel';
    const id = this.takeNextObjectId('intelligentPanel', objectName);
    const seq = this.takeNextSeq('intelligentPanel');

    const newRow: IntelligentPanelFieldRow = {
      id,
      seq,
      category: 'intelligentPanel',
      ...data,
    };

    const next = {
      ...this.snapshot,
      intelligentPanels: [...this.snapshot.intelligentPanels, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addCandidateBs(
    data: Omit<CandidateBsFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): CandidateBsFieldRow {
    const objectName = data.objectName ?? 'antenna_placeable';
    const id = this.takeNextObjectId('candidateBs', objectName);
    const seq = this.takeNextSeq('candidateBs');

    const newRow: CandidateBsFieldRow = {
      id,
      seq,
      category: 'candidateBs',
      ...data,
    };

    const next = {
      ...this.snapshot,
      candidateBs: [...this.snapshot.candidateBs, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addCandidateRis(
    data: Omit<CandidateRisFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): CandidateRisFieldRow {
    const objectName = data.objectName ?? 'ris_placeable';
    const id = this.takeNextObjectId('candidateRis', objectName);
    const seq = this.takeNextSeq('candidateRis');

    const newRow: CandidateRisFieldRow = {
      id,
      seq,
      category: 'candidateRis',
      ...data,
    };

    const next = {
      ...this.snapshot,
      candidateRis: [...this.snapshot.candidateRis, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addUe(
    data: Omit<UeFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): UeFieldRow {
    const objectName = data.objectName ?? this.resolveUeObjectName(data.type);
    const id = this.takeNextObjectId('ue', objectName);
    const seq = this.takeNextSeq('ue');

    const newRow: UeFieldRow = {
      id,
      seq,
      category: 'ue',
      ...data,
    };

    const next = {
      ...this.snapshot,
      ueList: [...this.snapshot.ueList, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addZone(
    data: Omit<ZoneFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): ZoneFieldRow {
    const objectName = data.objectName ?? 'zone';
    const id = this.takeNextObjectId('zone', objectName);
    const seq = this.takeNextSeq('zone');

    const newRow: ZoneFieldRow = {
      id,
      seq,
      category: 'zone',
      ...data,
    };

    const next = {
      ...this.snapshot,
      zones: [...this.snapshot.zones, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addObserve(
    data: Omit<ObserveFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): ObserveFieldRow {
    const objectName = data.objectName ?? 'observe';
    const id = this.takeNextObjectId('observe', objectName);
    const seq = this.takeNextSeq('observe');

    const newRow: ObserveFieldRow = {
      id,
      seq,
      category: 'observe',
      ...data,
    };

    const next = {
      ...this.snapshot,
      observes: [...this.snapshot.observes, newRow],
    };

    this.setState(next);
    return newRow;
  }

  addRegionalDivision(data: RegionalDivisionRowInput): RegionalDivisionFieldRow {
    const regionID = this.takeNextRegionalDivisionNumericId();
    const id = `rdiv_${regionID}`;

    const newRow: RegionalDivisionFieldRow = {
      id,
      regionID,
      ...data,
    };

    const next = {
      ...this.snapshot,
      regionalDivisions: [...this.snapshot.regionalDivisions, newRow],
    };

    this.setState(next);
    return newRow;
  }

  restoreRegionalDivision(row: RegionalDivisionFieldRow): RegionalDivisionFieldRow {
    const existing = this.snapshot.regionalDivisions.some((r) => r.id === row.id);
    const regionalDivisions = existing
      ? this.snapshot.regionalDivisions.map((r) => r.id === row.id ? row : r)
      : [...this.snapshot.regionalDivisions, row];
    this.seqState.regionalDivision = Math.max(this.seqState.regionalDivision, row.regionID + 1);
    this.setState({
      ...this.snapshot,
      regionalDivisions,
    });
    return row;
  }

  addSubfield(data: SubfieldRowInput): SubfieldRow {
    console.log('[SUBFIELD_ADD_SERVICE_ENTER][v1]', {
      currentSubfields: this.snapshot?.subfields ?? [],
    });
    const subfieldID = this.takeNextSubfieldNumericId();
    const id = `subf_${subfieldID}`;

    const newRow: SubfieldRow = {
      id,
      subfieldID,
      ...data,
    };

    const next = {
      ...this.snapshot,
      subfields: [...this.snapshot.subfields, newRow],
    };

    this.setState(next);
    console.log('[SUBFIELD_ADD_SERVICE_DONE][v1]', {
      nextSubfields: this.snapshot?.subfields ?? [],
    });
    console.log('[SUBFIELD_STORE_WRITE]', this, this.snapshot.subfields);
    return newRow;
  }

  restoreSubfield(row: SubfieldRow): SubfieldRow {
    const existing = this.snapshot.subfields.some((r) => r.id === row.id);
    const subfields = existing
      ? this.snapshot.subfields.map((r) => r.id === row.id ? row : r)
      : [...this.snapshot.subfields, row];
    this.seqState.subfield = Math.max(this.seqState.subfield, row.subfieldID + 1);
    this.setState({
      ...this.snapshot,
      subfields,
    });
    return row;
  }

  /** 歷史還原：以 API `name`（如 building_001）作為列 id；`replaceId` 為更名前的列 id */
  restoreObstacle(row: ObstacleFieldRow, replaceId?: string): ObstacleFieldRow {
    const sourceId = replaceId ?? row.id;
    const nextObstacles = [
      ...this.snapshot.obstacles.filter((item) => item.id !== sourceId && item.id !== row.id),
      row,
    ];

    const match = /^([a-z][a-z0-9]*)_(\d{3})$/i.exec(row.id);
    if (match) {
      const objectName = sanitizeFieldObjectName(match[1]);
      const seq = Number.parseInt(match[2], 10);
      const key = `obstacle_${objectName}`;
      const prev = this.nameSeqState.get(key) ?? 0;
      this.nameSeqState.set(key, Math.max(prev, seq));
    }

    this.setState({
      ...this.snapshot,
      obstacles: nextObstacles,
    });
    return row;
  }

  /* ================== Remove Methods ================== */

  removeObstacle(rowId: string): void {
    const next = {
      ...this.snapshot,
      obstacles: this.removeById(this.snapshot.obstacles, rowId),
    };
    this.setState(next);
  }

  removeExistingBs(rowId: string): void {
    const next = {
      ...this.snapshot,
      existingBs: this.removeById(this.snapshot.existingBs, rowId),
    };
    this.setState(next);
  }

  removeIntelligentPanel(rowId: string): void {
    const next = {
      ...this.snapshot,
      intelligentPanels: this.removeById(this.snapshot.intelligentPanels, rowId),
    };
    this.setState(next);
  }

  removeCandidateBs(rowId: string): void {
    const next = {
      ...this.snapshot,
      candidateBs: this.removeById(this.snapshot.candidateBs, rowId),
    };
    this.setState(next);
  }

  removeCandidateRis(rowId: string): void {
    const next = {
      ...this.snapshot,
      candidateRis: this.removeById(this.snapshot.candidateRis, rowId),
    };
    this.setState(next);
  }

  removeUe(rowId: string): void {
    const next = {
      ...this.snapshot,
      ueList: this.removeById(this.snapshot.ueList, rowId),
    };
    this.setState(next);
  }

  removeZone(rowId: string): void {
    const next = {
      ...this.snapshot,
      zones: this.removeById(this.snapshot.zones, rowId),
    };
    this.setState(next);
  }

  removeObserve(rowId: string): void {
    const next = {
      ...this.snapshot,
      observes: this.removeById(this.snapshot.observes, rowId),
    };
    this.setState(next);
  }

  removeRegionalDivision(rowId: string): void {
    const next = {
      ...this.snapshot,
      regionalDivisions: this.removeById(this.snapshot.regionalDivisions, rowId),
    };
    this.setState(next);
  }

  removeSubfield(rowId: string): void {
    const next = {
      ...this.snapshot,
      subfields: this.removeById(this.snapshot.subfields, rowId),
    };
    this.setState(next);
  }

  /* ================== Update Methods ================== */

  updateObstacle(id: string, patch: Partial<ObstacleFieldRow>): void {
    const next = this.updateRowById(this.snapshot.obstacles, id, patch);

    this.setState({
      ...this.snapshot,
      obstacles: next,
    });
  }

  updateZone(id: string, patch: Partial<ZoneFieldRow>): void {
    const next = this.updateRowById(this.snapshot.zones, id, patch);

    this.setState({
      ...this.snapshot,
      zones: next,
    });
  }

  updateObserve(id: string, patch: Partial<ObserveFieldRow>): void {
    const next = this.updateRowById(this.snapshot.observes, id, patch);

    this.setState({
      ...this.snapshot,
      observes: next,
    });
  }

  updateExistingBs(id: string, patch: Partial<ExistingBsFieldRow>): void {
    const next = this.updateRowById(this.snapshot.existingBs, id, patch);

    this.setState({
      ...this.snapshot,
      existingBs: next,
    });
  }

  updateIntelligentPanel(id: string, patch: Partial<IntelligentPanelFieldRow>): void {
    const next = this.updateRowById(this.snapshot.intelligentPanels, id, patch);

    this.setState({
      ...this.snapshot,
      intelligentPanels: next,
    });
  }

  updateCandidateBs(id: string, patch: Partial<CandidateBsFieldRow>): void {
    const next = this.updateRowById(this.snapshot.candidateBs, id, patch);

    this.setState({
      ...this.snapshot,
      candidateBs: next,
    });
  }

  updateCandidateRis(id: string, patch: Partial<CandidateRisFieldRow>): void {
    const next = this.updateRowById(this.snapshot.candidateRis, id, patch);

    this.setState({
      ...this.snapshot,
      candidateRis: next,
    });
  }

  updateUe(id: string, patch: Partial<UeFieldRow>): void {
    const next = this.updateRowById(this.snapshot.ueList, id, patch);

    this.setState({
      ...this.snapshot,
      ueList: next,
    });
  }

  updateRegionalDivision(id: string, patch: RegionalDivisionFieldRowPatch): void {
    const next = this.snapshot.regionalDivisions.map((row) =>
      row.id === id ? { ...row, ...patch } : row,
    );

    this.setState({
      ...this.snapshot,
      regionalDivisions: next,
    });
  }

  updateSubfield(id: string, patch: SubfieldRowPatch): void {
    const next = this.snapshot.subfields.map((row) =>
      row.id === id ? { ...row, ...patch } : row,
    );

    this.setState({
      ...this.snapshot,
      subfields: next,
    });
  }

  updateExistingBsRxGain(rowId: string, rxGain: number): void {
    const next = {
      ...this.snapshot,
      existingBs: this.snapshot.existingBs.map(row =>
        row.id === rowId ? { ...row, rxGain } : row
      ),
    };
    this.setState(next);
  }

  updateIntelligentPanelRxGain(rowId: string, rxGain: number): void {
    const next = {
      ...this.snapshot,
      intelligentPanels: this.snapshot.intelligentPanels.map(row =>
        row.id === rowId ? { ...row, rxGain } : row
      ),
    };
    this.setState(next);
  }

  updateUeRxGain(rowId: string, rxGain: number): void {
    const next = {
      ...this.snapshot,
      ueList: this.snapshot.ueList.map(row =>
        row.id === rowId ? { ...row, rxGain } : row
      ),
    };
    this.setState(next);
  }

  /* ================== Query Methods ================== */

  getCounts(state: FieldDomainState = this.snapshot): FieldDomainCounts {
    return {
      obstacle: state.obstacles.length,
      existingBs: state.existingBs.length,
      intelligentPanel: state.intelligentPanels.length,
      candidateBs: state.candidateBs.length,
      candidateRis: state.candidateRis.length,
      ue: state.ueList.length,
      zone: state.zones.length,
      observe: state.observes.length,
      regionalDivision: state.regionalDivisions.length,
      subfield: state.subfields.length,
    };
  }

  /* ================== Reset & Export ================== */

  reset(): void {
    this.setState({ ...EMPTY_FIELD_DOMAIN_STATE });
    this.seqState = { ...EMPTY_FIELD_SEQ_STATE };
    this.nameSeqState.clear();
  }

  /** 從現有列還原各 (category, objectName) 的序號計數（載入專案時可選用） */
  rehydrateNameSeqFromState(state: FieldDomainState = this.snapshot): void {
    const bump = (category: FieldCategory, rowId: string): void => {
      const match = /^([a-z][a-z0-9]*)_(\d{3})$/i.exec(rowId);
      if (!match) {
        return;
      }
      const objectName = sanitizeFieldObjectName(match[1]);
      const seq = Number.parseInt(match[2], 10);
      if (!Number.isFinite(seq)) {
        return;
      }
      const key = `${category}_${objectName}`;
      const prev = this.nameSeqState.get(key) ?? 0;
      this.nameSeqState.set(key, Math.max(prev, seq));
    };

    state.obstacles.forEach((row) => bump('obstacle', row.id));
    state.existingBs.forEach((row) => bump('existingBs', row.id));
    state.intelligentPanels.forEach((row) => bump('intelligentPanel', row.id));
    state.candidateBs.forEach((row) => bump('candidateBs', row.id));
    state.candidateRis.forEach((row) => bump('candidateRis', row.id));
    state.ueList.forEach((row) => bump('ue', row.id));
    state.zones.forEach((row) => bump('zone', row.id));
    state.observes.forEach((row) => bump('observe', row.id));
  }

  exportState(): FieldDomainState {
    return this.snapshot;
  }
}

export type {
  FieldDomainCounts,
  FieldDomainState,
  FieldDomainStoreSnapshot,
  FieldSeqState,
  RegionalDivisionFieldRow,
  RegionalDivisionFieldRowPatch,
  RegionalDivisionRowInput,
  SubfieldRow,
  SubfieldRowInput,
  SubfieldRowPatch,
} from '../models/field-domain.model';
