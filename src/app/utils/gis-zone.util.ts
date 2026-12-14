import type { RegionalDivisionFieldRow, ZoneFieldRow } from '../models/field-domain.model';
import { buildRectangleVertices } from './field-rectangle.util';

export const GIS_ZONE_COLOR = 'hsl(110, 98%, 21%)';

export type GisZoneGeometry = Pick<ZoneFieldRow, 'x' | 'y' | 'length' | 'width' | 'angle'>;

type RegionGeometry = Pick<RegionalDivisionFieldRow, 'vertices' | 'rotateAngle' | 'rotateCenter'>;

export function gisZoneSceneObjectId(zone: Pick<ZoneFieldRow, 'meshId' | 'ownerMeshId'>): string | null {
  const id = zone.meshId ?? zone.ownerMeshId;
  return id == null ? null : String(id);
}

export function buildGisZoneRegionGeometry(zone: GisZoneGeometry): RegionGeometry {
  return {
    rotateCenter: [zone.x, zone.y],
    rotateAngle: zone.angle,
    vertices: buildRectangleVertices(zone.x, zone.y, zone.length, zone.width, zone.angle),
  };
}

export function transformGisZoneRegionGeometry(
  region: RegionGeometry,
  previous: GisZoneGeometry,
  next: GisZoneGeometry,
): RegionGeometry {
  const dx = next.x - previous.x;
  const dy = next.y - previous.y;
  const rotation = next.angle - previous.angle;
  if (rotation === 0 && next.length === previous.length && next.width === previous.width) {
    return {
      rotateCenter: [region.rotateCenter[0] + dx, region.rotateCenter[1] + dy],
      rotateAngle: region.rotateAngle,
      vertices: region.vertices.map(([x, y]) => [x + dx, y + dy]),
    };
  }

  const rotateAngle = region.rotateAngle + rotation;
  const oldRadians = (region.rotateAngle * Math.PI) / 180;
  const newRadians = (rotateAngle * Math.PI) / 180;
  const cosOld = Math.cos(oldRadians);
  const sinOld = Math.sin(oldRadians);
  const cosNew = Math.cos(newRadians);
  const sinNew = Math.sin(newRadians);
  const scaleX = previous.length > 0 ? next.length / previous.length : 1;
  const scaleY = previous.width > 0 ? next.width / previous.width : 1;

  // The editor handles rotate and resize about the mesh centre, which can differ from the saved pivot.
  const transform = ([x, y]: [number, number]): [number, number] => {
    const xOffset = x - previous.x;
    const yOffset = y - previous.y;
    const lx = (xOffset * cosOld + yOffset * sinOld) * scaleX;
    const ly = (-xOffset * sinOld + yOffset * cosOld) * scaleY;
    return [next.x + lx * cosNew - ly * sinNew, next.y + lx * sinNew + ly * cosNew];
  };
  return { rotateCenter: transform(region.rotateCenter), rotateAngle, vertices: region.vertices.map(transform) };
}
