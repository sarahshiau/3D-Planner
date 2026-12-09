import { AbstractMesh, type TransformNode } from '@babylonjs/core';
import type { FieldRow, ObstacleFieldRow } from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import type { SceneCoord3D } from '../../../utils/field-coordinate.util';
import { isGisBasicObstacle, readBasicObstaclePatch } from './gis-basic-obstacle-sync';
import { fieldScenePosePatch } from './field-scene-pose';
import { isGisLandscapeObstacle, readLandscapeObstaclePatch } from './obstacle-model-geometry';
import { readGisObservationEdit } from './gis-observation-sync';
import { readGisZoneScenePatch } from './gis-zone-sync';

export type GisTransformReason = 'position' | 'rotation' | 'scale' | 'manual';

interface GisSceneFieldTransform {
  field: FieldDomainStoreService;
  owner: TransformNode;
  pickedMesh: AbstractMesh;
  row: FieldRow | undefined;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
  reason: GisTransformReason;
  updateBuilding(mesh: AbstractMesh, row: ObstacleFieldRow, reason: GisTransformReason): void;
}

export function commitGisSceneFieldTransform({
  field,
  owner,
  pickedMesh,
  row,
  origin,
  reason,
  updateBuilding,
}: GisSceneFieldTransform): void {
  if (!row) return;
  const includeDimensions = reason === 'scale' || reason === 'manual';
  const mesh = owner instanceof AbstractMesh ? owner : pickedMesh;
  switch (row.category) {
    case 'obstacle':
      if (isGisBasicObstacle(owner))
        field.updateObstacleGeometry(row.id, readBasicObstaclePatch(owner, origin, includeDimensions));
      else if (isGisLandscapeObstacle(owner))
        field.updateObstacleGeometry(
          row.id,
          readLandscapeObstaclePatch(owner, row, origin, includeDimensions),
        );
      else updateBuilding(pickedMesh, row, reason);
      break;
    case 'zone':
      field.updateZone(row.id, readGisZoneScenePatch(mesh, row, origin, reason));
      break;
    case 'observe': {
      const { position, rectangle } = readGisObservationEdit(mesh, row, origin, reason !== 'position');
      field.updateObserve(row.id, position, rectangle);
      break;
    }
    default: {
      const patch = fieldScenePosePatch(row, owner, origin);
      if (patch) field.updateRadioPose(row, patch);
    }
  }
}
