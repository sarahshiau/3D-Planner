/**
 * Public solverConfig（四欄）— 對齊 self-planning-3D PublicSolverConfig。
 * 前端只編輯 maxDepth；reflection / refraction / diffraction 固定送完整 boolean。
 */

export const SOLVER_MAX_DEPTH_MIN = 0;
export const SOLVER_MAX_DEPTH_MAX = 5;
/** 產品預設：有 RIS 時的最多反射次數初始值（API example 為 2）。 */
export const DEFAULT_SOLVER_MAX_DEPTH = 3;

export interface PublicSolverConfig {
  maxDepth: number;
  reflection: boolean;
  refraction: boolean;
  diffraction: boolean;
}

export function createDefaultPublicSolverConfig(): PublicSolverConfig {
  return {
    maxDepth: DEFAULT_SOLVER_MAX_DEPTH,
    reflection: true,
    refraction: true,
    diffraction: true,
  };
}

export function clampSolverMaxDepth(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    return DEFAULT_SOLVER_MAX_DEPTH;
  }
  const rounded = Math.round(n);
  return Math.min(SOLVER_MAX_DEPTH_MAX, Math.max(SOLVER_MAX_DEPTH_MIN, rounded));
}

function toSolverBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * 正規化為完整四欄物件。未知／舊十欄會被丟棄，不原樣回傳。
 * `null` / 缺欄時補 UI 預設值（送出時不可省略）。
 */
export function normalizePublicSolverConfig(raw: unknown): PublicSolverConfig {
  const defaults = createDefaultPublicSolverConfig();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const src = raw as Record<string, unknown>;
  const reflectionRaw = src['reflection'] ?? src['specularReflection'];

  return {
    maxDepth:
      src['maxDepth'] == null ? defaults.maxDepth : clampSolverMaxDepth(src['maxDepth']),
    reflection: toSolverBoolean(reflectionRaw, defaults.reflection),
    refraction: toSolverBoolean(src['refraction'], defaults.refraction),
    diffraction: toSolverBoolean(src['diffraction'], defaults.diffraction),
  };
}
