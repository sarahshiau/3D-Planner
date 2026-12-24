import { GIS_SIMULATION_DEFAULTS } from './task-payload-defaults';
import { isWifiExistingBsProtocol } from '../../../models/existing-bs-defaults.helper';
import type { CommittedMapData } from '../../../models/committed-map-data.model';
import type { ExistingBsFieldRow } from '../../../models/field-domain.model';
import {
  buildDefaultPathLossModelForNetwork,
  is5gPathLossEnabled,
  isWifiPathLossEnabled,
  normalizeDefaultPathLossModel,
  normalizeProjectNetworkType,
  type ProjectNetworkType,
} from '../../../utils/default-path-loss-model.util';
import {
  anchorFromFieldCenter,
  gpsAnchorFromSettings,
  measureGpsBounds,
  type GpsAnchor,
} from '../../../utils/gps-coordinate.util';
import {
  createDefaultPublicSolverConfig,
  normalizePublicSolverConfig,
} from '../../../utils/solver-config.util';
import type { FieldSettings } from '../field/field-settings';
import type { GoalMode } from '../editing/editor-events';
import type { CommittedMapMeta } from './gis-project-task-snapshot';

interface GisProjectMeta {
  projectName?: unknown;
  networkType?: unknown;
  band?: unknown;
  wifiBand?: unknown;
  fieldMapSource?: unknown;
  fieldSize?: { length?: unknown; width?: unknown; height?: unknown };
  heatmapGrid?: unknown;
  cutHeights?: unknown;
  solverConfig?: unknown;
  defaultPathLossModel?: Partial<FieldSettings['defaultPathLossModel']>;
  rsrpThreshold?: unknown;
  sinrThreshold?: unknown;
}

type NetworkSettings = Pick<FieldSettings, 'networkType' | 'band' | 'wifiBand' | 'defaultPathLossModel'>;
export interface GisNetworkChange {
  readonly network: ProjectNetworkType;
  readonly stationIds: readonly string[];
}
export type GisPlacementRestriction = 'risLicense' | 'network' | 'simulation';

function round(value: number, scale: number): number {
  return Number.isFinite(value) ? Math.round(value * scale) / scale : 0;
}

export class GisProjectSettings {
  readonly field: FieldSettings = {
    projectName: '',
    networkType: '5G',
    defaultPathLossModel: buildDefaultPathLossModelForNetwork('5G'),
    band: '',
    wifiBand: '2.4GHz',
    fieldMapSource: 'gis',
    length: 0,
    width: 0,
    height: 0,
    cutHeights: ['1.05', '', ''],
    heatmapGrid: '4x4',
    rsrpThreshold: GIS_SIMULATION_DEFAULTS.rsrpThreshold,
    sinrThreshold: GIS_SIMULATION_DEFAULTS.sinrThreshold,
    solverConfig: createDefaultPublicSolverConfig(),
    gpsOriginLat: null,
    gpsOriginLon: null,
    gpsOriginAlt: 0,
  };

  private mapMeta: CommittedMapMeta | null = null;
  private gpsOriginCustomized = false;
  private pendingNetwork: {
    change: GisNetworkChange;
    before: NetworkSettings;
    after: NetworkSettings;
  } | null = null;

  get map(): CommittedMapMeta | null {
    return this.mapMeta;
  }

  taskName(sceneName: string): string {
    return String(this.field.projectName || sceneName || '未命名專案').trim();
  }

  rename(name: string): string | null {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return null;
    this.field.projectName = trimmed;
    return trimmed;
  }

  get coordinateDimensions(): { width: number; height: number } {
    return { width: Number(this.field.length), height: Number(this.field.width) };
  }

  get gpsAnchor(): GpsAnchor | null {
    return gpsAnchorFromSettings(this.field);
  }

  initialize(meta: GisProjectMeta | null, bbox: CommittedMapData['bbox'], coordinateSystem?: unknown): void {
    this.field.coordinateSystem =
      coordinateSystem === 'cartesian' || coordinateSystem === 'gps' ? coordinateSystem : undefined;
    this.pendingNetwork = null;
    if (meta) this.applyMeta(meta);
    this.applyBounds(bbox);
    if (!this.field.cutHeights?.some((value) => value != null && String(value).trim())) {
      this.field.cutHeights = ['1.05', '', ''];
    }
  }

  markGpsOriginEdited(): void {
    this.gpsOriginCustomized = true;
  }

  get networkChangePending(): boolean {
    return this.pendingNetwork !== null;
  }

  allowsPlacement(shapeId: string): boolean {
    const id = String(shapeId ?? '').toLowerCase();
    const network = normalizeProjectNetworkType(this.field.networkType);
    if (id === 'antenna_1') return is5gPathLossEnabled(network);
    if (id === 'das_antenna') return isWifiPathLossEnabled(network);
    return true;
  }

  placementRestriction(
    itemId: string,
    source: 'shape' | 'model',
    goalMode: GoalMode,
    canUseRis: boolean,
  ): GisPlacementRestriction | null {
    const key = itemId.toLowerCase();
    const ris =
      key === 'ris_panel' || key === 'ris_placeable' || (source === 'model' && key.startsWith('ris'));
    if (ris && !canUseRis) return 'risLicense';
    if (source === 'shape') return null;
    if (!this.allowsPlacement(itemId)) return 'network';
    if (goalMode === 'simulation' && (itemId === 'antenna_placeable' || itemId === 'ris_placeable'))
      return 'simulation';
    return null;
  }

