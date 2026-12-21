import type { ReportOverlayPoint } from './report/report.model';
import { readRelativeMeters } from '../../../utils/api-coordinate.util';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';

export function readGisResultPoint(
  row: any,
  anchor: GpsAnchor | null,
  prefix: string,
  idx: number,
): ReportOverlayPoint | null {
  const sources = [row?.position, row?.coordinate, row?.antenna?.[0]?.position, row];
  let rel: { x: number; y: number; z: number } | null = null;
  for (const source of sources) {
    rel = readRelativeMeters(source, anchor);
    if (rel) break;
  }
  if (!rel || !Number.isFinite(rel.x) || !Number.isFinite(rel.y)) return null;
  const x = rel.x;
  const y = rel.y;
  const z = Number(rel?.z);
  const id = row?.stationId ?? row?.id ?? row?.ID ?? row?.bsID ?? row?.risID ?? idx + 1;
  const label = row?.kind === 'das' ? `BS${id} + ANT${row.antennaId}` : `${prefix}${id}`;
  return { x, y, z: Number.isFinite(z) ? z : 0, label };
}
