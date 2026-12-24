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
import { buildApParamsFromExistingBsRow } from '../models/existing-bs-settings.helper';
import { buildStoreTaskAntennaInBsFromRow } from '../builders/bs-legacy-serializer';

import {
  FieldCategory,
  FieldDomainCounts,
  FieldDomainState,
  FieldRow,
  FieldSeqState,
  EMPTY_FIELD_DOMAIN_STATE,
  EMPTY_FIELD_SEQ_STATE,
  ObstacleFieldRow,
  isLandscapeObstacleShape,
  obstacleDimensionKeys,
  resizeLandscapeDimensions,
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
  createDefaultRegionalDivisionRow,
} from '../models/field-domain.model';
import {
  FIELD_OBJECT_ID_PATTERN,
  formatFieldObjectId,
  sanitizeFieldObjectName,
} from '../utils/field-object-id.util';
import { buildRectangleVertices } from '../utils/field-rectangle.util';
import { fieldRows, findFieldRow } from '../utils/field-scene-identity.util';
import {
  buildGisZoneRegionGeometry,
  GIS_ZONE_COLOR,
  gisZoneSceneObjectId,
  transformGisZoneRegionGeometry,
} from '../utils/gis-zone.util';

type ZoneInput = Omit<ZoneFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string };
type GisZoneInput = ZoneInput & { meshId: number };
type SavedRegionShape = Pick<RegionalDivisionRowInput, 'vertices' | 'rotateAngle' | 'rotateCenter' | 'radius' | 'color'> &
  Partial<Pick<RegionalDivisionRowInput, 'shapeType' | 'floorId'>>;

type ObservationAreaPosition = Pick<ObserveFieldRow, 'x' | 'y' | 'z'> & { meshId: number };

