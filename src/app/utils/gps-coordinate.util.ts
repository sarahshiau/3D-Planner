/**
 * 場域相對座標（公尺，原點在場域西南角 / 相對 0,0,0）與 WGS84 GPS 的換算。
 * 以場域原點緯度修正 Web Mercator 比例，場景單位為地面公尺。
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

// Local WGS84 radii of curvature relative to the spherical Web Mercator scale.
// Use the same two factors throughout a scene to keep tiles and footprints aligned.
export function groundScale(latitude: number): { east: number; north: number } {
  const angle = (Math.max(-MAX_LAT, Math.min(MAX_LAT, latitude)) * Math.PI) / 180;
  const flattening = 1 / 298.257223563;
  const eccentricitySquared = flattening * (2 - flattening);
  const v = 1 - eccentricitySquared * Math.sin(angle) ** 2;
  const east = Math.cos(angle) / Math.sqrt(v);
  return { east, north: east * (1 - eccentricitySquared) / v };
}

export function measureGpsBounds(bounds: { south: number; west: number; north: number; east: number }): {
  widthM: number;
  heightM: number;
} {
  const scale = groundScale(bounds.south);
  return {
    widthM: Math.abs(lonToMercX(bounds.east) - lonToMercX(bounds.west)) * scale.east,
    heightM: Math.abs(latToMercY(bounds.north) - latToMercY(bounds.south)) * scale.north,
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
  const originLat = params.centerLat - (halfNorth / EARTH_RADIUS_M) * (180 / Math.PI);
  const scale = groundScale(originLat);
  return {
    originLon: mercXToLon(lonToMercX(params.centerLon) - halfEast / scale.east),
    originLat: mercYToLat(latToMercY(params.centerLat) - halfNorth / scale.north),
    originAlt: Number.isFinite(params.originAlt) ? Number(params.originAlt) : 0,
  };
}

export function relativeToGps(relative: RelativeMeters, anchor: GpsAnchor): GpsPosition {
  const scale = groundScale(anchor.originLat);
  return {
    lon: mercXToLon(lonToMercX(anchor.originLon) + Number(relative.x || 0) / scale.east),
    lat: mercYToLat(latToMercY(anchor.originLat) + Number(relative.y || 0) / scale.north),
    alt: Number(anchor.originAlt || 0) + Number(relative.z || 0),
  };
}

export function gpsToRelative(gps: GpsPosition, anchor: GpsAnchor): RelativeMeters {
  const scale = groundScale(anchor.originLat);
  return {
    x: (lonToMercX(gps.lon) - lonToMercX(anchor.originLon)) * scale.east,
    y: (latToMercY(gps.lat) - latToMercY(anchor.originLat)) * scale.north,
    z: Number(gps.alt || 0) - Number(anchor.originAlt || 0),
  };
}
