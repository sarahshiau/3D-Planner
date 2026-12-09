import type { Mesh } from '@babylonjs/core';
import type { CommittedMapData } from '../../../models/committed-map-data.model';
import type { StoreTaskAction } from '../../../models/store-task-v2.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import type { GisTaskWorkflow } from '../../../services/gis-task-workflow.service';
import type { MapCoordinateService } from '../../../services/map-coordinate.service';
import type { GeneratedSceneAssets, MapPreviewService } from '../../../services/map-preview.service';
import type { ResourceCatalogService } from '../../../services/resource-catalog.service';
import {
  normalizeCompleteCalcResultResponse,
  resolveTaskOutputMetadata,
} from '../../../utils/result-payload.util';
import { prepareGisCommittedMap } from '../scene/gis-committed-map';
import type { GisAntennaLabels } from '../scene/gis-antenna-labels';
import type { GisFieldSceneSync } from '../scene/gis-field-scene-sync';
import { restoreGisHistoryScene, type GisHistoryScene } from '../scene/gis-history-scene';
import { readGisSceneFieldOrigin } from '../scene/gis-scene-geometry';
import type { GisSceneRuntime } from '../scene/gis-scene-runtime';
import { readGisHistoryEntities, readGisHistoryFallback } from './gis-project-history';
import type { GisProjectSettings } from './gis-project-settings';
import type { GisProjectTasks } from './gis-project-task-snapshot';

export interface GisLaunchDraft {
  meta: any;
  committed: CommittedMapData | null;
  history: any;
}

export interface GisLaunchData extends GisLaunchDraft {
  taskId: string;
  sessionId: string;
  historyResultAvailable: boolean;
}

interface GisOpenPipeline {
  isSceneCurrent(): boolean;
  reset(): void;
  load(signal: AbortSignal): Promise<GeneratedSceneAssets>;
  release(assets: GeneratedSceneAssets): void;
  mount(assets: GeneratedSceneAssets, signal: AbortSignal): Promise<void>;
  ready(signal: AbortSignal): void;
  failed(error: unknown): void;
}

interface GisEditorOpenServices {
  runtime: Pick<GisSceneRuntime, 'scene' | 'models' | 'afterFrame'>;
  map: Pick<MapPreviewService, 'generateCommitted' | 'disposeAssets'>;
  coordinates: Pick<MapCoordinateService, 'commitAnchor'>;
  settings: GisProjectSettings;
  field: FieldDomainStoreService;
  sync: GisFieldSceneSync;
  workflow: Pick<GisTaskWorkflow, 'restoreProject' | 'restoreStoredResult' | 'projectTaskId'>;
  tasks: Pick<GisProjectTasks, 'save' | 'taskName'>;
  history: Omit<
    GisHistoryScene,
    | 'location'
    | 'models'
    | 'field'
    | 'sync'
    | 'gpsAnchor'
    | 'band'
    | 'wifiBand'
    | 'getAntenna'
    | 'getDefaultRis'
    | 'antennaPlaced'
  > & { catalog: ResourceCatalogService; labels: Pick<GisAntennaLabels, 'register'> };
}

interface GisEditorOpenView {
  resetEditor(): void;
  configure(launch: GisLaunchData): void;
  mountEditor(ground: Mesh, signal: AbortSignal): Promise<void>;
  saved(action: StoreTaskAction, name: string): void;
  loading(): void;
  ready(): void;
  failed(error: unknown): void;
}

export class GisProjectOpen {
  private launch: GisLaunchData | null = null;
  private attempt: AbortController | null = null;
  private owned: { assets: GeneratedSceneAssets; release: GisOpenPipeline['release'] } | null = null;
  private initialSaveStarted = false;

  get assets(): GeneratedSceneAssets | null {
    return this.owned?.assets ?? null;
  }

  getLaunch(read: () => GisLaunchDraft, fallbackSession: unknown): GisLaunchData {
    if (this.launch) return this.launch;
    const draft = structuredClone(read());
    const history = draft.history ? normalizeCompleteCalcResultResponse(draft.history) : null;
    const metadata = resolveTaskOutputMetadata(history);
    const fallback =
      (!draft.meta || !draft.committed?.bbox) && history?.input ? readGisHistoryFallback(history) : null;
    this.launch = {
      meta: draft.meta ?? fallback?.meta ?? null,
      committed: draft.committed?.bbox ? draft.committed : (fallback?.committed ?? null),
      history,
      taskId: String(metadata.taskId || history?.taskId || ''),
      sessionId: String(
        metadata.sessionId ||
          history?.input?.taskMeta?.sessionId ||
          history?.input?.taskMeta?.sessionid ||
          fallbackSession ||
          '',
      ).trim(),
      historyResultAvailable: Number(metadata.result ?? history?.result) === 1 && !!history?.output,
    };
    return this.launch;
  }

