import type { GpsAnchor } from '../../../../utils/gps-coordinate.util';
import { readRelativeMeters } from '../../../../utils/api-coordinate.util';
import type { ReportCell, ReportFieldObjectsData } from './report.model';
import type { ObstacleFieldRow } from '../../../../models/field-domain.model';
export function buildReportFieldObjects(
  result: any,
  obstacles: Array<{
    row: ObstacleFieldRow;
    entity: Record<string, any>;
  }>,
  anchor: GpsAnchor | null,
): ReportFieldObjectsData {
  const fmt = (v: unknown): string => {
    const n = Number(v);
    return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '—';
  };
  const shapeLabel: Record<number, string> = { 0: '方塊', 1: '球體', 2: '圓柱', 4: '建物' };
  const obstacleRows: ReportCell[][] = obstacles.map(({ row, entity }, idx) => {
    const rel = readRelativeMeters(entity['position'], anchor);
    const x = rel?.x ?? row.x;
    const y = rel?.y ?? row.y;
    return [
      String(row.seq ?? idx + 1),
      shapeLabel[Number(entity['shape'])] ?? String(row.shape ?? '—'),
      fmt(x),
      fmt(y),
      fmt(row.startHeight),
      fmt(row.height),
      fmt(row.length),
      fmt(row.width),
      fmt(row.angle),
      String(row.materialName || row.material || '—'),
    ];
  });
  const ueList: any[] = Array.isArray(result?.input?.ueList) ? result.input.ueList : [];
  const ueRows: ReportCell[][] = ueList.map((ue, idx) => {
    const pos = readRelativeMeters(ue?.position, anchor);
    return [String(ue?.id ?? ue?.ID ?? idx + 1), fmt(pos?.x), fmt(pos?.y), fmt(pos?.z)];
  });
  return { obstacleRows, ueRows };
}