type ObservationRectangle = { width: number; length: number; angleDeg: number };
type ObservationShape = Pick<SubfieldRow, 'vertices' | 'rotateAngle' | 'rotateCenter' | 'radius'>;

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
    let next = (this.nameSeqState.get(key) ?? 0) + 1;
    let id = formatFieldObjectId(safeName, next);
    while (findFieldRow(this.snapshot, id)) {
      id = formatFieldObjectId(safeName, ++next);
    }
    this.nameSeqState.set(key, next);
    return id;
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

  private changedRowsById<T extends { id: string }>(rows: T[], id: string, patch: Partial<T>): T[] {
    const index = rows.findIndex(row => row.id === id);
    const row = rows[index];
    const keys = Object.keys(patch) as Array<keyof T>;
    if (!row || keys.every(key => Object.is(row[key], patch[key]))) return rows;

    const next = rows.slice();
    next[index] = { ...row, ...patch };
    return next;
  }

  private copyFieldRowSettings<T extends FieldRow>(row: T) {
    const { id, seq, category, meshId, ownerMeshId, ...settings } = row;
    return structuredClone(settings);
  }

  /* ================== Add Methods ================== */

  private availableEntityId(rows: { seq: number; candidateId?: number; entityId?: number }[], seq: number) {
    const used = new Set(rows.map(row => row.candidateId ?? row.entityId ?? row.seq));
    let id = seq;
    while (used.has(id)) id++;
    return id;
  }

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

  duplicateObstacleAt(
    source: ObstacleFieldRow,
    position: NonNullable<ObstacleFieldRow['position']>,
    { meshId, ownerMeshId = meshId }: { meshId: number; ownerMeshId?: number },
    geometry?: Pick<ObstacleFieldRow, 'objectName' | 'metadata'>,
  ): ObstacleFieldRow {
    return this.addObstacle({
      ...this.copyFieldRowSettings(source),
      ...(geometry && structuredClone(geometry)),
      x: position.x, y: position.y, startHeight: position.z, position, meshId, ownerMeshId,
    });
  }

  addExistingBs(
    data: Omit<ExistingBsFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string },
    savedId?: number,
  ): ExistingBsFieldRow {
    const objectName = data.objectName ?? data.antennaName ?? 'antenna';
    const preferred = savedId != null && Number.isSafeInteger(savedId) && savedId > 0
      ? formatFieldObjectId(sanitizeFieldObjectName(objectName), savedId) : null;
    const id = preferred && !findFieldRow(this.snapshot, preferred) ? preferred : this.takeNextObjectId('existingBs', objectName);
    if (id === preferred) this.rememberFieldRowSequence('existingBs', id);
    const seq = id === preferred && savedId != null
      ? savedId : this.takeNextSeq('existingBs');
    this.seqState.existingBs = Math.max(this.seqState.existingBs, seq + 1);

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

  duplicateExistingBs(
    source: ExistingBsFieldRow,
    placement: Pick<ExistingBsFieldRow, 'x' | 'y' | 'z' | 'meshId'> & { ownerMeshId: number; objectName?: string },
  ): ExistingBsFieldRow {
    const { restoredAp, ...settings } = this.copyFieldRowSettings(source);
    for (const antenna of settings.restoredAntennas ?? []) {
      this.moveAntenna(antenna, source, placement);
    }
    return this.addExistingBs({ ...settings, ...placement });
  }

  private moveAntenna(
    antenna: Record<string, unknown>,
    from: ExistingBsFieldRow,
    to: Pick<ExistingBsFieldRow, 'x' | 'y' | 'z'>,
  ): void {
    const position = antenna['position'] as { coordinate?: number[] } | undefined;
    const coords = position?.coordinate;
    if (!coords) return;
    antenna['position'] = {
      ...position,
      coordinate: (['x', 'y', 'z'] as const).map((axis, i) => coords[i] + to[axis] - from[axis]),
    };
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
      ...this.syncRisPose(data),
      entityId: this.availableEntityId(this.snapshot.intelligentPanels, seq),
    };

    const next = {
      ...this.snapshot,
      intelligentPanels: [...this.snapshot.intelligentPanels, newRow],
    };

    this.setState(next);
    return newRow;
  }

  duplicateIntelligentPanel(
    source: IntelligentPanelFieldRow,
    position: Pick<IntelligentPanelFieldRow, 'x' | 'y' | 'z'>,
    identity: Pick<IntelligentPanelFieldRow, 'ownerMeshId' | 'meshId'>,
  ): IntelligentPanelFieldRow {
    return this.addIntelligentPanel({
      ...this.copyFieldRowSettings(source), ...position, position, ...identity,
      objectName: 'ris_panel',
    });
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
      candidateId: this.availableEntityId(this.snapshot.candidateBs, seq),
    };

    const next = {
      ...this.snapshot,
      candidateBs: [...this.snapshot.candidateBs, newRow],
    };

    this.setState(next);
    return newRow;
  }

  duplicateCandidateBs(
    source: CandidateBsFieldRow,
    position: Pick<CandidateBsFieldRow, 'x' | 'y' | 'z'>,
    identity: Pick<CandidateBsFieldRow, 'ownerMeshId' | 'meshId'>,
  ): CandidateBsFieldRow {
    return this.addCandidateBs({ ...this.copyFieldRowSettings(source), ...position, ...identity });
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
      ...this.syncRisPose(data),
      candidateId: this.availableEntityId(this.snapshot.candidateRis, seq),
    };

    const next = {
      ...this.snapshot,
      candidateRis: [...this.snapshot.candidateRis, newRow],
    };

    this.setState(next);
    return newRow;
  }

  duplicateCandidateRis(
    source: CandidateRisFieldRow,
    position: Pick<CandidateRisFieldRow, 'x' | 'y' | 'z'>,
    identity: Pick<CandidateRisFieldRow, 'ownerMeshId' | 'meshId'>,
  ): CandidateRisFieldRow {
    return this.addCandidateRis({ ...this.copyFieldRowSettings(source), ...position, ...identity });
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
      floorId: 1,
      ...data,
      entityId: this.availableEntityId(this.snapshot.ueList, seq),
    };

    const next = {
      ...this.snapshot,
      ueList: [...this.snapshot.ueList, newRow],
    };

    this.setState(next);
    return newRow;
  }

  duplicateUe(
    source: UeFieldRow,
    position: Pick<UeFieldRow, 'x' | 'y' | 'z'>,
    identity: Pick<UeFieldRow, 'ownerMeshId' | 'meshId'>,
  ): UeFieldRow {
    return this.addUe({ ...this.copyFieldRowSettings(source), ...position, ...identity });
  }

  addZone(data: ZoneInput): ZoneFieldRow {
    const row = this.createZoneRow(data);
    const state = this.snapshot;
    this.setState({ ...state, zones: [...state.zones, row] });
    return row;
  }

  duplicateZone(source: ZoneFieldRow, placement: Pick<ZoneFieldRow, 'x' | 'y' | 'meshId' | 'ownerMeshId'>): ZoneFieldRow {
    return this.addZone({ ...this.copyFieldRowSettings(source), ...placement });
  }

  addGisZone(data: GisZoneInput): ZoneFieldRow {
    const row = this.createZoneRow(data);
    return this.insertGisZone(row);
  }

  duplicateGisZone(source: ZoneFieldRow, placement: Pick<GisZoneInput, 'x' | 'y' | 'meshId'>): ZoneFieldRow {
    const region = this.findZoneRegion(this.snapshot, source);
    const row = this.createZoneRow({
      ...placement,
      length: source.length,
      width: source.width,
      angle: source.angle,
      pathLossModelId: source.pathLossModelId === undefined ? region?.pathLossModelId : source.pathLossModelId,
      pathLossModelName: source.pathLossModelName,
      pathLossFormula: source.pathLossFormula,
    });
    return this.insertGisZone(row, region && {
      ...transformGisZoneRegionGeometry(region, source, row),
      color: region.color,
      radius: region.radius,
      shapeType: region.shapeType,
      floorId: region.floorId,
    });
  }

  restoreGisZone(data: GisZoneInput, shape: SavedRegionShape, savedId: number): ZoneFieldRow {
    const row = this.createZoneRow(data);
    const preferredId = Number.isFinite(savedId) && savedId > 0 ? savedId : row.seq;
    const shapeType = shape.shapeType ?? (shape.vertices.length === 3 ? 'triangle' : 'rectangle');
    return this.insertGisZone(row, { ...shape, shapeType }, preferredId);
  }

  private createZoneRow(data: ZoneInput): ZoneFieldRow {
    return {
      id: this.takeNextObjectId('zone', data.objectName ?? 'zone'),
      seq: this.takeNextSeq('zone'),
      category: 'zone',
      ...data,
    };
  }

  private findZoneRegion(state: FieldDomainState, zone: ZoneFieldRow): RegionalDivisionFieldRow | undefined {
    const sceneObjectId = gisZoneSceneObjectId(zone);
    if (sceneObjectId == null) return undefined;
    return state.regionalDivisions.find((region) =>
      region.sceneObjectId != null && String(region.sceneObjectId) === sceneObjectId
    );
  }

  private insertGisZone(
    zone: ZoneFieldRow,
    shape?: Partial<RegionalDivisionRowInput>,
    preferredId = zone.seq,
  ): ZoneFieldRow {
    const state = this.snapshot;
    const regionID = state.regionalDivisions.some((region) => region.regionID === preferredId)
      ? this.takeNextRegionalDivisionNumericId()
      : preferredId;
    this.seqState.regionalDivision = Math.max(this.seqState.regionalDivision, regionID + 1);

    const region: RegionalDivisionFieldRow = {
      id: `rdiv_${regionID}`,
      regionID,
      ...createDefaultRegionalDivisionRow({
        ...buildGisZoneRegionGeometry(zone),
        name: `自訂分區 ${regionID}`,
        color: GIS_ZONE_COLOR,
        ...shape,
        pathLossModelId: zone.pathLossModelId ?? null,
        sceneObjectId: gisZoneSceneObjectId(zone),
      }),
    };
    this.setState({
      ...state,
      zones: [...state.zones, zone],
      regionalDivisions: [...state.regionalDivisions, region],
    });
    return zone;
  }

  addObserve(
    data: Omit<ObserveFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string }
  ): ObserveFieldRow {
    const row = this.createObserveRow(data);
    const state = this.snapshot;
    this.setState({ ...state, observes: [...state.observes, row] });
    return row;
  }

  duplicateObservation(source: ObserveFieldRow, placement: Pick<ObserveFieldRow, 'x' | 'y' | 'z' | 'meshId' | 'ownerMeshId'>): ObserveFieldRow {
    const data = { ...this.copyFieldRowSettings(source), ...placement };
    const pair = this.findObservationSubfield(this.snapshot, source);
    if (!pair || placement.meshId === undefined) return this.addObserve(data);
    const row = this.createObserveRow(data);
    const shape = this.translateObservationShape(pair, row.x - source.x, row.y - source.y);
    return this.insertObservationArea(row, {
      ...shape, shapeType: pair.shapeType, color: pair.color, visible: pair.visible, locked: pair.locked,
    }, this.takeNextSubfieldNumericId(), row.seq);
  }

  addGisObservationArea(position: ObservationAreaPosition, rectangle: ObservationRectangle): ObserveFieldRow {
    const row = this.createObserveRow(position);
    return this.insertObservationArea(row, {
      ...this.observationRectangleShape(row, rectangle),
      radius: 0,
    }, this.takeNextSubfieldNumericId(), row.seq);
  }

  duplicateGisObservationArea(
    source: ObserveFieldRow,
    position: ObservationAreaPosition,
    rectangle: ObservationRectangle,
  ): ObserveFieldRow {
    const subfield = this.findObservationSubfield(this.snapshot, source);
    if (!subfield || (subfield.shapeType !== 'circle' && subfield.vertices.length < 3)) return this.addGisObservationArea(position, rectangle);

    const row = this.createObserveRow(position);
    const shape = this.translateObservationShape(subfield, row.x - source.x, row.y - source.y);
    return this.insertObservationArea(row, shape, this.takeNextSubfieldNumericId(), row.seq);
  }

  restoreGisObservationArea(
    position: ObservationAreaPosition,
    shape: ObservationShape,
    savedId: number,
  ): ObserveFieldRow {
    const row = this.createObserveRow(position);
    const preferredId = Number.isFinite(savedId) && savedId !== 0 ? savedId : row.seq;
    const id = this.snapshot.subfields.some((subfield) => subfield.subfieldID === preferredId)
      ? this.takeNextSubfieldNumericId()
      : preferredId;
    this.seqState.subfield = Math.max(this.seqState.subfield, id + 1);
    return this.insertObservationArea(row, shape, id, id);
  }

  private createObserveRow(
    data: Omit<ObserveFieldRow, 'id' | 'seq' | 'category'> & { objectName?: string },
  ): ObserveFieldRow {
    return {
      id: this.takeNextObjectId('observe', data.objectName ?? 'observe'),
      seq: this.takeNextSeq('observe'),
      category: 'observe',
      ...data,
    };
  }

  private insertObservationArea(
    row: ObserveFieldRow,
    shape: ObservationShape & Partial<Pick<SubfieldRow, 'shapeType' | 'color' | 'visible' | 'locked'>>,
    subfieldID: number,
    displayNumber: number,
  ): ObserveFieldRow {
    const subfield: SubfieldRow = {
      id: `subf_${subfieldID}`,
      subfieldID,
      name: `觀測區域 ${displayNumber}`,
      shapeType: shape.vertices.length === 1 && Number(shape.radius) > 0 ? 'circle' : 'rectangle',
      visible: true,
      ...shape,
      sceneObjectId: String(row.meshId),
    };
    const state = this.snapshot;
    this.setState({
      ...state,
      observes: [...state.observes, row],
      subfields: [...state.subfields, subfield],
    });
    return row;
  }

  findObservationSubfield(state: FieldDomainState, row: ObserveFieldRow): SubfieldRow | undefined {
    const meshId = row.meshId ?? row.ownerMeshId;
    if (meshId == null) return undefined;
    return state.subfields.find((subfield) =>
      subfield.sceneObjectId != null && String(subfield.sceneObjectId) === String(meshId)
    );
  }

  private observationRectangleShape(
    { x, y }: ObserveFieldRow,
    { width, length, angleDeg }: ObservationRectangle,
  ): Pick<ObservationShape, 'vertices' | 'rotateAngle' | 'rotateCenter'> {
    return {
      rotateAngle: angleDeg,
      rotateCenter: [x, y],
      vertices: buildRectangleVertices(x, y, width, length, angleDeg),
    };
  }

  private translateObservationShape(
    { rotateCenter: [x, y], rotateAngle, vertices, radius }: ObservationShape,
    dx: number,
    dy: number,
  ): ObservationShape {
    return {
      rotateCenter: [x + dx, y + dy],
      rotateAngle,
      vertices: vertices.map(([px, py]) => [px + dx, py + dy]),
      radius,
    };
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
    const state = this.snapshot;
    const sourceId = replaceId ?? row.id;
    const conflicting = findFieldRow(state, row.id);
    const restored = conflicting && (conflicting.id !== sourceId || conflicting.category !== 'obstacle')
      ? { ...row, id: this.takeNextObjectId('obstacle', row.shape ?? 'obstacle') }
      : row;
    const obstacles = [...state.obstacles.filter((item) => item.id !== sourceId), restored];
    this.rememberFieldRowSequence(restored.category, restored.id);
    this.setState({ ...state, obstacles });
    return restored;
  }

  /* ================== Remove Methods ================== */

  removeFieldRow(row: Pick<FieldRow, 'id' | 'category'>): void {
    const { id, category } = row;
    switch (category) {
      case 'obstacle': this.removeObstacle(id); break;
      case 'existingBs': this.removeExistingBs(id); break;
      case 'intelligentPanel': this.removeIntelligentPanel(id); break;
      case 'candidateBs': this.removeCandidateBs(id); break;
      case 'candidateRis': this.removeCandidateRis(id); break;
      case 'ue': this.removeUe(id); break;
      case 'zone': this.removeZone(id); break;
      case 'observe': this.removeObserve(id); break;
    }
  }

  removeObstacle(rowId: string): void {
    const state = this.snapshot;
    const obstacles = this.removeById(state.obstacles, rowId);
    if (obstacles.length !== state.obstacles.length) this.setState({ ...state, obstacles });
  }

  removeExistingBs(rowId: string): void {
    const state = this.snapshot;
    const existingBs = this.removeById(state.existingBs, rowId);
    if (existingBs.length === state.existingBs.length) return;
    this.setState({ ...state, existingBs });
  }

  removeIntelligentPanel(rowId: string): void {
    const state = this.snapshot;
    const intelligentPanels = this.removeById(state.intelligentPanels, rowId);
    if (intelligentPanels.length === state.intelligentPanels.length) return;
    this.setState({ ...state, intelligentPanels });
  }

  removeCandidateBs(rowId: string): void {
    const state = this.snapshot;
    const candidateBs = this.removeById(state.candidateBs, rowId);
    if (candidateBs.length === state.candidateBs.length) return;
    this.setState({ ...state, candidateBs });
  }

  removeCandidateRis(rowId: string): void {
    const state = this.snapshot;
    const candidateRis = this.removeById(state.candidateRis, rowId);
    if (candidateRis.length === state.candidateRis.length) return;
    this.setState({ ...state, candidateRis });
  }

  removeUe(rowId: string): void {
    const state = this.snapshot;
    const ueList = this.removeById(state.ueList, rowId);
    if (ueList.length === state.ueList.length) return;
    this.setState({ ...state, ueList });
  }

  removeZone(rowId: string): void {
    const state = this.snapshot;
    const zone = state.zones.find((row) => row.id === rowId);
    if (!zone) return;

    const region = this.findZoneRegion(state, zone);
    this.setState({
      ...state,
      zones: this.removeById(state.zones, rowId),
      regionalDivisions: region ? this.removeById(state.regionalDivisions, region.id) : state.regionalDivisions,
    });
  }

  removeObserve(rowId: string): void {
    const state = this.snapshot;
    const row = state.observes.find((observe) => observe.id === rowId);
    if (!row) return;

    const subfield = this.findObservationSubfield(state, row);
    this.setState({
      ...state,
      observes: this.removeById(state.observes, rowId),
      subfields: subfield ? this.removeById(state.subfields, subfield.id) : state.subfields,
    });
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

  updateObstacleGeometry(id: string, patch: Partial<ObstacleFieldRow>): void {
    const state = this.snapshot;
    const row = state.obstacles.find(obstacle => obstacle.id === id);
    if (!row) return;

    if (isLandscapeObstacleShape(row.shape)) {
      const dimensions = obstacleDimensionKeys.filter(key => patch[key] !== undefined);
      if (dimensions.length === 1) {
        const dimension = dimensions[0];
        const size = patch[dimension];
        if (size === undefined) return;
        const resized = resizeLandscapeDimensions(row, dimension, size);
        if (!resized) return;
        patch = { ...patch, ...resized };
      }
    }

    const { x = row.x, y = row.y, startHeight = row.startHeight } = patch;
    const saved = row.position;
    const position = saved?.x === x && saved.y === y && saved.z === startHeight ? saved : { x, y, z: startHeight };
    const obstacles = this.changedRowsById(state.obstacles, id, { ...patch, position });
    if (obstacles !== state.obstacles) this.setState({ ...state, obstacles });
  }

  updateZone(id: string, patch: Partial<ZoneFieldRow>): void {
    const state = this.snapshot;
    const index = state.zones.findIndex((row) => row.id === id);
    const zone = state.zones[index];
    if (!zone) return;

    const region = this.findZoneRegion(state, zone);
    if (region?.shapeType === 'circle' && (patch.length !== undefined || patch.width !== undefined)) {
      const diameter = patch.length !== undefined && patch.length !== zone.length ? patch.length : patch.width ?? zone.length;
      patch = { ...patch, length: diameter, width: diameter };
    }
    const zones = this.changedRowsById(state.zones, id, patch);
    const next = zones[index];
    let regionalDivisions = state.regionalDivisions;
    if (region) {
      const geometryChanged = next !== zone && (next.x !== zone.x || next.y !== zone.y ||
        next.length !== zone.length || next.width !== zone.width || next.angle !== zone.angle);
      const geometry = geometryChanged ? transformGisZoneRegionGeometry(region, zone, next) : {};
      regionalDivisions = this.changedRowsById(regionalDivisions, region.id, {
        ...geometry,
        ...(region.shapeType === 'circle' && next.length !== zone.length ? { radius: next.length / 2 } : {}),
        pathLossModelId: patch.pathLossModelId === undefined ? region.pathLossModelId : patch.pathLossModelId,
      });
    }

    if (zones !== state.zones || regionalDivisions !== state.regionalDivisions) {
      this.setState({ ...state, zones, regionalDivisions });
    }
  }

  updateObserve(id: string, patch: Partial<ObserveFieldRow>, rectangle?: ObservationRectangle): void {
    const state = this.snapshot;
    const index = state.observes.findIndex(observe => observe.id === id);
    const row = state.observes[index];
    if (!row) return;

    const observes = this.changedRowsById(state.observes, id, patch);
    const next = observes[index];
    const subfield = this.findObservationSubfield(state, row);
    let subfields = state.subfields;

    if (subfield) {
      const dx = next.x - row.x;
      const dy = next.y - row.y;
      if (rectangle && subfield.shapeType !== 'circle') {
        const shape = this.observationRectangleShape(next, rectangle);
        const sameShape = shape.rotateAngle === subfield.rotateAngle
          && shape.rotateCenter.every((axis, i) => axis === subfield.rotateCenter[i])
          && shape.vertices.length === subfield.vertices.length
          && shape.vertices.every(([x, y], i) => x === subfield.vertices[i][0] && y === subfield.vertices[i][1]);
        if (!sameShape) subfields = this.updateRowById(subfields, subfield.id, shape);
      } else if (next !== row && (dx !== 0 || dy !== 0)) {
        subfields = this.updateRowById(subfields, subfield.id, this.translateObservationShape(subfield, dx, dy));
      }
    }

    if (observes !== state.observes || subfields !== state.subfields) this.setState({ ...state, observes, subfields });
  }

  updateRadioPose(
    row: ExistingBsFieldRow | IntelligentPanelFieldRow | CandidateBsFieldRow | CandidateRisFieldRow | UeFieldRow,
    patch: Partial<Pick<ExistingBsFieldRow, 'x' | 'y' | 'z' | 'angle'>>,
  ): void {
    switch (row.category) {
      case 'existingBs': this.updateExistingBs(row.id, patch); break;
      case 'intelligentPanel': {
        const position = patch.x === undefined ? undefined : { x: patch.x, y: patch.y ?? row.y, z: patch.z ?? row.z };
        this.updateIntelligentPanel(row.id, position ? { ...patch, position } : patch);
        break;
      }
      case 'candidateBs': this.updateCandidateBs(row.id, patch); break;
      case 'candidateRis': this.updateCandidateRis(row.id, patch); break;
      case 'ue': this.updateUe(row.id, patch); break;
    }
  }

  updateExistingBs(id: string, patch: Partial<ExistingBsFieldRow>): void {
    const state = this.snapshot;
    const existingBs = this.changedRowsById(state.existingBs, id, patch);
    if (existingBs === state.existingBs) return;
    const row = existingBs.find(item => item.id === id)!;
    const previous = state.existingBs.find(item => item.id === id)!;
    if (row.restoredAntennas?.length && !patch.restoredAntennas) {
      const axes = ['x', 'y', 'z'] as const;
      const moved = axes.some(axis => previous[axis] !== row[axis]);
      const edited = buildStoreTaskAntennaInBsFromRow(row);
      const before = buildStoreTaskAntennaInBsFromRow(previous);
      const carrierChanged = edited['ulFrequency'] !== before['ulFrequency'] || edited['dlFrequency'] !== before['dlFrequency'];
      row.restoredAntennas = row.restoredAntennas.map((antenna, i) => {
        const changes = i === 0 ? {
          ...(patch.antennaId != null && patch.antennaId !== previous.antennaId && { modelId: row.antennaId }),
          ...(patch.placementConfig && { angle: edited['angle'], installation: row.placementConfig?.installation }),
          ...(patch.antennaRuntime && before['gain'] !== edited['gain'] && { gain: edited['gain'] }),
        } : {};
        const next = { ...antenna, ...changes,
          ...(carrierChanged && { ulFrequency: edited['ulFrequency'], dlFrequency: edited['dlFrequency'] }),
        };
        if (moved) this.moveAntenna(next, previous, row);
        return next;
      });
    }
    if (previous.restoredAp && !patch.restoredAp) {
      // Preserve historical fields the editor does not own. Only merge changes
      // relative to the previous UI state, never its derived defaults.
      const saved = previous.restoredAp;
      const params = { ...(saved['params'] as Record<string, unknown>) };
      const before = buildApParamsFromExistingBsRow(previous);
      const after = buildApParamsFromExistingBsRow(row);
      for (const key of Object.keys(after)) {
        if (after[key] !== before[key]) params[key] = after[key];
      }
      if (after['channel'] !== before['channel']) delete params['isAutoChannel'];
      // Channel numbers are strings on the public API, including legacy numbers.
      if (params['channel'] != null) params['channel'] = String(params['channel']);
      row.restoredAp = {
        ...saved,
        params,
        position: [row.x, row.y, row.z],
        ...(row.restoredAntennas && { antenna: row.restoredAntennas }),
        ...(row.txPower !== previous.txPower || row.txPowerUnit !== previous.txPowerUnit
          ? { txPower: row.txPower, powerUnit: row.radioConfig?.powerUnit ?? row.txPowerUnit }
          : {}),
      };
    }
    this.setState({ ...state, existingBs });
  }

  // The GIS yaw and the editor azimuth are clockwise from east.
  private syncRisPose<T extends Partial<IntelligentPanelFieldRow | CandidateRisFieldRow>>(patch: T): T {
    const horizontal = patch.angle ?? patch.insHorizontal ?? patch.installHorizontalAngle;
    const vertical = patch.insVertical ?? patch.installVerticalAngle;
    if (horizontal == null && vertical == null) return patch;
    return {
      ...patch,
      ...(horizontal != null && { angle: horizontal, insHorizontal: horizontal, installHorizontalAngle: horizontal }),
      ...(vertical != null && { insVertical: vertical, installVerticalAngle: vertical }),
    };
  }

  updateIntelligentPanel(id: string, patch: Partial<IntelligentPanelFieldRow>): void {
    patch = this.syncRisPose(patch);
    const state = this.snapshot;
    const { position } = patch;
    if (position) {
      const savedPosition = state.intelligentPanels.find(row => row.id === id)?.position;
      if (savedPosition && Object.is(savedPosition.x, position.x)
        && Object.is(savedPosition.y, position.y) && Object.is(savedPosition.z, position.z)) {
        patch = { ...patch, position: savedPosition };
      }
    }
    const intelligentPanels = this.changedRowsById(state.intelligentPanels, id, patch);
    if (intelligentPanels !== state.intelligentPanels) this.setState({ ...state, intelligentPanels });
  }

  updateCandidateBs(id: string, patch: Partial<CandidateBsFieldRow>): void {
    const state = this.snapshot;
    const candidateBs = this.changedRowsById(state.candidateBs, id, patch);
    if (candidateBs !== state.candidateBs) this.setState({ ...state, candidateBs });
  }

  updateCandidateRis(id: string, patch: Partial<CandidateRisFieldRow>): void {
    patch = this.syncRisPose(patch);
    const state = this.snapshot;
    const candidateRis = this.changedRowsById(state.candidateRis, id, patch);
    if (candidateRis !== state.candidateRis) this.setState({ ...state, candidateRis });
  }

  updateUe(id: string, patch: Partial<UeFieldRow>): void {
    const state = this.snapshot;
    const ueList = this.changedRowsById(state.ueList, id, patch);
    if (ueList !== state.ueList) this.setState({ ...state, ueList });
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
    this.seqState = { ...EMPTY_FIELD_SEQ_STATE };
    this.nameSeqState.clear();
    this.setState({ ...EMPTY_FIELD_DOMAIN_STATE });
  }

  /** 從現有列還原各 (category, objectName) 的序號計數（載入專案時可選用） */
  rehydrateNameSeqFromState(state: FieldDomainState = this.snapshot): void {
    for (const row of fieldRows(state)) this.rememberFieldRowSequence(row.category, row.id);
  }

  private rememberFieldRowSequence(category: FieldCategory, rowId: string): void {
    const match = FIELD_OBJECT_ID_PATTERN.exec(rowId);
    if (!match) return;
    const key = `${category}_${sanitizeFieldObjectName(match[1])}`;
    const seq = Number(match[2]);
    if (Number.isSafeInteger(seq)) this.nameSeqState.set(key, Math.max(this.nameSeqState.get(key) ?? 0, seq));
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
