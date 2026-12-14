import type { DefaultPathLossModel, ProjectNetworkType } from '../../../utils/default-path-loss-model.util';
import type { PublicSolverConfig } from '../../../utils/solver-config.util';
import type { ApiCoordinateSystem } from '../../../utils/api-coordinate.util';
import type { TaskSlices } from '../../../utils/task-input-compatibility';

export interface FieldSettings {
  projectName: string;
  networkType: ProjectNetworkType;
  defaultPathLossModel: DefaultPathLossModel;
  band: string;
  wifiBand: string;
  fieldMapSource: 'gis' | 'glb';
  coordinateSystem?: ApiCoordinateSystem;
  floorInfo?: Record<string, unknown>[];
  slice?: TaskSlices;
  length: number;
  width: number;
  height: number;
  cutHeights: [string, string, string];
  heatmapGrid: string;
  rsrpThreshold: number;
  sinrThreshold: number;
  solverConfig: PublicSolverConfig;
  /** Relative coordinate 0,0,0. A project can have no GPS origin. */
  gpsOriginLat: number | null;
  gpsOriginLon: number | null;
  gpsOriginAlt: number;
}
