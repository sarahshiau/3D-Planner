import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import { invertAzimuth } from '../../../utils/api-coordinate.util';
import { normalizeObstacleColorHex, resolveObstacleMaterialId } from '../../../utils/obstacle-material.util';

export const GIS_BUILDING_MATERIAL_ID = 2;

type LegacyObstacle = ObstacleFieldRow & { name?: string; footprintPoints?: unknown };

export interface GisTaskObstacleMeasurement {
  row: LegacyObstacle;
  position: [number, number, number];
  footprintPoints: { x: number; z: number }[] | null;
}

export function readGisTaskObstacleFootprint(row: LegacyObstacle): unknown[] {
  if (Array.isArray(row.metadata?.footprintVertices)) return row.metadata.footprintVertices;
  return Array.isArray(row.footprintPoints) ? row.footprintPoints : [];
}

export function isGisTaskBuilding(row: ObstacleFieldRow): boolean {
  return row.isBuildingObstacle === true || String(row.shape ?? '').toLowerCase() === 'building';
}

export function isUserPlacedGisObstacle(row: ObstacleFieldRow): boolean {
  return !isGisTaskBuilding(row) && row.metadata?.osmId == null && row.metadata?.osm_id == null;
}

export function serializeGisTaskObstacle({ row, position, footprintPoints }: GisTaskObstacleMeasurement) {
  const kind = String(row.shape ?? '').toLowerCase();
  const shape =
    isGisTaskBuilding(row) && readGisTaskObstacleFootprint(row).length >= 3
      ? 4
      : kind === 'sphere' || kind === 'circle'
        ? 1
        : kind === 'cylinder'
          ? 2
          : kind === 'trapezoid'
            ? 3
            : 0;
  return {
    floorId: 1,
    position,
    // The endpoint uses opposite horizontal names to the field row.
    obstLength: Number(row.width ?? 0),
    obstWidth: Number(row.length ?? 0),
    obstHeight: Number(row.height ?? 0),
    angle: invertAzimuth(Number(row.angle ?? 0)),
    materialId: resolveObstacleMaterialId(row, { fallbackId: GIS_BUILDING_MATERIAL_ID }),
    shape,
    color: normalizeObstacleColorHex(row.color),
    name: String(row.id ?? row.name ?? '').trim() || null,
    ...(shape === 4 && footprintPoints ? { footprintPoints } : {}),
  };
}
