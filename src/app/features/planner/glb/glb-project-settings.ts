import type { FieldDomainState } from '../../../models/field-domain.model';
import type { ProjectMeta } from '../../../models/project-meta.model';
import type { FieldSizeMeters } from '../../../services/glb-bounds.service';
import {
  buildDefaultPathLossModelForNetwork,
  normalizeProjectNetworkType,
} from '../../../utils/default-path-loss-model.util';
import { createDefaultPublicSolverConfig } from '../../../utils/solver-config.util';
import type { FieldSettings } from '../field/field-settings';

const LEGACY_GLB_ZONE_PATH_LOSS_MODEL_ID = 12;

export class GlbProjectSettings {
  readonly state: FieldSettings = {
    projectName: 'GLB 匯入場域',
    length: 0,
    width: 0,
    height: 0,
    networkType: '5G',
    defaultPathLossModel: buildDefaultPathLossModelForNetwork('5G'),
    band: 'n79',
    wifiBand: '2.4GHz',
    fieldMapSource: 'glb',
    cutHeights: ['0.5', '1.5', '3'],
    heatmapGrid: '1x1',
    rsrpThreshold: -90,
    sinrThreshold: 15,
    solverConfig: createDefaultPublicSolverConfig(),
    gpsOriginLat: null,
    gpsOriginLon: null,
    gpsOriginAlt: 0,
  };
  defaultFieldSize: FieldSizeMeters | null = null;
  private fieldSizeLoadedFromProjectMeta = false;
  // Only new objects use this scale. Changing the field form leaves it unchanged until scene load.
  placementScale = 1;

  /** 新建專案（GLB）表單 meta → 場域設定（元件比例於 GLB 載入後另算）。 */
  applyDraft(meta: ProjectMeta): void {
    const name = String(meta?.projectName ?? '').trim();
    if (name) {
      this.state.projectName = name;
    }

    this.state.networkType = normalizeProjectNetworkType(meta?.networkType);

    const band = String(meta?.band ?? '').trim();
    if (band) {
      this.state.band = band;
    }

    const wifiBand = String(meta?.wifiBand ?? '').trim();
    if (wifiBand) {
      this.state.wifiBand = wifiBand;
    }

    this.state.fieldMapSource = 'glb';

    const sz = meta?.fieldSize ?? {};
    if (this.applyFieldSizeToSettings(sz)) {
      this.fieldSizeLoadedFromProjectMeta = true;
    }
  }

  useFileNameIfUnnamed(fileName: string): void {
    if (!this.state.projectName?.trim()) {
      this.state.projectName = fileName.replace(/\.glb$/i, '') || 'GLB 匯入場域';
    }
  }

  applyNativeSize({ x, y, z }: { x: number; y: number; z: number }): void {
    const native = {
      length: this.roundFieldDim(Math.max(0.01, x)),
      width: this.roundFieldDim(Math.max(0.01, z)),
      height: this.roundFieldDim(Math.max(0.01, y)),
    };
    if (!this.fieldSizeLoadedFromProjectMeta) this.applyFieldSizeToSettings(native);
    this.captureDefaultFieldSize(native);
    const { length, height, width } = this.state;
    if (!this.fieldSizeLoadedFromProjectMeta) {
      this.placementScale = 1;
      return;
    }
    // Match the model's scale on the axis that differs the most from the declared size.
    const ratios = [
      this.scaleRatio(native.length, length),
      this.scaleRatio(native.height, height),
      this.scaleRatio(native.width, width),
    ];
    this.placementScale = ratios.reduce((best, ratio) =>
      Math.abs(ratio - 1) > Math.abs(best - 1) ? ratio : best,
    );
  }

  resolveDefaultPathLossModelId(snapshot: FieldDomainState): number {
    const snapshotModelId = Number(
      (snapshot as FieldDomainState & { pathLossModelId?: number })?.pathLossModelId,
    );
    if (Number.isFinite(snapshotModelId)) {
      return snapshotModelId;
    }
    return LEGACY_GLB_ZONE_PATH_LOSS_MODEL_ID;
  }

  private applyFieldSizeToSettings(sz: Partial<FieldSizeMeters>): boolean {
    const length = Number(sz.length);
    const width = Number(sz.width);
    const height = Number(sz.height);
    let applied = false;

    if (Number.isFinite(length) && length > 0) {
      this.state.length = this.roundFieldDim(length);
      applied = true;
    }
    if (Number.isFinite(width) && width > 0) {
      this.state.width = this.roundFieldDim(width);
      applied = true;
    }
    if (Number.isFinite(height) && height > 0) {
      this.state.height = this.roundFieldDim(height);
      applied = true;
    }

    return applied;
  }

  private roundFieldDim(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private resolveDefaultFieldDim(value: number, fallback: number): number {
    if (Number.isFinite(value) && value > 0) {
      return this.roundFieldDim(value);
    }
    return this.roundFieldDim(fallback);
  }

  private captureDefaultFieldSize(fallback: FieldSizeMeters): void {
    this.defaultFieldSize = {
      length: this.resolveDefaultFieldDim(this.state.length, fallback.length),
      width: this.resolveDefaultFieldDim(this.state.width, fallback.width),
      height: this.resolveDefaultFieldDim(this.state.height, fallback.height),
    };
  }

  private scaleRatio(target: number, native: number): number {
    if (!Number.isFinite(native) || native <= 0 || !Number.isFinite(target) || target <= 0) {
      return 1;
    }
    return target / native;
  }
}
