import { sourceText, type UiText } from './ui-text';
import { validateTaskEntityIds } from './task-input-compatibility';
/**
 * 公開 API 座標契約（storeTask / simulation）。
 * 場景內部仍是西南角相對公尺；送出時依 map.coordinateSystem 換成
 * GPS `{latitude, longitude, heightM}` 或 Cartesian `{xM, yM, heightM}`。
 * 換算沿用 gps-coordinate.util，與座標輸入框同一套原點。
 */

import {
  GpsAnchor,
  gpsToRelative,
  relativeToGps,
} from './gps-coordinate.util';

export type ApiCoordinateSystem = 'gps' | 'cartesian';

export type ApiGpsEntityPosition = {
  latitude: number;
  longitude: number;
  heightM: number;
};

export type ApiCartesianEntityPosition = {
  xM: number;
  yM: number;
  heightM: number;
};

export type ApiEntityPosition = ApiGpsEntityPosition | ApiCartesianEntityPosition;

export type ApiGpsPoint2D = { latitude: number; longitude: number };
export type ApiCartesianPoint2D = { xM: number; yM: number };
export type ApiPoint2D = ApiGpsPoint2D | ApiCartesianPoint2D;

export type ApiGpsBounds = {
  latitudeMin: number;
  latitudeMax: number;
  longitudeMin: number;
  longitudeMax: number;
};

export type ApiMapKind = 'gis' | 'glb' | 'local';

export interface ApiCoordinateContext {
  coordinateSystem: ApiCoordinateSystem;
  anchor: GpsAnchor | null;
  mapKind: ApiMapKind;
  gpsBounds: ApiGpsBounds | null;
}

const INSTALLATIONS = new Set(['Ceiling', 'Hanging', 'Customized']);

