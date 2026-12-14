import type { FieldPlanarVertex, RegionalDivisionFieldRow } from '../models/field-domain.model';
import { TaskInputError } from './task-input-compatibility';

export const regionShapeTypes = ['rectangle', 'triangle', 'circle', 'trapezoid'] as const;
const shapeNames = ['矩形', '三角形', '圓形', '梯形'];

export class RegionalDivisionShapeError extends TaskInputError {
  constructor(regionId: unknown, reason: string) {
    super(`自訂分區 ${regionId} 的${reason}。`);
  }
}

export function validateComputeRegionShapes(payload: unknown): void {
  const input = payload as { field?: { regionalDivision?: unknown }; regionalDivision?: unknown } | null;
  const regions = input?.field?.regionalDivision ?? input?.regionalDivision;
  if (!Array.isArray(regions)) return;
  for (const [index, region] of regions.entries()) {
    const shape = region?.shape;
    const normalized = shape?.id === undefined && shape?.ID !== undefined ? { ...shape, id: shape.ID } : shape;
    validateRegionShape(region?.regionId ?? region?.regionID ?? index + 1, normalized);
  }
}

export function regionShapeId(row: Pick<RegionalDivisionFieldRow, 'regionID' | 'shapeType' | 'vertices'>): number {
  if (row.shapeType === 'polygon') {
    if (row.vertices.length === 3) return 1;
    throw new RegionalDivisionShapeError(row.regionID, '多邊形缺少明確形狀編號');
  }
  return regionShapeTypes.indexOf(row.shapeType);
}

function point2D(raw: unknown): { gps: boolean; xy: FieldPlanarVertex } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const gps = 'latitude' in obj || 'longitude' in obj;
  const cartesian = 'xM' in obj || 'yM' in obj;
  if (gps && cartesian) return null;
  let x: unknown, y: unknown;
  if (Array.isArray(raw)) {
    if (raw.length !== 2) return null;
    [x, y] = raw;
  } else if (gps) {
    x = obj['longitude'];
    y = obj['latitude'];
  } else {
    x = obj[cartesian ? 'xM' : 'x'];
    y = obj[cartesian ? 'yM' : 'y'];
  }
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { gps, xy: [x, y] };
}

export function validateRegionShape(regionId: unknown, raw: unknown): 0 | 1 | 2 | 3 {
  const fail = (reason: string): never => { throw new RegionalDivisionShapeError(regionId, reason); };
  const shape = (raw ?? {}) as Record<string, unknown>;
  const id = shape['id'];
  if (id !== 0 && id !== 1 && id !== 2 && id !== 3) {
    return fail(`形狀編號 ${JSON.stringify(id) ?? '缺漏'} 無法辨識，請使用數字 0、1、2 或 3`);
  }
  const radius = shape['radius'];
  const angle = shape['rotateAngle'];
  if (angle !== undefined && !Number.isFinite(angle)) return fail('旋轉角度必須是有限數字');
  if (radius !== undefined && !Number.isFinite(radius)) return fail('半徑必須是有限數字');
  const points = shape['vertices'];
  if (!Array.isArray(points)) return fail('頂點清單缺漏');
  if (id === 2) {
    if (!points.length) return fail('圓形需要第一個頂點作為圓心');
    if (typeof radius !== 'number' || radius <= 0) return fail('圓形半徑必須大於 0');
  } else {
    const count = id === 1 ? 3 : 4;
    if (points.length !== count) return fail(`${shapeNames[id]}需要 ${count} 個頂點，目前有 ${points.length} 個`);
  }
  let gps: boolean | undefined;
  function readPoint(value: unknown, label: string): FieldPlanarVertex {
    const point = point2D(value);
    if (!point) return fail(`${label}需要兩個有效數字座標`);
    if (gps !== undefined && point.gps !== gps) return fail('頂點與旋轉中心須使用同一種座標系統');
    gps = point.gps;
    return point.xy;
  }
  const vertices = points.map((p, i) => readPoint(p, `第 ${i + 1} 個頂點`));
  if (shape['rotateCenter'] !== undefined) readPoint(shape['rotateCenter'], '旋轉中心');
  else if (angle !== undefined && angle !== 0) return fail('旋轉角度不為 0，需要提供旋轉中心');
  if (id === 2) return id;

  let direction = 0;
  for (const [i, a] of vertices.entries()) {
    if (vertices.slice(0, i).some(p => p[0] === a[0] && p[1] === a[1])) return fail('頂點不能重複');
  }
  for (const [i, a] of vertices.entries()) {
    const b = vertices[(i + 1) % vertices.length];
    const c = vertices[(i + 2) % vertices.length];
    const left = (b[0] - a[0]) * (c[1] - b[1]);
    const right = (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(left - right) <= Number.EPSILON * (Math.abs(left) + Math.abs(right))) {
      return fail('頂點不能有三點共線');
    }
    const turn = Math.sign(left - right);
    if (direction && direction !== turn) return fail('頂點須沿外框依序排列，邊線不能交叉或向內凹');
    direction = turn;
  }
  return id;
}
