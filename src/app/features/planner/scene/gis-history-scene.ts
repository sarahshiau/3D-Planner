import { Vector3, type AbstractMesh, type Mesh, type Scene } from '@babylonjs/core';
import type { AntennaApiDto } from '../../../models/antenna/antenna.api.dto';
import {
  getWifiExistingBsFieldDefaults,
  isWifiExistingBsProtocol,
} from '../../../models/existing-bs-defaults.helper';
import {
  mapApParamsToExistingBsRow,
  mapBsParamsToExistingBsRow,
} from '../../../models/existing-bs-settings.helper';
import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import { readRelativeMeters, readRelativePoint2D } from '../../../utils/api-coordinate.util';
import type { SceneCoord3D } from '../../../utils/field-coordinate.util';
import type { GpsAnchor, RelativeMeters } from '../../../utils/gps-coordinate.util';
import { normalizeObstacleColorHex } from '../../../utils/obstacle-material.util';
import type { GisHistoryEntities } from '../project/gis-project-history';
import { GIS_BUILDING_MATERIAL_ID, isGisTaskBuilding } from '../project/gis-task-obstacle';
import type { GisFieldSceneSync } from './gis-field-scene-sync';
import { color3FromRegionColor } from './gis-obstacle-appearance';
import { GIS_BUILDING_MATERIAL_NAME, type GisObstacleScene } from './gis-obstacle-scene';
import type { GisRadioScenePlacement } from './gis-radio-scene-placement';
import type { GisSceneEditing } from './gis-scene-editing';
import { createGisRegionBox, type GisSceneObjects } from './gis-scene-objects';
import type { GisStageModels } from './gis-stage-models';

export interface GisHistoryScene {
  location: { scene: Scene; floor: AbstractMesh | null; origin: Pick<SceneCoord3D, 'x' | 'z'> };
  field: FieldDomainStoreService;
  models: Pick<GisStageModels, 'ensure' | 'root' | 'container'> | null;
  editing: GisSceneEditing;
  obstacles: GisObstacleScene;
  radio: GisRadioScenePlacement;
  sync: GisFieldSceneSync;
  objects: GisSceneObjects;
  band: string;
  wifiBand: string;
  gpsAnchor: GpsAnchor | null;
  getAntenna(wifi: boolean): AntennaApiDto | null;
  getDefaultRis(): Promise<{ risID: number | null; profileID: number | null }>;
  antennaPlaced(owner: Mesh, wifi: boolean): void;
}

const roundField = (value: number) => Number((value ?? 0).toFixed(4));

export function readGisHistoryFootprint(
  raw: unknown[],
  anchor: GpsAnchor | null,
): { x: number; z: number }[] {
  return (Array.isArray(raw) ? raw : []).flatMap((point) => {
    const relative = readRelativePoint2D(point, anchor);
    return relative ? [{ x: relative.x, z: relative.y }] : [];
  });
}

export function readGisHistoryLocation(
  raw: unknown,
  anchor: GpsAnchor | null,
  obstacles: Pick<GisObstacleScene, 'floorRowToSceneWorld' | 'sceneWorldToFloorLocalRow'>,
): RelativeMeters & { world: Vector3 } {
  const position = readRelativeMeters(raw, anchor);
  const world = obstacles.floorRowToSceneWorld(position?.x ?? 0, position?.y ?? 0, position?.z ?? 0);
  const local = obstacles.sceneWorldToFloorLocalRow(world.x, world.z);
  return { x: local.x, y: local.y, z: world.y, world: new Vector3(world.x, world.y, world.z) };
}