function finite(value: unknown): number | null {
  if (value == null || (typeof value === 'string' && !value.trim())) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function roundMeters(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function roundDegrees(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readRelativeMeters(
  raw: unknown,
  anchor: GpsAnchor | null
): { x: number; y: number; z: number } | null {
  if (Array.isArray(raw)) {
    const x = finite(raw[0]);
    const y = finite(raw[1]);
    if (x == null || y == null) return null;
    return { x, y, z: finite(raw[2]) ?? 0 };
  }

  const obj = asRecord(raw);
  if (!obj) return null;

  if (obj['coordinate'] != null) {
    return readRelativeMeters(obj['coordinate'], anchor);
  }

  const latitude = finite(obj['latitude']);
  const longitude = finite(obj['longitude']);
  if (latitude != null && longitude != null) {
    if (!anchor) return null;
    // RT 路徑的垂直軸是 zM（場景原點）；實體高度才是 heightM。
    const height = finite(obj['zM']) ?? finite(obj['heightM']) ?? 0;
    const rel = gpsToRelative(
      { lat: latitude, lon: longitude, alt: anchor.originAlt + height },
      anchor
    );
    return { x: rel.x, y: rel.y, z: height };
  }

  const xM = finite(obj['xM']);
  const yM = finite(obj['yM']);
  if (xM != null && yM != null) {
    return {
      x: xM,
      y: yM,
      z: finite(obj['zM']) ?? finite(obj['heightM']) ?? finite(obj['z']) ?? 0,
    };
  }

  const x = finite(obj['x']);
  if (x == null) return null;
  if (obj['y'] != null && finite(obj['y']) != null) {
    return { x, y: finite(obj['y'])!, z: finite(obj['z']) ?? finite(obj['heightM']) ?? 0 };
  }
  if (obj['z'] != null && finite(obj['z']) != null) {
    return { x, y: finite(obj['z'])!, z: finite(obj['heightM']) ?? 0 };
  }
  return null;
}

export function readRelativePoint2D(
  raw: unknown,
  anchor: GpsAnchor | null
): { x: number; y: number } | null {
  const rel = readRelativeMeters(raw, anchor);
  if (!rel) return null;
  return { x: rel.x, y: rel.y };
}

export function toEntityPosition(
  relative: { x: number; y: number; z: number },
  ctx: ApiCoordinateContext
): ApiEntityPosition {
  if (ctx.coordinateSystem === 'gps' && ctx.anchor) {
    const gps = relativeToGps(
      { x: relative.x, y: relative.y, z: 0 },
      ctx.anchor
    );
    return {
      latitude: roundDegrees(gps.lat),
      longitude: roundDegrees(gps.lon),
      heightM: roundMeters(relative.z),
    };
  }
  return {
    xM: roundMeters(relative.x),
    yM: roundMeters(relative.y),
    heightM: roundMeters(relative.z),
  };
}

export function toPoint2D(
  relative: { x: number; y: number },
  ctx: ApiCoordinateContext
): ApiPoint2D {
  if (ctx.coordinateSystem === 'gps' && ctx.anchor) {
    const gps = relativeToGps({ x: relative.x, y: relative.y, z: 0 }, ctx.anchor);
    return {
      latitude: roundDegrees(gps.lat),
      longitude: roundDegrees(gps.lon),
    };
  }
  return { xM: roundMeters(relative.x), yM: roundMeters(relative.y) };
}

function readGpsBounds(raw: unknown): ApiGpsBounds | null {
  const obj = asRecord(raw);
  if (!obj) return null;

  const latitudeMin = finite(obj['latitudeMin'] ?? obj['minLat'] ?? obj['south']);
  const latitudeMax = finite(obj['latitudeMax'] ?? obj['maxLat'] ?? obj['north']);
  const longitudeMin = finite(obj['longitudeMin'] ?? obj['minLon'] ?? obj['west']);
  const longitudeMax = finite(obj['longitudeMax'] ?? obj['maxLon'] ?? obj['east']);
  if (
    latitudeMin == null ||
    latitudeMax == null ||
    longitudeMin == null ||
    longitudeMax == null ||
    latitudeMin >= latitudeMax ||
    longitudeMin >= longitudeMax
  ) {
    return null;
  }
  return { latitudeMin, latitudeMax, longitudeMin, longitudeMax };
}

export function readHistoryGeoBBox(
  map: unknown
): { south: number; west: number; north: number; east: number } | null {
  const mapObj = asRecord(map);
  if (!mapObj) return null;
  const mapSource = asRecord(mapObj['mapSource']);
  const gis = asRecord(mapSource?.['gis']);
  const bounds =
    readGpsBounds(mapObj['gpsBounds']) ??
    readGpsBounds(gis?.['bbox']) ??
    readGpsBounds(mapSource?.['bbox']);
  if (!bounds) return null;
  return {
    south: bounds.latitudeMin,
    west: bounds.longitudeMin,
    north: bounds.latitudeMax,
    east: bounds.longitudeMax,
  };
}

export function readHistoryMapKind(map: unknown): ApiMapKind {
  const mapObj = asRecord(map);
  const mapSource = asRecord(mapObj?.['mapSource']);
  if (mapSource?.['glb'] || mapSource?.['type'] === 'glb') return 'glb';
  if (mapSource?.['local'] || mapSource?.['type'] === 'local') return 'local';
  if (mapSource?.['gis'] || mapSource?.['type'] === 'gis') return 'gis';
  return 'local';
}

/** 由 gpsBounds 反推東西長、南北寬（公尺），歷史回讀沒有 length/width 時使用。 */
export function fieldSizeFromGpsBounds(bounds: unknown): { length: number; width: number } | null {
  const parsed = readGpsBounds(bounds);
  if (!parsed) return null;
  const anchor: GpsAnchor = {
    originLat: parsed.latitudeMin,
    originLon: parsed.longitudeMin,
    originAlt: 0,
  };
  const rel = gpsToRelative(
    { lat: parsed.latitudeMax, lon: parsed.longitudeMax, alt: 0 },
    anchor
  );
  return { length: Math.max(0, rel.x), width: Math.max(0, rel.y) };
}

function readAnchor(payload: Record<string, unknown>, bounds: ApiGpsBounds | null): GpsAnchor | null {
  const explicit = asRecord(payload['gpsAnchor']);
  const lat = finite(explicit?.['originLat'] ?? payload['gpsOriginLat']);
  const lon = finite(explicit?.['originLon'] ?? payload['gpsOriginLon']);
  if (lat != null && lon != null) {
    const alt = finite(explicit?.['originAlt'] ?? payload['gpsOriginAlt']) ?? 0;
    return { originLat: lat, originLon: lon, originAlt: alt };
  }
  if (!bounds) return null;
  return { originLat: bounds.latitudeMin, originLon: bounds.longitudeMin, originAlt: 0 };
}

function detectMapKind(payload: Record<string, unknown>, mapSrc: Record<string, unknown>): ApiMapKind {
  const hinted = String(payload['fieldMapSource'] ?? '').toLowerCase();
  const mapSource = asRecord(payload['mapSource'] ?? mapSrc['mapSource']);
  if (hinted === 'glb' || mapSource?.['glb'] || mapSource?.['type'] === 'glb') return 'glb';
  if (hinted === 'local' || mapSource?.['local'] || mapSource?.['type'] === 'local') return 'local';
  if (hinted === 'gis' || mapSource?.['gis'] || mapSource?.['type'] === 'gis') return 'gis';
  return 'local';
}

function boundsFromAnchor(anchor: GpsAnchor, length: number, width: number): ApiGpsBounds | null {
  if (!(length > 0) || !(width > 0)) return null;
  const ne = relativeToGps({ x: length, y: width, z: 0 }, anchor);
  const latitudeMin = Math.min(anchor.originLat, ne.lat);
  const latitudeMax = Math.max(anchor.originLat, ne.lat);
  const longitudeMin = Math.min(anchor.originLon, ne.lon);
  const longitudeMax = Math.max(anchor.originLon, ne.lon);
  if (latitudeMin >= latitudeMax || longitudeMin >= longitudeMax) return null;
  return { latitudeMin, latitudeMax, longitudeMin, longitudeMax };
}

export function resolveApiCoordinateContext(payload: Record<string, unknown>): ApiCoordinateContext {
  const mapSrc = asRecord(payload['map']) ?? {};
  const mapSource = asRecord(payload['mapSource'] ?? mapSrc['mapSource']);
  const gis = asRecord(mapSource?.['gis']);
  let gpsBounds =
    readGpsBounds(payload['gpsBounds']) ??
    readGpsBounds(mapSrc['gpsBounds']) ??
    readGpsBounds(gis?.['bbox']) ??
    readGpsBounds(mapSource?.['bbox']);

  const length = finite(payload['width'] ?? mapSrc['length']) ?? 0;
  const width = finite(payload['height'] ?? mapSrc['width']) ?? 0;
  let anchor = readAnchor(payload, gpsBounds);
  if (!gpsBounds && anchor) {
    gpsBounds = boundsFromAnchor(anchor, length, width);
  }
  if (!anchor && gpsBounds) {
    anchor = readAnchor(payload, gpsBounds);
  }

  let mapKind = detectMapKind(payload, mapSrc);
  if ((mapKind === 'gis' || mapKind === 'glb') && !gpsBounds) {
    mapKind = 'local';
  }

  const requested = String(payload['coordinateSystem'] ?? mapSrc['coordinateSystem'] ?? '').toLowerCase();
  let coordinateSystem: ApiCoordinateSystem = 'cartesian';
  if (mapKind !== 'local') {
    coordinateSystem = requested === 'cartesian' ? 'cartesian' : 'gps';
  }
  if (coordinateSystem === 'gps' && !anchor) {
    coordinateSystem = 'cartesian';
    mapKind = gpsBounds ? mapKind : 'local';
  }

  return { coordinateSystem, anchor, mapKind, gpsBounds };
}

function publicMapSource(
  payload: Record<string, unknown>,
  mapSrc: Record<string, unknown>,
  kind: ApiMapKind
): Record<string, unknown> {
  const mapSource = asRecord(payload['mapSource'] ?? mapSrc['mapSource']);
  if (kind === 'glb') {
    const nested = asRecord(mapSource?.['glb']);
    return {
      type: 'glb',
      assetId: nested?.['assetId'] ?? mapSource?.['assetId'] ?? null,
      url: nested?.['url'] ?? mapSource?.['url'] ?? null,
    };
  }
  if (kind === 'gis') {
    const nested = asRecord(mapSource?.['gis']);
    const provider = String(nested?.['provider'] ?? mapSource?.['provider'] ?? 'openstreetmap').trim();
    return { type: 'gis', provider: provider || 'openstreetmap' };
  }
  return { type: 'local' };
}

export function buildPublicMapRecord(
  payload: Record<string, unknown>,
  taskName: string,
  ctx: ApiCoordinateContext,
  extras: { floorInfo: unknown; height: unknown; resolution: number; protocol: string }
): Record<string, unknown> {
  const mapSrc = asRecord(payload['map']) ?? {};
  const map: Record<string, unknown> = {
    mapName: String(payload['mapName'] ?? mapSrc['mapName'] ?? taskName ?? 'Untitled'),
    coordinateSystem: ctx.coordinateSystem,
    protocol: extras.protocol,
    resolution: extras.resolution,
    floorInfo: extras.floorInfo,
    height: extras.height,
    mapSource: publicMapSource(payload, mapSrc, ctx.mapKind),
  };

  if (ctx.mapKind === 'local' || !ctx.gpsBounds) {
    const length = finite(payload['width'] ?? mapSrc['length']) ?? 0;
    const width = finite(payload['height'] ?? mapSrc['width']) ?? 0;
    map['coordinateSystem'] = 'cartesian';
    map['length'] = length > 0 ? length : 0;
    map['width'] = width > 0 ? width : 0;
    map['mapSource'] = { type: 'local' };
    return map;
  }

  map['gpsBounds'] = {
    latitudeMin: ctx.gpsBounds.latitudeMin,
    latitudeMax: ctx.gpsBounds.latitudeMax,
    longitudeMin: ctx.gpsBounds.longitudeMin,
    longitudeMax: ctx.gpsBounds.longitudeMax,
  };
  return map;
}

function installationOf(raw: unknown, nested?: unknown): string {
  const direct = String(raw ?? '').trim();
  if (INSTALLATIONS.has(direct)) return direct;
  const fromNested = String(asRecord(nested)?.['installation'] ?? '').trim();
  return INSTALLATIONS.has(fromNested) ? fromNested : 'Customized';
}

function alreadyPoint2D(raw: unknown, ctx: ApiCoordinateContext): ApiPoint2D | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  if (ctx.coordinateSystem === 'gps') {
    const latitude = finite(obj['latitude']);
    const longitude = finite(obj['longitude']);
    if (latitude != null && longitude != null) {
      return { latitude: roundDegrees(latitude), longitude: roundDegrees(longitude) };
    }
  }
  const xM = finite(obj['xM']);
  const yM = finite(obj['yM']);
  if (ctx.coordinateSystem === 'cartesian' && xM != null && yM != null) {
    return { xM: roundMeters(xM), yM: roundMeters(yM) };
  }
  return null;
}

function rewritePoint2D(raw: unknown, ctx: ApiCoordinateContext): ApiPoint2D | null {
  const existing = alreadyPoint2D(raw, ctx);
  if (existing) return existing;
  const rel = readRelativePoint2D(raw, ctx.anchor);
  if (!rel) return null;
  return toPoint2D(rel, ctx);
}

function rewriteEntityPosition(raw: unknown, ctx: ApiCoordinateContext): ApiEntityPosition {
  const obj = asRecord(raw);
  if (ctx.coordinateSystem === 'gps' && obj) {
    const latitude = finite(obj['latitude']);
    const longitude = finite(obj['longitude']);
    if (latitude != null && longitude != null) {
      return {
        latitude: roundDegrees(latitude),
        longitude: roundDegrees(longitude),
        heightM: roundMeters(finite(obj['heightM']) ?? 0),
      };
    }
  }
  if (ctx.coordinateSystem === 'cartesian' && obj) {
    const xM = finite(obj['xM']);
    const yM = finite(obj['yM']);
    if (xM != null && yM != null) {
      return {
        xM: roundMeters(xM),
        yM: roundMeters(yM),
        heightM: roundMeters(finite(obj['heightM']) ?? 0),
      };
    }
  }
  const rel = readRelativeMeters(raw, ctx.anchor) ?? { x: 0, y: 0, z: 0 };
  return toEntityPosition(rel, ctx);
}

function rewriteShape(raw: unknown, ctx: ApiCoordinateContext): Record<string, unknown> {
  const source = asRecord(raw) ?? {};
  const vertices = (Array.isArray(source['vertices']) ? source['vertices'] : [])
    .map((point) => rewritePoint2D(point, ctx))
    .filter((point): point is ApiPoint2D => !!point);
  const center = rewritePoint2D(source['rotateCenter'], ctx) ?? vertices[0] ?? toPoint2D({ x: 0, y: 0 }, ctx);
  return {
    id: finite(source['id'] ?? source['ID']) ?? 0,
    vertices,
    verticesRotated: source['verticesRotated'] !== false,
    radius: finite(source['radius']) ?? 0,
    rotateAngle: finite(source['rotateAngle']) ?? 0,
    rotateCenter: center,
  };
}

function rewriteAntenna(raw: unknown, index: number, ctx: ApiCoordinateContext): Record<string, unknown> {
  const source = asRecord(raw) ?? {};
  const positionRaw = source['position'];
  const explicitModel = finite(source['modelId']);
  const legacyId = finite(source['id'] ?? source['ID']);
  const modelId = explicitModel ?? legacyId ?? index + 1;
  const id = explicitModel != null ? (legacyId ?? index + 1) : index + 1;
  const angle = asRecord(source['angle']) ?? {};
  return {
    id,
    modelId,
    floorId: finite(source['floorId']) ?? 1,
    position: rewriteEntityPosition(positionRaw, ctx),
    installation: installationOf(source['installation'], positionRaw),
    gain: finite(source['gain']) ?? 0,
    ulFrequency: finite(source['ulFrequency']) ?? 0,
    dlFrequency: finite(source['dlFrequency']) ?? 0,
    angle: {
      thetaDeg: finite(angle['thetaDeg'] ?? angle['theta']) ?? 0,
      phiDeg: finite(angle['phiDeg'] ?? angle['phi']) ?? 0,
      fixed: !!angle['fixed'],
    },
  };
}

function rewriteCandidateAntenna(raw: unknown): { modelId: number; frequency: number } | null {
  const source = asRecord(raw);
  if (!source) return null;
  const modelFromScalar = finite(source['modelId']);
  const idList = Array.isArray(source['id']) ? source['id'] : [];
  const freqList = Array.isArray(source['frequency']) ? source['frequency'] : null;
  const modelId = modelFromScalar ?? finite(idList[0]);
  const frequency = freqList ? finite(freqList[0]) : finite(source['frequency']);
  if (modelId == null || modelId <= 0 || frequency == null) return null;
  return { modelId, frequency };
}

function rewriteCandidateItem(raw: unknown, index: number, ctx: ApiCoordinateContext): Record<string, unknown> | null {
  const source = asRecord(raw);
  if (!source) return null;
  const horizontal = source['position'] ?? source['coordinate'] ?? source;
  if (!alreadyPoint2D(horizontal, ctx) && !readRelativeMeters(horizontal, ctx.anchor)) {
    return null;
  }
  const position = rewriteEntityPosition(horizontal, ctx);
  const id = finite(source['id']) ?? index + 1;
  return {
    id,
    ...position,
    installation: installationOf(source['installation'], source['position']),
    floorId: finite(source['floorId']) ?? 1,
  };
}

function rewriteCandidatePool(raw: unknown, ctx: ApiCoordinateContext): Record<string, unknown> {
  const source = asRecord(raw) ?? {};
  const position = (Array.isArray(source['position']) ? source['position'] : [])
    .map((item, index) => rewriteCandidateItem(item, index, ctx))
    .filter((item): item is Record<string, unknown> => !!item);
  if (position.length === 0) {
    return { position: [] };
  }
  const antenna = rewriteCandidateAntenna(source['antenna']);
  return antenna ? { position, antenna } : { position };
}

function rewriteTransmitter(raw: unknown, index: number, ctx: ApiCoordinateContext): Record<string, unknown> {
  const source = asRecord(raw) ?? {};
  const antennas = (Array.isArray(source['antenna']) ? source['antenna'] : []).map((item, antennaIndex) =>
    rewriteAntenna(item, antennaIndex, ctx)
  );
  const next: Record<string, unknown> = {
    ...source,
    id: finite(source['id'] ?? source['ID']) ?? index + 1,
    floorId: finite(source['floorId']) ?? 1,
    position: rewriteEntityPosition(source['position'], ctx),
    antenna: antennas,
  };
  delete next['ID'];
  return next;
}

function rewriteTransmitterList(raw: unknown, ctx: ApiCoordinateContext, defaultKey: string, candidateKey: string): Record<string, unknown> {
  const source = asRecord(raw) ?? {};
  const defaults = Array.isArray(source[defaultKey]) ? (source[defaultKey] as unknown[]) : [];
  return {
    [defaultKey]: defaults.map((item, index) => rewriteTransmitter(item, index, ctx)),
    [candidateKey]: rewriteCandidatePool(source[candidateKey], ctx),
  };
}

function rewriteDefaultRis(raw: unknown, index: number, ctx: ApiCoordinateContext): Record<string, unknown> | null {
  const source = asRecord(raw);
  if (!source) return null;
  const explicitModel = finite(source['modelId']);
  const legacyLibraryId = finite(source['risId'] ?? source['risID']);
  const modelId = explicitModel ?? legacyLibraryId;
  if (modelId == null || modelId <= 0) return null;
  const id = finite(source['id']) ?? index + 1;
  const angle = asRecord(source['angle']);
  return {
    id,
    modelId,
    floorId: finite(source['floorId']) ?? 1,
    position: rewriteEntityPosition(
      source['position'] ?? source['location'] ?? source,
      ctx
    ),
    profileId: finite(source['profileId'] ?? source['profileID']) ?? 0,
    angle: {
      phiDeg: finite(angle?.['phiDeg']) ?? invertAzimuth(finite(source['insHorizontal']) ?? 0),
      thetaDeg: finite(angle?.['thetaDeg']) ?? 90 + (finite(source['insVertical']) ?? 0),
    },
  };
}

/** East is zero in both frames. The editor measures clockwise, the API counterclockwise. */
export function invertAzimuth(degrees: number): number {
  return ((-degrees % 360) + 360) % 360;
}

export function readRisInstallationAngles(item: { angle?: { phiDeg?: number; thetaDeg?: number }; insHorizontal?: number; insVertical?: number }) {
  return {
    insHorizontal: item.angle?.phiDeg != null ? invertAzimuth(item.angle.phiDeg) : Number(item.insHorizontal ?? 0),
    insVertical: item.angle?.thetaDeg != null ? item.angle.thetaDeg - 90 : Number(item.insVertical ?? 0),
  };
}

/** Candidate RIS 與 default 一樣使用巢狀 position，不能把座標攤到同一層。 */
function rewriteCandidateRis(raw: unknown, index: number, ctx: ApiCoordinateContext): Record<string, unknown> | null {
  return rewriteDefaultRis(raw, index, ctx);
}

function rewriteUe(raw: unknown, index: number, ctx: ApiCoordinateContext): Record<string, unknown> | null {
  const source = asRecord(raw);
  if (!source) return null;
  return {
    id: finite(source['id']) ?? index + 1,
    ...(source['floorId'] != null && { floorId: finite(source['floorId']) ?? 1 }),
    position: rewriteEntityPosition(source['position'], ctx),
    rxGain: finite(source['rxGain']) ?? 0,
  };
}

function rewriteObstacle(raw: unknown, ctx: ApiCoordinateContext): Record<string, unknown> | null {
  const source = asRecord(raw);
  if (!source) return null;
  const shape = finite(source['shape']) ?? 0;
  const entity: Record<string, unknown> = {
    floorId: finite(source['floorId']) ?? 1,
    position: rewriteEntityPosition(source['position'], ctx),
    obstHeight: finite(source['obstHeight']) ?? 0,
    angle: finite(source['angle']) ?? 0,
    ...(source['materialId'] != null && { materialId: finite(source['materialId']) }),
    shape,
    color: source['color'] ?? '#73805c',
    name: source['name'] ?? null,
  };
  if (shape !== 4) {
    if (source['obstLength'] != null) entity['obstLength'] = finite(source['obstLength']) ?? 0;
    if (source['obstWidth'] != null) entity['obstWidth'] = finite(source['obstWidth']) ?? 0;
    return entity;
  }
  const footprint = (Array.isArray(source['footprintPoints']) ? source['footprintPoints'] : [])
    .map((point) => rewritePoint2D(point, ctx))
    .filter((point): point is ApiPoint2D => !!point);
  if (footprint.length >= 3) {
    entity['footprintPoints'] = footprint;
  }
  return entity;
}

function rewriteRegionList(raw: unknown, ctx: ApiCoordinateContext, idKey: 'regionId' | 'subfieldId'): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const source = asRecord(item);
      if (!source) return null;
      const id = finite(source[idKey]);
      if (id == null) return null;
      const next: Record<string, unknown> = {
        ...source,
        [idKey]: id,
        floorId: finite(source['floorId']) ?? 1,
        shape: rewriteShape(source['shape'], ctx),
      };
      return next;
    })
    .filter((item): item is Record<string, unknown> => !!item);
}

