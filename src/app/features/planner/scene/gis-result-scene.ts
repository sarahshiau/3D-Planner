import type { AbstractMesh, Scene } from '@babylonjs/core';
import type { FieldDomainState } from '../../../models/field-domain.model';
import { isAccessPointRow } from '../../../models/existing-bs-defaults.helper';
import type { SimulationTask } from '../../../services/gis-task-workflow.service';
import { LatestResultRender } from '../result/latest-result-render';
import { DIST_MODE_META, type DistributionMode } from '../result/result-heatmap-data';
import { isRayTracingOutputAvailable, type ComputeEngineMode } from '../../../utils/result-payload.util';
import type { ViewFilters } from '../editing/editor-events';
import { resultProtocolForNetwork, type GisResultView } from '../result/gis-result-view';
import type { GisHeatmapDiagnostics } from './gis-heatmap-diagnostics';
import type { GisHeatmapHover } from './gis-heatmap-hover';
import type { GisHeatmapPresentation, HeatmapFrame } from './gis-heatmap-presentation';
import type { LocalGisHeatmapResolution } from './gis-local-heatmap';
import type { GisResultRays } from './gis-result-rays';
import type { GisSceneObjects } from './gis-scene-objects';
import type { GisSuggestedInstalls } from './gis-suggested-installs';

type Result = GisResultView['result'];

interface ResultSurface {
  scene: Scene | null;
  floor: AbstractMesh | null;
  host?: HTMLElement;
  colorbar?: HTMLElement;
  editing: boolean;
}

interface ResultSceneContext {
  surface(): ResultSurface;
  field(): FieldDomainState;
  localResolution(): LocalGisHeatmapResolution;
  rayLocation(): Omit<Parameters<GisResultRays['show']>[0], 'result'> | null;
  suggestions(): Omit<Parameters<GisSuggestedInstalls['show']>[0], 'output' | 'protocol'>;
  publishResult(result: Result): void;
  updateView(): void;
}

export class GisResultScene {
  private readonly renders = new LatestResultRender();
  private ready = false;
  emptyHeatmap = false;
  private pendingActivation: number | null = null;

  constructor(
    private readonly view: GisResultView,
    private readonly heatmap: GisHeatmapPresentation,
    private readonly hover: GisHeatmapHover,
    private readonly tools: {
      rays: GisResultRays;
      suggested: GisSuggestedInstalls;
      diagnostics: GisHeatmapDiagnostics;
      objects: GisSceneObjects;
    },
    private readonly context: ResultSceneContext,
  ) {}

  get hasResult(): boolean {
    return this.ready;
  }

  whenIdle(): Promise<unknown> {
    return this.renders.whenIdle();
  }

  async activate(
    result: Result,
    task: SimulationTask,
    network: unknown,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (signal.aborted) return false;
    const { scene } = this.context.surface();
    if (!result || !scene) throw new Error('運算結果資料為空');
    this.discardActivation();
    this.renders.invalidate();
    this.tools.suggested.clear();
    this.clearFrame();
    this.tools.rays.clear();
    this.ready = false;
    const activation = this.view.activate(result, network);
    this.pendingActivation = activation;
    const current = () =>
      !signal.aborted && this.view.isCurrent(activation) && this.context.surface().scene === scene;
    let published = false;
    const publish = () => {
      if (!current()) return false;
      if (!published) {
        this.view.task = task;
        this.context.publishResult(result);
        this.pendingActivation = null;
        published = true;
      }
      return true;
    };
    const discard = () => this.discardActivation(activation);
    signal.addEventListener('abort', discard, { once: true });
    try {
      await this.renderBackend('sinr', { current, publish });
      if (!publish()) return false;
      this.ready = true;
      this.hover.track(scene);
      this.refreshSuggested();
      return true;
    } finally {
      signal.removeEventListener('abort', discard);
      discard();
    }
  }

  clear(): void {
    this.emptyHeatmap = false;
    this.discardActivation();
    this.view.invalidate();
    this.renders.invalidate();
    this.tools.rays.clear();
    this.leaveResultInteractions();
    const { scene, colorbar } = this.context.surface();
    this.heatmap.clearStrongest(scene);
    this.heatmap.reset(colorbar);
    this.ready = false;
  }

  private discardActivation(version = this.pendingActivation): void {
    if (version === null || this.pendingActivation !== version) return;
    this.pendingActivation = null;
    this.view.discardPendingResult(version);
  }

  resetToEdit(): void {
    this.clear();
    this.view.engine = 'pathLoss';
  }

  leaveResultInteractions(): void {
    this.hover.reset();
    this.tools.suggested.clear();
  }

  syncNetwork(network: unknown): void {
    if (this.context.surface().editing || (!this.ready && !this.view.result)) return;
    const protocol = resultProtocolForNetwork(network);
    if (!this.view.protocols.includes(protocol)) return;
    if (protocol !== this.view.protocol) {
      this.selectProtocol(protocol);
      return;
    }
    this.clearFrame();
    void this.refresh();
  }

  selectProtocol(protocol: string): void {
    const wasRayTracing = this.view.engine === 'rayTracing';
    if (!this.view.selectProtocol(protocol)) return;
    if (wasRayTracing) this.tools.rays.clear();
    this.refreshSuggested();
    this.clearFrame();
    void this.refresh();
  }

