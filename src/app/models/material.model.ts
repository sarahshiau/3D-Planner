export type MaterialProperty = 'default' | 'customized';

/**
 * Sionna / ITU-R P.2040 係數欄位（all-or-none）
 */
export interface MaterialCoefficientFields {
  relativePermittivityA: number | null;
  relativePermittivityB: number | null;
  conductivityC: number | null;
  conductivityD: number | null;
  frequencyMinGhz: number | null;
  frequencyMaxGhz: number | null;
}

/**
 * API DTO: 對齊後端 getObstacle response
 */
export interface MaterialApiDto extends MaterialCoefficientFields {
  id: number;
  name: string;
  decayCoefficient: number;
  property: MaterialProperty;
  chineseName?: string | null;
  isOutdoor?: boolean;
  materialClass?: string | null;
  user?: string;
}

/**
 * UI Row: 供表格/管理頁使用
 * - decay: UI 延用舊欄位名稱（對應 decayCoefficient）
 * - __uiKey: Optimistic row 的唯一鍵
 * - __uiStatus: Optimistic row 的狀態（uploading | ready）
 */
export interface MaterialRow extends MaterialCoefficientFields {
  id: number;
  name: string;
  decay: number;
  property: MaterialProperty;
  isOutdoor: boolean;
  __uiKey?: string;
  __uiStatus?: 'uploading' | 'ready';
}

/**
 * Add payload: 對齊 addObstacle payload（不含 id；不送 property）
 */
export interface AddMaterialPayload extends Partial<MaterialCoefficientFields> {
  name: string;
  decayCoefficient: number;
  isOutdoor: boolean;
}

/**
 * Update payload: 對齊 updateObstacle payload（含 id；不送 property）
 */
export interface UpdateMaterialPayload extends Partial<MaterialCoefficientFields> {
  id: number;
  name: string;
  decayCoefficient: number;
  isOutdoor: boolean;
}

export const MATERIAL_COEFFICIENT_KEYS: (keyof MaterialCoefficientFields)[] = [
  'relativePermittivityA',
  'relativePermittivityB',
  'conductivityC',
  'conductivityD',
  'frequencyMinGhz',
  'frequencyMaxGhz',
];

export function emptyMaterialCoefficients(): MaterialCoefficientFields {
  return {
    relativePermittivityA: null,
    relativePermittivityB: null,
    conductivityC: null,
    conductivityD: null,
    frequencyMinGhz: null,
    frequencyMaxGhz: null,
  };
}

/**
 * 解析表單輸入為數字或 null（空白視為 null；非法數字回傳 NaN）
 */
export function parseOptionalCoefficient(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * 驗證並組出 all-or-none 係數區塊。
 * - 全空：回傳空物件（不送出，update 時等同清空）
 * - 部分填：回傳 error
 * - 全填：回傳 six fields（並檢查 frequencyMinGhz > 0 且 <= frequencyMaxGhz）
 */
export function buildMaterialCoefficientPayload(
  draft: MaterialCoefficientFields
): { ok: true; fields: Partial<MaterialCoefficientFields> } | { ok: false; message: string } {
  const parsed: MaterialCoefficientFields = {
    relativePermittivityA: parseOptionalCoefficient(draft.relativePermittivityA),
    relativePermittivityB: parseOptionalCoefficient(draft.relativePermittivityB),
    conductivityC: parseOptionalCoefficient(draft.conductivityC),
    conductivityD: parseOptionalCoefficient(draft.conductivityD),
    frequencyMinGhz: parseOptionalCoefficient(draft.frequencyMinGhz),
    frequencyMaxGhz: parseOptionalCoefficient(draft.frequencyMaxGhz),
  };

  const values = MATERIAL_COEFFICIENT_KEYS.map((k) => parsed[k]);
  const filledCount = values.filter((v) => v !== null).length;

  if (filledCount === 0) {
    return { ok: true, fields: {} };
  }

  if (values.some((v) => v !== null && Number.isNaN(v))) {
    return { ok: false, message: '係數欄位格式不正確' };
  }

  if (filledCount !== MATERIAL_COEFFICIENT_KEYS.length) {
    return {
      ok: false,
      message: '相對介電常數／導電率係數與適用頻率需全部填寫，或全部留空',
    };
  }

  const min = parsed.frequencyMinGhz as number;
  const max = parsed.frequencyMaxGhz as number;

  if (!(min > 0)) {
    return { ok: false, message: '適用最低頻率必須大於 0（GHz）' };
  }

  if (min > max) {
    return { ok: false, message: '適用最低頻率不可大於適用最高頻率' };
  }

  return {
    ok: true,
    fields: {
      relativePermittivityA: parsed.relativePermittivityA,
      relativePermittivityB: parsed.relativePermittivityB,
      conductivityC: parsed.conductivityC,
      conductivityD: parsed.conductivityD,
      frequencyMinGhz: parsed.frequencyMinGhz,
      frequencyMaxGhz: parsed.frequencyMaxGhz,
    },
  };
}

export function formatCoefficientDisplay(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (!Number.isFinite(Number(value))) return '—';
  return String(value);
}