  async openEditor(
    launch: GisLaunchData,
    services: GisEditorOpenServices,
    view: GisEditorOpenView,
  ): Promise<void> {
    const { committed, history } = launch;
    const { runtime, map, coordinates, settings, field, sync, workflow, tasks } = services;
    const { labels, catalog, ...historyScene } = services.history;
    const scene = runtime.scene;
    if (!scene || !committed) return;
    const { bbox } = committed;
    let includeBuildings = false;

    await this.open({
      isSceneCurrent: () => runtime.scene === scene,
      reset: () => {
        view.resetEditor();
        sync.setPaused(false);
        field.reset();
        settings.initialize(launch.meta, bbox);
        view.configure(launch);
        workflow.restoreProject(launch.taskId, tasks.taskName);
        workflow.restoreStoredResult(launch.taskId, launch.sessionId, launch.historyResultAvailable);
        includeBuildings = !history?.input || String(settings.field.fieldMapSource).toLowerCase() === 'gis';
        view.loading();
      },
      load: (signal) => map.generateCommitted(scene, committed, { includeBuildings, signal }),
      release: (assets) => map.disposeAssets(assets),
      mount: async (assets, signal) => {
        try {
          coordinates.commitAnchor(bbox);
        } catch {}
        try {
          prepareGisCommittedMap(assets);
        } catch {}
        await view.mountEditor(assets.ground, signal);
        signal.throwIfAborted();
        if (includeBuildings) {
          try {
            sync.registerMapBuildings();
          } catch (error) {
            console.warn('[GIS project open] could not register map buildings', error);
          }
        }
        if (!history?.input) return;

        const { band, wifiBand } = settings.field;
        const origin = readGisSceneFieldOrigin(assets.ground, settings.coordinateDimensions);
        const restored = await restoreGisHistoryScene(
          readGisHistoryEntities(history.input),
          {
            ...historyScene,
            location: { scene, floor: assets.ground, origin },
            models: runtime.models,
            field,
            sync,
            gpsAnchor: settings.gpsAnchor,
            band,
            wifiBand,
            getAntenna: (wifi) => historyScene.radio.defaultAntenna(wifi),
            getDefaultRis: () => historyScene.radio.defaultRis(catalog, signal),
            antennaPlaced: (owner, wifi) => labels.register(owner, wifi ? 'WiFi AP' : undefined),
          },
          signal,
        );
        signal.throwIfAborted();
        if (restored) sync.projectCurrent();
        try {
          prepareGisCommittedMap(assets);
        } catch {}
      },
      ready: (signal) => {
        runtime.afterFrame(() => {
          if (!signal.aborted && runtime.scene === scene) sync.projectCurrent();
        });
        view.ready();
        if (this.initialSaveStarted) return;
        this.initialSaveStarted = true;
        if (!workflow.projectTaskId) {
          const taskName = tasks.taskName;
          void tasks
            .save('create', taskName, signal)
            .then((saved) => {
              if (!signal.aborted && runtime.scene === scene) view.saved(saved.action, taskName);
            })
            .catch((error) => {
              if (!signal.aborted) console.error('[GIS project open] initial save failed', error);
            });
        }
      },
      failed: (error) => {
        view.resetEditor();
        view.failed(error);
      },
    });
  }

  async open(pipeline: GisOpenPipeline): Promise<void> {
    this.cancel();
    const attempt = new AbortController();
    this.attempt = attempt;
    const { signal } = attempt;
    const current = () => this.attempt === attempt && !signal.aborted && pipeline.isSceneCurrent();
    try {
      pipeline.reset();
      const assets = await pipeline.load(signal);
      if (!current()) {
        pipeline.release(assets);
        return;
      }
      this.owned = { assets, release: pipeline.release };
      if (!assets?.ground) throw new Error('地圖或建築生成失敗：缺少 ground mesh');
      await pipeline.mount(assets, signal);
      if (current()) pipeline.ready(signal);
    } catch (error) {
      if (!current()) return;
      try {
        pipeline.failed(error);
      } finally {
        this.cancel();
      }
    }
  }

  cancel(): void {
    this.attempt?.abort();
    this.attempt = null;
    const owned = this.owned;
    this.owned = null;
    if (owned) owned.release(owned.assets);
  }
}