  private incompatibleStations(rows: readonly ExistingBsFieldRow[], network: ProjectNetworkType): string[] {
    if (network !== 'WiFi') return [];
    return rows.filter((row) => !isWifiExistingBsProtocol(row.protocol)).map((row) => row.id);
  }

  prepareNetworkChange(
    network: ProjectNetworkType,
    stations: readonly ExistingBsFieldRow[],
  ): GisNetworkChange {
    const next = normalizeProjectNetworkType(network);
    const change = { network: next, stationIds: this.incompatibleStations(stations, next) };
    const before = this.pendingNetwork?.before ?? this.readNetwork();
    this.applyNetworkMeta({ networkType: next, band: before.band, wifiBand: before.wifiBand });
    this.pendingNetwork = { change, before, after: this.readNetwork() };
    return change;
  }

  completeNetworkChange(change: GisNetworkChange, confirmed: boolean): boolean {
    const pending = this.pendingNetwork;
    if (!pending || pending.change !== change) return false;
    this.pendingNetwork = null;
    this.applyNetwork(confirmed ? pending.after : pending.before);
    return confirmed;
  }

  private applyNetwork({ defaultPathLossModel, ...settings }: NetworkSettings): void {
    Object.assign(this.field, settings, { defaultPathLossModel: { ...defaultPathLossModel } });
  }

  private readNetwork(): NetworkSettings {
    const networkType = normalizeProjectNetworkType(this.field.networkType);
    return {
      networkType,
      band: String(this.field.band ?? ''),
      wifiBand: String(this.field.wifiBand ?? ''),
      defaultPathLossModel: {
        ...(this.field.defaultPathLossModel ?? buildDefaultPathLossModelForNetwork(networkType)),
      },
    };
  }

  private applyNetworkMeta(meta: GisProjectMeta): void {
    const field = this.field;
    const network = normalizeProjectNetworkType(meta.networkType);
    field.networkType = network;
    field.defaultPathLossModel = normalizeDefaultPathLossModel(meta.defaultPathLossModel, network);
    const fiveGBand = String(meta.band ?? '').trim();
    const fiveGBands =
      network === '5G+WiFi' ? ['n78', 'n79', 'n1', 'n41'] : ['n78', 'n79', 'n1', 'n41', 'n257', 'n258'];
    field.band = network === 'WiFi' ? '' : fiveGBands.includes(fiveGBand) ? fiveGBand : 'n78';
    const wifiBand = String(meta.wifiBand ?? meta.band ?? '').trim();
    const wifiBands = ['2.4GHz', '5GHz', '6GHz', '900MHz'];
    field.wifiBand = network === '5G' ? '' : wifiBands.includes(wifiBand) ? wifiBand : '2.4GHz';
  }

  private applyMeta(meta: GisProjectMeta): void {
    const field = this.field;
    field.projectName = String(meta.projectName ?? '');
    this.applyNetworkMeta(meta);
    field.fieldMapSource = meta.fieldMapSource === 'glb' ? 'glb' : 'gis';

    const size = meta.fieldSize ?? {};
    const height = Number(size.height);
    if (field.fieldMapSource === 'gis') {
      field.height = round(Number.isFinite(height) && height > 0 ? height : 3.5, 100);
    } else {
      field.length = round(Number(size.length), 100);
      field.width = round(Number(size.width), 100);
      field.height = round(height, 100);
    }

    const heatmapGrid = String(meta.heatmapGrid ?? '').trim();
    if (
      /^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/i.test(heatmapGrid) &&
      heatmapGrid.split(/x/i).every((v) => Number(v) > 0)
    )
      field.heatmapGrid = heatmapGrid;
    const heights = Array.isArray(meta.cutHeights)
      ? meta.cutHeights.map((value) => String(value ?? '').trim()).filter(Boolean)
      : [];
    if (heights.length) field.cutHeights = [heights[0], heights[1] ?? '', heights[2] ?? ''];
    field.solverConfig = normalizePublicSolverConfig(meta.solverConfig);

    const rsrp = Number(meta.rsrpThreshold);
    const sinr = Number(meta.sinrThreshold);
    if (Number.isFinite(rsrp)) field.rsrpThreshold = rsrp;
    if (Number.isFinite(sinr)) field.sinrThreshold = sinr;
  }

  private applyBounds(bbox: CommittedMapData['bbox']): void {
    const { widthM, heightM } = measureGpsBounds(bbox);
    const meta = (this.mapMeta = {
      bbox: { ...bbox },
      widthMeters: round(widthM, 100),
      heightMeters: round(heightM, 100),
      altitudeMeters: round(this.field.height, 100),
      centerLatitude: (bbox.south + bbox.north) / 2,
      centerLongitude: (bbox.west + bbox.east) / 2,
    });
    if (this.field.fieldMapSource === 'gis') {
      this.field.length = meta.widthMeters;
      this.field.width = meta.heightMeters;
    }
    if (this.gpsOriginCustomized) return;
    const anchor = anchorFromFieldCenter({
      centerLat: meta.centerLatitude,
      centerLon: meta.centerLongitude,
      lengthMeters: meta.widthMeters,
      widthMeters: meta.heightMeters,
      originAlt: this.field.gpsOriginAlt,
    });
    this.field.gpsOriginLat = round(anchor.originLat, 1e7);
    this.field.gpsOriginLon = round(anchor.originLon, 1e7);
  }
}