/** 把已組好的 task body 收成報告第 1～5 節的公開座標形狀。 */
export function applyPublicCoordinates<T extends Record<string, unknown>>(
  payload: T,
  ctx: ApiCoordinateContext
): T {
  const field = asRecord(payload['field']);
  const nextField = field
    ? {
        ...field,
        regionalDivision: rewriteRegionList(field['regionalDivision'], ctx, 'regionId'),
        subfieldList: rewriteRegionList(field['subfieldList'], ctx, 'subfieldId'),
      }
    : field;

  const ris = asRecord(payload['risList']);
  const nextRis = ris
    ? {
        defaultRis: (Array.isArray(ris['defaultRis']) ? ris['defaultRis'] : [])
          .map((item, index) => rewriteDefaultRis(item, index, ctx))
          .filter((item): item is Record<string, unknown> => !!item),
        candidateRis: (Array.isArray(ris['candidateRis']) ? ris['candidateRis'] : [])
          .map((item, index) => rewriteCandidateRis(item, index, ctx))
          .filter((item): item is Record<string, unknown> => !!item),
      }
    : ris;

  const ueList = Array.isArray(payload['ueList'])
    ? payload['ueList']
        .map((item, index) => rewriteUe(item, index, ctx))
        .filter((item): item is Record<string, unknown> => !!item)
    : payload['ueList'];

  const obstacleList = Array.isArray(payload['obstacleList'])
    ? payload['obstacleList']
        .map((item) => rewriteObstacle(item, ctx))
        .filter((item): item is Record<string, unknown> => !!item)
    : payload['obstacleList'];

  const result = {
    ...payload,
    ...(nextField ? { field: nextField } : {}),
    bsList: rewriteTransmitterList(payload['bsList'], ctx, 'defaultBs', 'candidateBs'),
    apList: rewriteTransmitterList(payload['apList'], ctx, 'defaultAp', 'candidateAp'),
    ...(nextRis ? { risList: nextRis } : {}),
    ueList,
    obstacleList,
  };
  validateTaskEntityIds(result);
  return result;
}

