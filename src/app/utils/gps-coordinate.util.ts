/**
 * 場域相對座標（公尺，原點在場域西南角 / 相對 0,0,0）與 WGS84 GPS 的換算。
 * 平面距離使用與 MapCoordinateService 相同的 Web Mercator。
 * x：向東，y：向北，z：高於原點海拔。
 */

const EARTH_RADIUS_M = 6378137;
const MAX_LAT = 85.05112878;

export type GpsAnchor = {
  originLat: number;
  originLon: number;
  originAlt: number;
};

export type RelativeMeters = {
  x: number;
  y: number;
  z: number;
};

export type GpsPosition = {
  lat: number;
  lon: number;
  alt: number;
};

export function gpsAnchorFromSettings(settings: {
  gpsOriginLat: number | null;
  gpsOriginLon: number | null;
  gpsOriginAlt: number | null;
}): GpsAnchor | null {
  const { gpsOriginLat, gpsOriginLon, gpsOriginAlt } = settings;
  if (gpsOriginLat == null || gpsOriginLon == null) return null;
  const originLat = Number(gpsOriginLat);
  const originLon = Number(gpsOriginLon);
  const originAlt = Number(gpsOriginAlt);
  if (!Number.isFinite(originLat) || !Number.isFinite(originLon)) return null;
  return { originLat, originLon, originAlt: Number.isFinite(originAlt) ? originAlt : 0 };
}

function lonToMercX(lonDeg: number): number {
  return EARTH_RADIUS_M * ((lonDeg * Math.PI) / 180);
}

function mercXToLon(mercX: number): number {
  return (mercX / EARTH_RADIUS_M) * (180 / Math.PI);
}

function latToMercY(latDeg: number): number {
  const lat = Math.max(Math.min(latDeg, MAX_LAT), -MAX_LAT);
  const latRad = (lat * Math.PI) / 180;
  return EARTH_RADIUS_M * Math.log(Math.tan(Math.PI / 4 + latRad / 2));
}

function mercYToLat(mercY: number): number {
  const latRad = 2 * Math.atan(Math.exp(mercY / EARTH_RADIUS_M)) - Math.PI / 2;
  return (latRad * 180) / Math.PI;
}

export function measureGpsBounds(bounds: { south: number; west: number; north: number; east: number }): {
  widthM: number;
  heightM: number;
} {
  return {
    widthM: Math.abs(lonToMercX(bounds.east) - lonToMercX(bounds.west)),
    heightM: Math.abs(latToMercY(bounds.north) - latToMercY(bounds.south)),
  };
}

/** 由場域中心與東西／南北尺寸反推相對座標原點（西南角）。 */
export function anchorFromFieldCenter(params: {
  centerLat: number;
  centerLon: number;
  lengthMeters: number;
  widthMeters: number;
  originAlt?: number;
}): GpsAnchor {
  const halfEast = Number(params.lengthMeters) / 2;
  const halfNorth = Number(params.widthMeters) / 2;
  return {
    originLon: mercXToLon(lonToMercX(params.centerLon) - halfEast),
    originLat: mercYToLat(latToMercY(params.centerLat) - halfNorth),
    originAlt: Number.isFinite(params.originAlt) ? Number(params.originAlt) : 0,
  };
}

export function relativeToGps(relative: RelativeMeters, anchor: GpsAnchor): GpsPosition {
  return {
    lon: mercXToLon(lonToMercX(anchor.originLon) + Number(relative.x || 0)),
    lat: mercYToLat(latToMercY(anchor.originLat) + Number(relative.y || 0)),
    alt: Number(anchor.originAlt || 0) + Number(relative.z || 0),
  };
}

export function gpsToRelative(gps: GpsPosition, anchor: GpsAnchor): RelativeMeters {
  return {
    x: lonToMercX(gps.lon) - lonToMercX(anchor.originLon),
    y: latToMercY(gps.lat) - latToMercY(anchor.originLat),
    z: Number(gps.alt || 0) - Number(anchor.originAlt || 0),
  };
}
