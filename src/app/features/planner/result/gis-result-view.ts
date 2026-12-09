import type { SimulationTask } from '../../../services/gis-task-workflow.service';
import {
  FIXED_RANGE_BY_MODE,
  ResultHeatmapData,
  type DistributionMode,
  type HeatmapFrameOptions,
} from './result-heatmap-data';
import { normalizeProjectNetworkType } from '../../../utils/default-path-loss-model.util';
import {
  pickDefaultResultProtocol,
  resolveAvailableResultProtocols,
  type ComputeEngineMode,
  type normalizeCompleteCalcResultResponse,
  type ResultProtocolKey,
} from '../../../utils/result-payload.util';

type Result = ReturnType<typeof normalizeCompleteCalcResultResponse>;
type Metric = Exclude<DistributionMode, 'coverage'>;
type Range = { min: number; max: number };

export function resultProtocolForNetwork(network: unknown): ResultProtocolKey {
  return normalizeProjectNetworkType(network) === 'WiFi' ? 'Wi-Fi' : '5G';
}

export class GisResultView {
  private version = 0;
  private ranges: Record<Metric, Range> = { ...FIXED_RANGE_BY_MODE };
  private activeResult: Result = null;

  task: SimulationTask | null = null;
  protocol: ResultProtocolKey = '5G';
  protocols: ResultProtocolKey[] = ['5G'];
  engine: ComputeEngineMode = 'pathLoss';
  mode: DistributionMode = 'sinr';
  slice = 1.5;
  slices: number[] = [];
  threshold: 'rsrp_minus_120' | 'rsrp_minus_90' | 'sinr_15' = 'rsrp_minus_120';
  bannerRange: Range = { ...FIXED_RANGE_BY_MODE.sinr };

  get result(): Result {
    return this.activeResult;
  }

  activate(result: Result, network: unknown): number {
    this.invalidate();
    this.task = null;
    this.activeResult = result;
    this.protocols = resolveAvailableResultProtocols(result);
    const preferred = resultProtocolForNetwork(network);
    if (normalizeProjectNetworkType(network) === '5G') this.protocols = ['5G'];
    this.protocol = this.protocols.includes(preferred)
      ? preferred
      : pickDefaultResultProtocol(this.protocols);
    this.mode = 'sinr';
    this.engine = 'pathLoss';
    this.resetRanges();
    this.refreshSlices();
    return this.version;
  }

  invalidate(): void {
    this.version++;
  }

  isCurrent(version: number): boolean {
    return this.version === version;
  }

  discardPendingResult(version: number): void {
    if (!this.isCurrent(version)) return;
    this.invalidate();
    this.activeResult = null;
    this.task = null;
  }

  selection(protocol = this.protocol): ResultHeatmapData {
    return new ResultHeatmapData({ protocol, engine: this.engine, sliceHeight: this.slice });
  }

  selectProtocol(protocol: string): boolean {
    if (
      (protocol !== '5G' && protocol !== 'Wi-Fi') ||
      !this.protocols.includes(protocol) ||
      this.protocol === protocol
    ) {
      return false;
    }
    this.protocol = protocol;
    this.engine = 'pathLoss';
    this.refreshSlices();
    this.resetRanges();
    return true;
  }

  selectEngine(engine: ComputeEngineMode): void {
    this.engine = engine;
    if (engine === 'rayTracing' && this.mode !== 'sinr' && this.mode !== 'rsrp') this.mode = 'sinr';
    if (this.activeResult) {
      this.slices = this.selection().parseSliceHeightOptionsFromCompleteCalcResult(this.activeResult);
      if (this.slices.length && !this.slices.some((height) => Math.abs(height - this.slice) < 0.05)) {
        this.slice = this.slices[0];
      }
    }
    this.resetRanges();
  }

  selectMode(mode: string): void {
    this.mode =
      mode === 'sinr' || mode === 'ul_rate' || mode === 'dl_rate' || mode === 'coverage' ? mode : 'rsrp';
    this.resetRanges();
  }

  selectThreshold(threshold: string): void {
    this.threshold = threshold === 'rsrp_minus_90' || threshold === 'sinr_15' ? threshold : 'rsrp_minus_120';
  }

  range(mode: Metric): Range {
    return this.ranges[mode];
  }

  frameOptions(mode: DistributionMode): HeatmapFrameOptions {
    return { threshold: this.threshold, range: mode === 'coverage' ? undefined : this.range(mode) };
  }

  setManualRange(input: { min?: unknown; max?: unknown } | null): boolean {
    if (this.mode === 'coverage') return false;
    const min = Number(input?.min);
    const max = Number(input?.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) return false;
    this.restoreCachedRange(this.mode, { min, max });
    return true;
  }

  setBannerRange({ min, max }: Range): void {
    this.bannerRange = { min, max };
  }

  restoreCachedRange(mode: DistributionMode, range: Range): void {
    if (mode === 'coverage') return;
    this.ranges[mode] = { ...range };
    this.setBannerRange(range);
  }

  private refreshSlices(): void {
    if (!this.activeResult) return;
    this.slices = this.selection().parseSliceHeightOptionsFromCompleteCalcResult(this.activeResult);
    if (!this.slices.includes(this.slice)) this.slice = this.slices[0] ?? 1.05;
  }

  private resetRanges(): void {
    this.ranges = { ...FIXED_RANGE_BY_MODE };
    this.setBannerRange(this.mode === 'coverage' ? { min: 0, max: 1 } : this.range(this.mode));
  }
}