  selectEngine(engine: ComputeEngineMode, canUseRayTracing: boolean): void {
    if (engine === this.view.engine) return;
    if (engine === 'rayTracing' && (!canUseRayTracing || !isRayTracingOutputAvailable(this.view.result)))
      return;
    this.view.selectEngine(engine);
    this.clearFrame();
    if (engine === 'rayTracing') {
      const location = this.context.rayLocation();
      if (location) this.tools.rays.show({ ...location, result: this.view.result });
    } else {
      this.tools.rays.clear();
    }
    void this.refresh();
  }

  selectSlice(height: number): void {
    this.view.slice = Number(height);
    if (this.view.result) void this.refresh();
  }

  selectMode(mode: string): void {
    this.view.selectMode(mode);
    this.clearFrame();
    if (this.view.result) void this.refresh();
    else this.showSurface(this.context.surface());
  }

  selectThreshold(threshold: string): void {
    this.view.selectThreshold(threshold);
    if (this.view.result && this.view.mode === 'coverage') void this.refresh();
  }

  selectRange(range: { min?: unknown; max?: unknown } | null): void {
    if (!this.view.setManualRange(range)) return;
    this.clearFrame();
    if (this.view.result) void this.refresh();
  }

  refreshSuggested(): void {
    this.tools.suggested.show({
      ...this.context.suggestions(),
      output: this.view.selection().getActiveProtocolOutput(this.view.result),
      protocol: this.view.protocol,
    });
  }

  applyVisibility(filters: ViewFilters): void {
    this.tools.objects.applyViewFilters(filters);
    this.tools.suggested.setVisible('bs', filters.showSuggestedBsInstalls !== false);
    this.tools.suggested.setVisible('ris', filters.showSuggestedRisInstalls !== false);
  }

  cacheKey(mode: DistributionMode): string {
    return this.view.selection().frameCacheKey(mode, this.view.frameOptions(mode));
  }

  private clearFrame(): void {
    this.emptyHeatmap = false;
    this.hover.hide();
    this.heatmap.clearCache();
    this.heatmap.clearFrame();
  }

  private showSurface({ scene, colorbar }: ResultSurface): void {
    this.heatmap.showSurface(scene, colorbar);
    if (this.view.mode === 'coverage') this.heatmap.hideColorbar(colorbar);
  }

  private async refresh(): Promise<void> {
    const surface = this.context.surface();
    this.showSurface(surface);
    if (surface.editing) this.heatmap.disposeSurface();
    if (!surface.floor) return;
    if (this.view.result) {
      await this.renderBackend(this.view.mode);
      return;
    }
    await this.renders.render((current) => this.renderLocal(current));
  }

  private async renderLocal(current: () => boolean): Promise<boolean> {
    const { floor, host } = this.context.surface();
    if (!floor || !current()) return false;
    const mode = this.view.mode;
    const range = this.view.range(mode === 'coverage' ? 'rsrp' : mode);
    const frame = await this.heatmap.prepareLocalFrame({
      floor,
      host,
      mode,
      range,
      current,
      sliceY: this.heatmap.displayedSlice,
      resolution: this.context.localResolution(),
    });
    if (!frame || !current() || this.context.surface().floor !== floor) return false;
    const shown = this.commitFrame(frame, false);
    if (shown) this.tools.diagnostics.checkMatrixMapping();
    return shown;
  }

  private renderBackend(
    mode: DistributionMode,
    activation?: { current(): boolean; publish(): boolean },
  ): Promise<boolean> {
    const result = this.view.result;
    const { scene, floor, host } = this.context.surface();
    const selection = this.view.selection();
    const options = this.view.frameOptions(mode);
    this.emptyHeatmap = false;
    return this.renders.renderFrame({
      key: selection.frameCacheKey(mode, options),
      cache: this.heatmap,
      isCurrent: () => {
        const active = this.context.surface();
        return (
          !!scene &&
          !!floor &&
          (!activation || activation.current()) &&
          active.scene === scene &&
          active.floor === floor &&
          this.view.result === result
        );
      },
      hide: () => {
        this.hover.hide();
        this.heatmap.hideFrame(this.context.surface().colorbar);
      },
      show: (frame, cached) => (!activation || activation.publish()) && this.commitFrame(frame, cached),
      draw: async (current) => {
        if (!floor) return null;
        try {
          return await this.heatmap.prepareBackendFrame({
            result,
            mode,
            selection,
            options,
            floor,
            host,
            firstBaseStation: this.context
              .field()
              .existingBs.find((row) => isAccessPointRow(row) === (this.view.protocol === 'Wi-Fi')),
            isCurrent: current,
            onEmpty: () => {
              this.emptyHeatmap = true;
            },
          });
        } catch (error) {
          console.error('[GIS result] heatmap rendering failed', { mode, error });
          return null;
        }
      },
    });
  }

  private commitFrame(frame: HeatmapFrame, fromCache: boolean): boolean {
    const { floor, colorbar, editing } = this.context.surface();
    if (!floor) return false;
    const flags = globalThis as typeof globalThis & { __hmDbgMarker?: boolean };
    if (fromCache && frame.dynamicRange) this.view.restoreCachedRange(frame.mode, frame.dynamicRange);
    this.heatmap.presentFrame(floor, frame, editing && (flags.__hmDbgMarker ?? true));
    this.ready = true;

    const mode = frame.mode;
    const bar = this.heatmap.commitColorbar(
      mode,
      this.view.protocol,
      colorbar,
      mode === 'coverage' ? undefined : this.view.range(mode),
      mode === 'coverage' ? undefined : DIST_MODE_META[mode],
    );
    if (bar) {
      this.view.setBannerRange(bar);
      this.context.updateView();
    }
    return true;
  }
}