async function placeHistoricalAntenna(
  ctx: GisHistoryScene,
  position: Vector3,
  protocol: unknown,
  signal: AbortSignal,
  savedId?: number,
): Promise<string | null> {
  signal.throwIfAborted();
  const wifi = isWifiExistingBsProtocol(String(protocol ?? ''));
  if (wifi) await ctx.models?.ensure('das');
  signal.throwIfAborted();
  const owner = wifi
    ? ctx.radio.placeWifiAccessPoint(
        ctx.location,
        position,
        'ground',
        ctx.models?.container('das') ?? null,
        ctx.getAntenna(true),
        ctx.wifiBand,
        savedId,
      )
    : ctx.radio.placeStandardAntenna(
        ctx.location,
        position,
        'ground',
        ctx.getAntenna(false),
        ctx.band,
        true,
        savedId,
      );
  if (!owner) return null;
  ctx.antennaPlaced(owner, wifi);
  return ctx.editing.rowFor(owner)?.id ?? null;
}

function normalizeApiRegionVertices(ctx: GisHistoryScene, shape: any): [number, number][] {
  const vertices: unknown[] = Array.isArray(shape?.vertices) ? shape.vertices : [];
  const anchor = ctx.gpsAnchor;
  return vertices
    .map((point: unknown) => readRelativePoint2D(point, anchor))
    .filter((point): point is { x: number; y: number } => !!point)
    .map((point) => [point.x, point.y] as [number, number]);
}