function directGps(raw: unknown): { lat: number; lon: number; height: number } | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  if (obj['coordinate'] != null) return directGps(obj['coordinate']);
  const lat = finite(obj['latitude'] ?? obj['lat']);
  const lon = finite(obj['longitude'] ?? obj['lon']);
  if (lat == null || lon == null) return null;
  return {
    lat,
    lon,
    height: finite(obj['heightM'] ?? obj['alt'] ?? obj['z']) ?? 0,
  };
}

function positionSources(raw: unknown): unknown[] {
  const row = asRecord(raw);
  if (!row) return raw == null ? [] : [raw];
  const sources: unknown[] = [];
  if (row['position'] != null) sources.push(row['position']);
  if (row['coordinate'] != null) sources.push(row['coordinate']);
  sources.push(row);
  const antennas = Array.isArray(row['antenna'])
    ? row['antenna']
    : row['antenna'] != null
      ? [row['antenna']]
      : [];
  for (const antenna of antennas) {
    const item = asRecord(antenna);
    if (item?.['position'] != null) sources.push(item['position']);
  }
  return sources;
}

/** 場域物件座標。高度與相對座標以公尺表示。 */
export function formatSiteCoordinate(
  raw: unknown,
  mode: 'relative' | 'gps',
  anchor: GpsAnchor | null,
  includeHeight = true,
  localize: UiText = sourceText,
): string {
  const meters = (value: number) => (Number.isFinite(value) ? value.toFixed(2) : '—');
  for (const source of positionSources(raw)) {
    const gps = directGps(source);
    const relative = readRelativeMeters(source, anchor);
    if (mode === 'gps') {
      const point = gps ?? (relative && anchor ? relativeToGps(relative, anchor) : null);
      if (point) {
        const horizontal = localize('經緯度 {{lat}}, {{lon}}', { lat: point.lat.toFixed(5), lon: point.lon.toFixed(5) });
        return includeHeight ? localize('{{coordinates}}，高度 {{height}} 公尺', { coordinates: horizontal, height: meters(gps?.height ?? relative?.z ?? 0) }) : horizontal;
      }
      continue;
    }
    if (relative) {
      return localize('相對座標 {{x}}, {{y}}, {{z}} 公尺', { x: meters(relative.x), y: meters(relative.y), z: meters(relative.z) });
    }
  }
  return '—';
}

export function stationGpsLocations(row: unknown, anchor: GpsAnchor | null, localize: UiText = sourceText): { station: string; antennas: string[]; antennaIds: number[] } {
  const station = formatSiteCoordinate(row, 'gps', anchor, false, localize);
  const antenna = asRecord(row)?.['antenna'];
  const mounted = Array.isArray(antenna) ? antenna : antenna ? [antenna] : [];
  const antennas = mounted.map((item) => {
    const data = asRecord(item);
    const position = data?.['position'] ?? data?.['coordinate'];
    if (position != null) return formatSiteCoordinate(position, 'gps', anchor, false, localize);
    const location = formatSiteCoordinate(item, 'gps', anchor, false, localize);
    return location === '—' ? station : location;
  });
  const antennaIds = mounted.map((item, index) => {
    const data = asRecord(item);
    return finite(data?.['id'] ?? data?.['ID']) ?? index + 1;
  });
  return { station, antennas, antennaIds };
}
