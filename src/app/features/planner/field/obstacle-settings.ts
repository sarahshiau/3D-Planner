import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import {
  normalizeObstacleColorHex,
  resolveObstacleMaterialFields,
} from '../../../utils/obstacle-material.util';

export type ObstacleSettingsRow = Pick<ObstacleFieldRow, 'id'> &
  Partial<
    Pick<
      ObstacleFieldRow,
      | 'startHeight'
      | 'height'
      | 'width'
      | 'length'
      | 'angle'
      | 'color'
      | 'material'
      | 'materialId'
      | 'materialName'
      | 'materialDecay'
    >
  > & {
    category?: string;
  };

export interface ObstacleSettingsChange {
  rowId: string;
  startHeight: number;
  height: number;
  width: number;
  length: number;
  angle: number;
  color: string;
  materialId: number | null;
  materialName: string;
  materialDecay: number | null;
}

type RawObstacleSettings = Record<
  'startHeight' | 'obstacleHeight' | 'width' | 'length' | 'angle' | 'color',
  unknown
> &
  Pick<ObstacleSettingsChange, 'materialId'>;

export function prepareObstacleSettingsTarget(row: ObstacleFieldRow, building: boolean): ObstacleFieldRow {
  return {
    ...row,
    ...(building ? { shape: row.shape ?? 'building' } : {}),
    ...resolveObstacleMaterialFields(row),
  };
}

export function readObstacleSettingsForm(row: ObstacleSettingsRow) {
  const material = resolveObstacleMaterialFields(row);
  return {
    material,
    values: {
      startHeight: row.startHeight ?? 0,
      obstacleHeight: row.height ?? 0.8,
      width: row.width ?? 1,
      length: row.length ?? 1,
      angle: row.angle ?? 0,
      color: normalizeObstacleColorHex(row.color),
      materialId: material.materialId,
    },
  };
}

export function readObstacleSettingsChange(
  rowId: string,
  raw: RawObstacleSettings,
  selected: Pick<ObstacleSettingsChange, 'materialName' | 'materialDecay'>,
): ObstacleSettingsChange {
  const { materialId, materialName, materialDecay } = resolveObstacleMaterialFields({
    materialId: raw.materialId,
    ...selected,
  });
  return {
    rowId,
    startHeight: Number(raw.startHeight),
    height: Number(raw.obstacleHeight),
    width: Number(raw.width),
    length: Number(raw.length),
    angle: Number(raw.angle),
    color: normalizeObstacleColorHex(raw.color),
    materialId,
    materialName,
    materialDecay,
  };
}

export function obstacleSettingsPatch(target: ObstacleFieldRow, change: ObstacleSettingsChange) {
  const material = resolveObstacleMaterialFields({
    materialId: change.materialId,
    materialName: change.materialName || target.material,
    materialDecay: change.materialDecay,
  });
  return {
    startHeight: change.startHeight,
    height: change.height,
    width: change.width,
    length: change.length,
    angle: change.angle,
    color: normalizeObstacleColorHex(change.color || target.color),
    position: { x: target.x, y: target.y, z: change.startHeight },
    ...material,
    materialDecay: change.materialDecay ?? material.materialDecay,
  };
}
