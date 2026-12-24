/**
 * Serialize FieldDomainStore regional division rows for API task / simulation payloads.
 * Output shape matches v2 `field.regionalDivision` (regionId, pathLossModel.id, shape.id).
 */

import type { FieldDomainState, RegionalDivisionFieldRow } from '../models/field-domain.model';
import { createDefaultRegionalDivisionRow, DEFAULT_REGIONAL_DIVISION_COLOR } from '../models/field-domain.model';
import { buildGisZoneRegionGeometry, GIS_ZONE_COLOR, gisZoneSceneObjectId } from '../utils/gis-zone.util';
import type { TaskPayloadRegionalDivisionItem } from '../models/task-payload.model';
import { regionShapeId, validateRegionShape } from '../utils/regional-division-shape.util';

export interface SerializeRegionalDivisionContext {
  /** When row.pathLossModelId is null/undefined, use this numeric ID (field-level model). */
  fallbackPathLossModelId: number;
}

function isFinitePair(p: unknown): p is [number, number] {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    typeof p[0] === 'number' &&
    typeof p[1] === 'number' &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1])
  );
}

function centerFromVertices(vertices: [number, number][]): [number, number] {
  const xs = vertices.map((p) => p[0]);
  const ys = vertices.map((p) => p[1]);
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}

/**
 * Serialize a single store row; returns null if required data is missing (caller may filter).
 */
export function serializeRegionalDivisionForPayload(
  row: RegionalDivisionFieldRow,
  ctx: SerializeRegionalDivisionContext
): TaskPayloadRegionalDivisionItem | null {
  if (typeof row.regionID !== 'number' || !Number.isFinite(row.regionID)) {
    console.warn('[RegionalDivisionPayloadSerializer] skip row: invalid regionID', row?.id);
    return null;
  }

  const shapeId = regionShapeId(row);
  validateRegionShape(row.regionID, {
    id: shapeId, vertices: row.vertices, radius: row.radius, rotateAngle: row.rotateAngle, rotateCenter: row.rotateCenter,
  });
  const vertices = row.vertices.map(([x, y]): [number, number] => [x, y]);

  let modelId: number;
  if (row.pathLossModelId != null && Number.isFinite(Number(row.pathLossModelId))) {
    modelId = Number(row.pathLossModelId);
  } else {
    modelId = ctx.fallbackPathLossModelId;
  }
  if (!Number.isFinite(modelId)) {
    console.warn('[RegionalDivisionPayloadSerializer] skip row: invalid path loss model ID', row?.id);
    return null;
  }

  const rawCenter = row.rotateCenter;
  const rotateCenter: [number, number] = isFinitePair(rawCenter)
    ? [Number(rawCenter[0]), Number(rawCenter[1])]
    : centerFromVertices(vertices);

  const color =
    row.color != null && String(row.color).trim().length > 0
      ? String(row.color)
      : DEFAULT_REGIONAL_DIVISION_COLOR;

  return {
    regionId: row.regionID,
    floorId: row.floorId ?? 1,
    color,
    pathLossModel: { id: modelId },
    shape: {
      id: shapeId,
      vertices,
      verticesRotated: true,
      radius: row.radius ?? 0,
      rotateAngle: row.rotateAngle ?? 0,
      rotateCenter,
    },
  };
}

export function serializeRegionalDivisionPayloadRows(
  rows: RegionalDivisionFieldRow[],
  ctx: SerializeRegionalDivisionContext
): TaskPayloadRegionalDivisionItem[] {
  const list = Array.isArray(rows) ? rows : [];
  return list
    .map((r) => serializeRegionalDivisionForPayload(r, ctx))
    .filter((x): x is TaskPayloadRegionalDivisionItem => x != null);
}

export function serializeGisRegionalDivisions(
  { zones, regionalDivisions }: Pick<FieldDomainState, 'zones' | 'regionalDivisions'>,
  ctx: SerializeRegionalDivisionContext,
): TaskPayloadRegionalDivisionItem[] {
  const usedIds = new Set(regionalDivisions.map((region) => region.regionID).filter(Number.isFinite));
  const pairedObjects = new Set(
    regionalDivisions
      .filter((region) => region.sceneObjectId != null)
      .map((region) => String(region.sceneObjectId))
  );
  let fallbackId = 0;
  for (const id of usedIds) {
    fallbackId = Math.max(fallbackId, id);
  }
  for (const zone of zones) {
    fallbackId = Math.max(fallbackId, zone.seq);
  }

  // A legacy scene can contain unpaired zones alongside restored regional divisions.
  const legacyRows: RegionalDivisionFieldRow[] = [];
  for (const zone of zones) {
    const sceneObjectId = gisZoneSceneObjectId(zone);
    if (sceneObjectId != null && pairedObjects.has(sceneObjectId)) continue;

    const regionID = usedIds.has(zone.seq) ? ++fallbackId : zone.seq;
    const modelId = Number(zone.pathLossModelId);
    usedIds.add(regionID);
    legacyRows.push({
      id: `rdiv_${regionID}`,
      regionID,
      ...createDefaultRegionalDivisionRow({
        ...buildGisZoneRegionGeometry(zone),
        color: 'color' in zone && typeof zone.color === 'string' ? zone.color : GIS_ZONE_COLOR,
        pathLossModelId: Number.isFinite(modelId) && (modelId > 0 || modelId === -1) ? modelId : null,
      }),
    });
  }
  return serializeRegionalDivisionPayloadRows([...regionalDivisions, ...legacyRows], ctx);
}
