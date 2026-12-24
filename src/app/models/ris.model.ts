export type RisProperty = 'default' | 'customized';

/**
 * Normalized RIS model. GET /getRis returns id, mapped to risID for UI consumers.
 */
export interface RisApi {
  risID: number;
  risName: string;
  type: string; // e.g. "Passive" | "Active" | "passive" (backend not fully normalized)
  frequency: [number, number];
  materialId: number;
  materialName?: string;
  /** @deprecated 舊版欄位，顯示用 fallback */
  material?: string;
  manufacturer: string;
  elementNumber: [number, number]; // [column, row]
  elementSize: [number, number]; // [width, height] (unit per backend definition)
  property: RisProperty;
  risEnergy: number;
  risCost: number;
}

/**
 * UI row for table rendering.
 * Keep it UI-friendly but still derived from RisApi without losing information.
 */
export interface RisRow {
  id: number; // mapped from risID
  name: string; // mapped from risName
  type: string;
  frequencyMin: number;
  frequencyMax: number;
  /** API 有回傳 frequency（或等價欄位）時為 true，即使值為 0 */
  hasFrequency?: boolean;
  materialId: number;
  material: string;
  manufacturer: string;
  elementCols: number;
  elementRows: number;
  elementWidth: number;
  elementHeight: number;
  property: RisProperty;
  risEnergy: number;
  risCost: number;
}

/**
 * UI ListRow for RIS manage modal table rendering.
 * Provides formatted fields for direct template binding (no component calculations).
 */
export interface RisListRow {
  id: number;
  name: string;
  type: string;
  freqMHz: string; // formatted: "min ~ max"
  vendor: string; // from manufacturer
  materialId: number;
  material: string;
  elementCount: number; // rows * cols
  elementSizeMm: string; // formatted: "width x height"
  avgPower: number; // from risEnergy
  price: number; // from risCost
  property: RisProperty; // for filtering backend
  /** 編輯表單用：原始頻段起迄 (MHz) */
  frequencyMin?: number;
  frequencyMax?: number;
  hasFrequency?: boolean;
  /** 編輯表單用：元件數量 [欄, 列] */
  elementCols?: number;
  elementRows?: number;
  /** 編輯表單用：元件尺寸 [寬, 高] (mm) */
  elementWidth?: number;
  elementHeight?: number;
}

export type AddRisPayload = Omit<RisApi, 'risID'>;
export type UpdateRisPayload = AddRisPayload & { id: number };

/**
 * Backend DTO: GET /api/getRisMaterial/{sessionId}
 */
export interface RisMaterialApi {
  id: number;
  name: string;
}

/** 下拉選單選項（自訂 RIS 新增/編輯） */
export interface RisMaterialOption {
  id: number;
  label: string;
}

/**
 * Backend DTO: GET /getRisProfiles/:risId
 */
export interface RisProfileApi {
  profileID: number;
  profileName: string;
  incHorizontal: [number, number];
  incVertical: [number, number];
  refHorizontal: number;
  refVertical: number;
  refCoefficient: number;
}

/**
 * UI row for profile list table.
 */
export interface RisProfileRow {
  profileID: number;
  profileName: string;
  incHorizontalMin: number;
  incHorizontalMax: number;
  incVerticalMin: number;
  incVerticalMax: number;
  refHorizontal: number;
  refVertical: number;
  refCoefficient: number;
}

/**
 * UI ListRow for profile table display (formatted for template binding).
 */
export interface RisProfileListRow {
  profileID: number;
  name: string; // from profileName
  incAzRange: string; // formatted: "min ~ max"
  incElRange: string; // formatted: "min ~ max"
  refAz: number; // from refHorizontal
  refEl: number; // from refVertical
  reflGainDb: number; // from refCoefficient
}

/**
 * Payload for addRisProfile/updateRisProfile.
 * In mock stage, file/sha256sum can be optional; API stage will convert to FormData.
 * rawData is optional: if provided, service will store it directly; otherwise use default.
 */
export interface AddRisProfilePayload {
  profileName: string;
  incHorizontal: [number, number];
  incVertical: [number, number];
  refHorizontal: number;
  refVertical: number;
  refCoefficient: number;
  file?: File;
  sha256sum?: string;
  rawData?: RisRawDataApi | null;
}

export interface UpdateRisProfilePayload extends AddRisProfilePayload {
  profileID: number;
}

/**
 * Backend DTO: GET /getRisRawData/:risId/:profileId
 * patternRaw is a row-indexed map; each value is an array for columns.
 */
export type RisPatternRaw = Record<string, number[]>;

/**
 * radiationRaw row format: [angle, azimuthCut, elevationCut]
 * - angle: 0..359 (水平角)
 * - azimuthCut: 水平切面 gain（水平角 = angle 時）
 * - elevationCut: 垂直切面 gain（垂直角 = angle 時，僅 0..180 有效）
 */
export type RisRadiationRawRow = [number, number, number];

export interface RisRawDataMeta {
  phiIncDeg: [number, number];
  thetaIncDeg: [number, number];
  phiRefDeg: number;
  thetaRefDeg: number;
  refCoefficientDb: number;
  profileName: string;
}

export interface RisMainLobe {
  phi: number;
  theta: number;
  magnitude: number;
}

/** Optional measured angular grid. patternRaw is a separate, element-indexed matrix. */
export interface RisRadiationGrid {
  azimuthDeg: number[];
  elevationDeg: number[];
  values: number[][]; // [elevation][azimuth], linear gain
}

export interface RisRawDataApi {
  radiationGrid?: RisRadiationGrid;
  rowElement: number;
  columnElement: number;
  patternRaw: RisPatternRaw;
  radiationRaw: RisRadiationRawRow[];
  mainLobe?: RisMainLobe;
  meta?: RisRawDataMeta;
}
