/**
 * v2 TaskInputPayload types — aligned with self-planning-3D_api TaskInputPayload schema.
 */

import type { PublicSolverConfig } from '../utils/solver-config.util';

export type StoreTaskAction = 'create' | 'update' | 'storeAsNew' | 'storeAsCopy';

export interface TaskInputShape {
  id: number;
  verticesRotated: boolean;
  vertices: [number, number][];
  radius: number;
  rotateAngle: number;
  rotateCenter: [number, number];
}

export interface TaskInputRegionalDivision {
  regionId: number;
  floorId: number;
  color: string;
  pathLossModel: { id: number };
  shape: TaskInputShape;
}

export interface TaskInputSubfield {
  subfieldId: number;
  floorId: number;
  shape: TaskInputShape;
}

export interface TaskInputDefaultPathLossModel {
  '5g': number;
  wifi: number;
}

export interface TaskInputField {
  ueScalingFactor?: number;
  defaultPathLossModel: TaskInputDefaultPathLossModel;
  regionalDivision: TaskInputRegionalDivision[];
  subfieldList: TaskInputSubfield[];
  threshold?: {
    sinr?: number;
    snr?: number;
    rsrp?: number;
    rssi?: number;
    opt?: { sinr?: number; rsrp?: number };
  };
}

export interface TaskInputRisItem {
  id?: number;
  risId: number;
  floorId: number;
  position: [number, number, number];
  profileId: number;
  insHorizontal: number;
  insVertical: number;
}

export interface TaskInputPayload {
  action: StoreTaskAction;
  sessionId: string;
  taskId: string;
  taskName: string;
  createTime?: string;
  map?: Record<string, unknown>;
  field?: TaskInputField;
  bsList?: Record<string, unknown>;
  apList?: Record<string, unknown>;
  risList?: { defaultRis: TaskInputRisItem[]; candidateRis: TaskInputRisItem[] };
  ueList?: Array<{ id: number; floorId?: number; position: [number, number, number]; rxGain: number }>;
  obstacleList?: unknown[];
  slice?: { list: unknown[]; bsMap: Record<string, unknown>; ueMap: Record<string, unknown> };
  algorithm?: Record<string, unknown>;
  /** PublicSolverConfig 四欄；create 亦可為 null，本前端一律送完整四欄。 */
  solverConfig?: PublicSolverConfig | null;
}

export type StoreTaskRequestOptions = {
  action?: StoreTaskAction;
  taskId?: string;
  taskName?: string;
};

/** POST /api/simulation — TaskInputPayload（不含 storeTask 專用 action） */
export type SimulationRequestOptions = {
  taskId?: string;
  sessionId?: string;
  taskName?: string;
};

/** GET /api/completeCalcResult/{taskId}/{sessionId} — TaskOutputPayload. */
export interface TaskOutputPayload {
  metadata?: {
    taskId?: string;
    sessionId?: string;
    taskName?: string;
    result?: 0 | 1;
    userId?: string;
    groupId?: number | null;
    createTime?: string;
    finishTime?: string | null;
  };
  taskId?: string;
  sessionId?: string;
  taskName?: string;
  createTime?: string;
  finishTime?: string | null;
  groupId?: number | null;
  userId?: string;
  result?: 0 | 1;
  input?: TaskInputPayload;
  output?: Record<string, unknown>;
  [key: string]: unknown;
}