function centerFromApiRegion(
  ctx: GisHistoryScene,
  shape: any,
  vertices: [number, number][],
): [number, number] {
  const center = readRelativePoint2D(shape?.rotateCenter, ctx.gpsAnchor);
  if (center) {
    return [center.x, center.y];
  }
  if (!vertices.length) return [0, 0];
  const xs = vertices.map((p) => p[0]);
  const ys = vertices.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

function apiRegionDimensions(
  vertices: [number, number][],
  center: [number, number],
  angleDeg: number,
): { width: number; depth: number } {
  if (!vertices.length) return { width: 50, depth: 50 };
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const local = vertices.map(([x, y]) => {
    const dx = x - center[0];
    const dy = y - center[1];
    return [dx * cos - dy * sin, dx * sin + dy * cos] as [number, number];
  });
  const xs = local.map((p) => p[0]);
  const ys = local.map((p) => p[1]);
  const width = Math.max(...xs) - Math.min(...xs);
  const depth = Math.max(...ys) - Math.min(...ys);
  return {
    width: Number.isFinite(width) && width > 0 ? width : 50,
    depth: Number.isFinite(depth) && depth > 0 ? depth : 50,
  };
}

function readRegionGeometry(ctx: GisHistoryScene, shape: any) {
  const vertices = normalizeApiRegionVertices(ctx, shape);
  const center = centerFromApiRegion(ctx, shape, vertices);
  const angleDeg = Number(shape?.rotateAngle ?? 0) || 0;
  return { vertices, center, angleDeg, ...apiRegionDimensions(vertices, center, angleDeg) };
}

function createRestoredRegionBox(
  ctx: GisHistoryScene,
  regionType: 'customZone' | 'observeZone',
  geometry: ReturnType<typeof readRegionGeometry>,
  color?: string | null,
): Mesh | null {
  const { center, angleDeg, width, depth } = geometry;
  const height = 15;
  const world = ctx.obstacles.floorRowToSceneWorld(center[0], center[1], height / 2);
  const name = `${regionType}_restored_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  return createGisRegionBox(ctx.location.scene, name, regionType, world, {
    width,
    depth,
    angle: angleDeg,
    color: color3FromRegionColor(color),
    placedOn: 'ground',
    restored: true,
  });
}

function restoreRegionalDivisions(ctx: GisHistoryScene, list: any[]): void {
  for (const item of list) {
    const shape = item?.shape ?? {};
    const geometry = readRegionGeometry(ctx, shape);
    const { vertices, center, angleDeg, width, depth } = geometry;
    const box = createRestoredRegionBox(ctx, 'customZone', geometry, item?.color);
    if (!box) continue;

    const modelId = Number(item?.pathLossModel?.id ?? item?.pathLossModel?.ID ?? 0);
    const regionId = Number(item?.regionId ?? item?.regionID ?? 0) || 0;
    const zoneRow = ctx.field.restoreGisZone(
      {
        x: roundField(center[0]),
        y: roundField(center[1]),
        length: roundField(width),
        width: roundField(depth),
        angle: angleDeg,
        pathLossModelId: Number.isFinite(modelId) && modelId > 0 ? modelId : null,
        meshId: box.uniqueId,
      },
      {
        color: String(item?.color ?? '#8c8c8c'),
        vertices,
        rotateAngle: angleDeg,
        rotateCenter: center,
        radius: Number(shape?.radius ?? 0) || 0,
      },
      regionId,
    );
    ctx.objects.register(zoneRow.id, 'zone', box, box, 'customZone');
  }
}

function restoreSubfields(ctx: GisHistoryScene, list: any[]): void {
  for (const item of list) {
    const shape = item?.shape ?? {};
    const geometry = readRegionGeometry(ctx, shape);
    const { vertices, center, angleDeg } = geometry;
    const box = createRestoredRegionBox(ctx, 'observeZone', geometry);
    if (!box) continue;

    const subfieldId = Number(item?.subfieldId ?? item?.subfieldID ?? 0) || 0;
    const observeRow = ctx.field.restoreGisObservationArea(
      {
        x: roundField(center[0]),
        y: roundField(center[1]),
        z: roundField(box.position.y),
        meshId: box.uniqueId,
      },
      {
        vertices,
        rotateAngle: angleDeg,
        rotateCenter: center,
        radius: Number(shape?.radius ?? 0) || 0,
      },
      subfieldId,
    );
    ctx.objects.register(observeRow.id, 'observe', box, box, 'observeZone');
  }
}

function restoreCandidateMarkers(
  ctx: GisHistoryScene,
  candidateBs: any[],
  candidateAp: any[],
  candidateRis: any[],
): void {
  const cellularPositions = new Set<string>();
  for (const [pool, cellular] of [
    [candidateBs, true],
    [candidateAp, false],
  ] as const) {
    for (const item of pool) {
      const position = readRelativeMeters(item?.position ?? item, ctx.gpsAnchor);
      if (!position) continue;
      const key = JSON.stringify([position.x, position.y, position.z]);
      if (!cellular && cellularPositions.has(key)) continue;
      if (cellular) cellularPositions.add(key);
      const { x, y, z } = ctx.obstacles.floorRowToSceneWorld(position.x, position.y, position.z);
      const row = ctx.radio.placeCandidate(ctx.location, new Vector3(x, y, z), 'ground', 'antenna_placeable');
      ctx.field.updateCandidateBs(row.id, { ...position, installation: item?.installation });
    }
  }
  for (const item of candidateRis) {
    const position = readRelativeMeters(item?.position ?? item, ctx.gpsAnchor);
    if (!position) continue;
    const { x, y, z } = ctx.obstacles.floorRowToSceneWorld(position.x, position.y, position.z);
    const row = ctx.radio.placeCandidate(ctx.location, new Vector3(x, y, z), 'ground', 'ris_placeable');
    ctx.field.updateCandidateRis(row.id, {
      ...position,
      installation: item?.installation,
      risId: item?.risId ?? item?.risID ?? item?.modelId,
      profileId: item?.profileId ?? item?.profileID,
    });
  }
}

function matchHistoryObstacle(
  rows: ObstacleFieldRow[],
  obstacle: any,
  name: string,
  anchor: GpsAnchor | null,
  matches: Set<string>,
): ObstacleFieldRow | undefined {
  const named = name ? rows.find((row) => row.id === name) : undefined;
  if (named) return named;
  if (
    Number(obstacle?.shape ?? 0) !== 4 &&
    !name.startsWith('building_') &&
    !Array.isArray(obstacle?.footprintPoints)
  )
    return;
  const point = readRelativeMeters(obstacle?.position, anchor);
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
  const length = Number(obstacle?.obstLength ?? 0);
  const width = Number(obstacle?.obstWidth ?? 0);
  const tolerance = Math.max(5, Math.max(width || 0, length || 0) * 0.5);
  let closest: ObstacleFieldRow | undefined;
  let distance = Infinity;
  for (const row of rows) {
    if ((!isGisTaskBuilding(row) && row.metadata?.osmId == null) || matches.has(row.id)) continue;
    const offset = Math.hypot(Number(row.x) - point.x, Number(row.y) - point.y);
    if (offset <= tolerance && offset < distance) {
      distance = offset;
      closest = row;
    }
  }
  if (closest) matches.add(closest.id);
  return closest;
}

function restoreObstacles(ctx: GisHistoryScene, list: any[]): void {
  const matches = new Set<string>();
  const shapeMap: Record<string, string> = { '0': 'box', '1': 'sphere', '2': 'cylinder', '4': 'building' };
  for (const obstacle of list) {
    const { x, y, z, world } = readGisHistoryLocation(obstacle?.position, ctx.gpsAnchor, ctx.obstacles);
    const materialId = Number(obstacle?.materialId ?? GIS_BUILDING_MATERIAL_ID);
    const materialName =
      materialId === GIS_BUILDING_MATERIAL_ID || !Number.isFinite(materialId)
        ? GIS_BUILDING_MATERIAL_NAME
        : String(materialId);
    const name = String(obstacle?.name ?? '').trim();
    const shape = shapeMap[String(obstacle?.shape ?? '0')] ?? 'box';
    const footprint = readGisHistoryFootprint(obstacle?.footprintPoints, ctx.gpsAnchor);
    const patch = {
      x,
      y,
      startHeight: z,
      length: Number(obstacle?.obstWidth ?? 0) || 0,
      width: Number(obstacle?.obstLength ?? 0) || 0,
      height: Number(obstacle?.obstHeight ?? 0) || 0,
      angle: Number(obstacle?.angle ?? 0) || 0,
      materialId,
      material: materialName,
      materialName,
      color: normalizeObstacleColorHex(obstacle?.color),
    };
    const existing = matchHistoryObstacle(
      ctx.field.snapshot.obstacles,
      obstacle,
      name,
      ctx.gpsAnchor,
      matches,
    );
    if (existing) {
      const polygon = Number(obstacle?.shape) === 4 || footprint.length >= 3;
      ctx.field.updateObstacle(
        existing.id,
        polygon
          ? {
              ...patch,
              shape: 'building',
              isBuildingObstacle: true,
              metadata: {
                ...existing.metadata,
                ...(footprint.length >= 3 ? { footprintVertices: footprint } : {}),
              },
            }
          : patch,
      );
      continue;
    }
    if (
      footprint.length >= 3 &&
      (Number(obstacle?.shape) === 4 || name.startsWith('building_') || shape === 'building')
    ) {
      ctx.obstacles.restorePolygonBuilding(footprint, patch, name);
      continue;
    }
    if (shape === 'building') continue;
    const { row } = ctx.editing.placePrimitive(shape, { ...ctx.location, point: world, surface: 'ground' });
    ctx.field.updateObstacleGeometry(row.id, {
      ...patch,
      shape,
      length: patch.length > 0 ? patch.length : row.length,
      width: patch.width > 0 ? patch.width : row.width,
    });
    const updated = ctx.field.snapshot.obstacles.find((item) => item.id === row.id);
    if (name && name !== row.id && updated) ctx.editing.restoreObstacleId(updated, name);
  }
}

export async function restoreGisHistoryScene(
  entities: GisHistoryEntities,
  ctx: GisHistoryScene,
  signal: AbortSignal,
): Promise<boolean> {
  signal.throwIfAborted();
  if (Object.values(entities).every((rows) => rows.length === 0)) return false;
  const {
    ueList,
    obstacleList,
    defaultBs,
    defaultAp,
    defaultRis,
    candidateBs,
    candidateAp,
    candidateRis,
    regionalDivisionList,
    subfieldList,
  } = entities;
  try {
    if (defaultAp.length > 0) await ctx.models?.ensure('das');
    if (ueList.length > 0) await ctx.models?.ensure('terminal');
  } catch (error) {
    console.warn('[HistoryRestore] template load failed', error);
  }
  signal.throwIfAborted();
  if (ctx.location.scene.isDisposed) return false;

  // Field rows are restored in groups and projected once after all IDs have been assigned.
  ctx.sync.setPaused(true);
  try {
    restoreRegionalDivisions(ctx, regionalDivisionList);
    restoreSubfields(ctx, subfieldList);
    restoreCandidateMarkers(ctx, candidateBs, candidateAp, candidateRis);

    const terminal = ctx.models?.root('terminal');
    if (terminal) {
      for (const ue of ueList) {
        const { x, y, z, world } = readGisHistoryLocation(ue?.position, ctx.gpsAnchor, ctx.obstacles);
        const placed = ctx.editing.placeTerminal(terminal, {
          ...ctx.location,
          point: world,
          surface: 'ground',
        });
        if (placed)
          ctx.field.updateUe(placed.row.id, {
            x,
            y,
            z,
            rxGain: Number(ue?.rxGain ?? 0) || 0,
            type: 'terminal',
          });
      }
    }

    for (const bs of defaultBs) {
      const { x, y, z, world } = readGisHistoryLocation(bs?.position, ctx.gpsAnchor, ctx.obstacles);
      const id = await placeHistoricalAntenna(ctx, world, bs?.protocol, signal, Number(bs?.id ?? bs?.ID));
      signal.throwIfAborted();
      if (id)
        ctx.field.updateExistingBs(id, {
          x,
          y,
          z,
          rxGain: 0,
          protocol: String(bs?.protocol ?? ''),
          ...mapBsParamsToExistingBsRow(bs?.params ?? {}, bs),
        });
    }

    for (const ap of defaultAp) {
      const { x, y, z, world } = readGisHistoryLocation(ap?.position, ctx.gpsAnchor, ctx.obstacles);
      const savedId = Number(ap?.id ?? ap?.ID);
      const id = await placeHistoricalAntenna(ctx, world, 'Wi-Fi', signal, savedId);
      signal.throwIfAborted();
      const defaults = getWifiExistingBsFieldDefaults(undefined, ctx.wifiBand);
      const params = {
        ...defaults,
        x,
        y,
        z,
        rxGain: 0,
        protocol: 'Wi-Fi',
        antennaName: 'WiFi AP',
        ...mapApParamsToExistingBsRow(ap?.params ?? {}, ap),
        restoredAp: {
          ...ap,
          position: [x, y, z],
          antenna: (Array.isArray(ap?.antenna) ? ap.antenna : []).map((antenna: any) => {
            const pos = readRelativeMeters(antenna?.position, ctx.gpsAnchor) ?? { x, y, z };
            return {
              ...antenna,
              position: {
                coordinate: [pos.x, pos.y, pos.z],
                installation: antenna?.installation ?? antenna?.position?.installation,
              },
            };
          }),
        },
      };
      if (id) ctx.field.updateExistingBs(id, params);
      else ctx.field.addExistingBs({ ...params, objectName: 'das_antenna' }, savedId);
    }

    for (const ris of defaultRis) {
      const { x, y, z, world } = readGisHistoryLocation(ris?.position, ctx.gpsAnchor, ctx.obstacles);
      const defaults = await ctx.getDefaultRis();
      signal.throwIfAborted();
      const row = ctx.radio.placeRis(ctx.location, world, 'ground', defaults);
      const risId = Number(ris?.modelId ?? ris?.risId ?? ris?.risID ?? 0) || 0;
      const profileId = Number(ris?.profileId ?? ris?.profileID ?? 0) || 0;
      const horizontal = Number(ris?.insHorizontal ?? 0) || 0;
      const vertical = Number(ris?.insVertical ?? 0) || 0;
      ctx.field.updateIntelligentPanel(row.id, {
        x,
        y,
        z,
        position: { x, y, z },
        risId,
        risID: risId,
        profileId,
        profileID: profileId,
        insHorizontal: horizontal,
        installHorizontalAngle: horizontal,
        insVertical: vertical,
        installVerticalAngle: vertical,
      });
    }
    restoreObstacles(ctx, obstacleList);
  } finally {
    if (!signal.aborted) ctx.sync.setPaused(false);
  }

  signal.throwIfAborted();
  return true;
}
