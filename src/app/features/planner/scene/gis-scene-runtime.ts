import {
  ArcRotateCamera,
  Color4,
  Engine,
  GizmoManager,
  HemisphericLight,
  Scene,
  Vector3,
  type Mesh,
  type PointerInfo,
  type TransformNode,
} from '@babylonjs/core';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import type { GoalMode } from '../editing/editor-events';
import type { GisNetworkChange } from '../project/gis-project-settings';
import type { GisAntennaLabels } from './gis-antenna-labels';
import { GisEditCamera } from './gis-edit-camera';
import type { GisFieldSceneSync } from './gis-field-scene-sync';
import type { GisHeatmapDiagnostics } from './gis-heatmap-diagnostics';
import type { GisPlacement } from './gis-placement';
import type { GisRadioScenePlacement } from './gis-radio-scene-placement';
import type { GisResultRays } from './gis-result-rays';
import type { GisResultScene } from './gis-result-scene';
import type { GisSceneEditing } from './gis-scene-editing';
import type { GisSceneObjects } from './gis-scene-objects';
import type { GisSceneSelection } from './gis-scene-selection';
import type { GisSceneTargets } from './gis-scene-targets';
import type { GisSceneTaskMeasurements } from './gis-scene-task-measurements';
import { GisStageModels } from './gis-stage-models';

interface GisEditorResources {
  field: FieldDomainStoreService;
  editing: GisSceneEditing;
  labels: GisAntennaLabels;
  rays: GisResultRays;
  result: GisResultScene;
  selection: GisSceneSelection;
  targets: GisSceneTargets;
  sync: GisFieldSceneSync;
  diagnostics: GisHeatmapDiagnostics;
  placement: GisPlacement;
  radio: GisRadioScenePlacement;
  measurements: GisSceneTaskMeasurements;
  objects: GisSceneObjects;
}

type EditCameraEvents = ConstructorParameters<typeof GisEditCamera>[3];

/** Owns the Babylon resources for a single GIS editor route. */
export class GisSceneRuntime {
  private editor: GisEditorResources | null = null;
  private view: { canvas: HTMLCanvasElement; host: HTMLElement; window: Window } | null = null;
  private currentEngine: Engine | null = null;
  private currentScene: Scene | null = null;
  private currentCamera: GisEditCamera | null = null;
  private currentModels: GisStageModels | null = null;
  private currentGizmos: GizmoManager | null = null;
  private mountTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingResize: number | null = null;
  private readonly frames = new Set<number>();
  private readonly releases = new Set<() => void>();
  private lastWidth = 0;
  private lastHeight = 0;
  private closed = false;

  constructor(
    private readonly createEngine = (canvas: HTMLCanvasElement) =>
      new Engine(canvas, true, {
        preserveDrawingBuffer: true,
        stencil: true,
      }),
  ) {}

  get engine() {
    return this.currentEngine;
  }
  get scene() {
    return this.currentScene;
  }
  get canvas() {
    return this.view?.canvas;
  }
  get camera() {
    return this.currentCamera;
  }
  get models() {
    return this.currentModels;
  }
  get gizmos() {
    return this.currentGizmos;
  }

  detachGizmo(): void {
    this.currentGizmos?.attachToMesh(null);
  }

  detachGizmoFor(owner: TransformNode): void {
    if (this.currentGizmos?.attachedMesh?.uniqueId === owner.uniqueId) this.detachGizmo();
  }

  deferMount(action: () => void): void {
    if (this.closed || this.mountTimer !== null) return;
    this.mountTimer = setTimeout(() => {
      this.mountTimer = null;
      action();
    }, 0);
  }

  prepareEditor(editor: GisEditorResources): void {
    this.editor = editor;
    editor.sync.connect(
      () => editor.selection.fieldProjection(),
      () => !!editor.selection.gestures.activeOwner,
    );
  }

  mount(
    canvas: HTMLCanvasElement,
    host: HTMLElement,
    pointer: (info: PointerInfo) => void,
    mountCanvas: () => void,
  ): Scene {
    if (this.closed) throw new Error('場景已關閉');
    if (this.scene) return this.scene;
    const window = canvas.ownerDocument.defaultView;
    if (!window) throw new Error('場景初始化失敗：缺少視窗');
    this.view = { canvas, host, window };

    try {
      const engine = (this.currentEngine = this.createEngine(canvas));
      const scene = (this.currentScene = new Scene(engine));
      scene.clearColor = new Color4(0, 0, 0, 1);
      const light = new HemisphericLight('light', new Vector3(0, 1, 0), scene);
      light.intensity = 0.9;
      new ArcRotateCamera('bootstrapCamera', Math.PI / 4 + Math.PI, Math.PI / 3, 300, Vector3.Zero(), scene);
      this.observeBeforeRender(() => {
        const editor = this.editor;
        if (!editor || this.scene !== scene) return;
        editor.editing.applyModelVisibilityScale(scene);
        editor.rays.resize();
        editor.labels.update(scene, editor.field.snapshot.existingBs);
      });
      this.observePointer(pointer);

      const onResize = () => this.scheduleResize();
      if (typeof window.ResizeObserver === 'function') {
        const observer = new window.ResizeObserver(onResize);
        this.track(() => observer.disconnect());
        observer.observe(host);
      } else {
        window.addEventListener('resize', onResize, { passive: true });
        this.track(() => window.removeEventListener('resize', onResize));
      }
      this.scheduleResize();
      engine.runRenderLoop(() => {
        if (this.scene === scene && scene.activeCamera) scene.render();
      });
      this.editor?.selection.ensureHighlightLayer();
      mountCanvas();
      return scene;
    } catch (error) {
      this.releaseAll([() => this.editor?.selection.dispose(), () => this.unmount()]);
      throw error;
    }
  }

  resize(): void {
    this.engine?.resize();
    this.scheduleResize();
  }

  afterFrame(action: () => void): void {
    const view = this.view;
    if (!view) return;
    const frame = view.window.requestAnimationFrame(() => {
      this.frames.delete(frame);
      if (this.view === view) action();
    });
    this.frames.add(frame);
  }

  observeBeforeRender(action: () => void): () => void {
    const scene = this.scene;
    if (!scene) return () => undefined;
    const observer = scene.onBeforeRenderObservable.add(action);
    return this.track(() => {
      scene.onBeforeRenderObservable.remove(observer);
    });
  }

  observePointer(action: (info: PointerInfo) => void): () => void {
    const scene = this.scene;
    if (!scene) return () => undefined;
    const observer = scene.onPointerObservable.add(action);
    return this.track(() => {
      scene.onPointerObservable.remove(observer);
    });
  }

  async mountEditStage(
    ground: Mesh,
    signal: AbortSignal,
    mountCanvas: () => void,
    events: EditCameraEvents,
  ): Promise<number | null> {
    const scene = this.scene;
    if (!scene) return null;
    // Angular can mount the stage host on the next turn.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    signal.throwIfAborted();
    if (this.scene !== scene) return null;
    mountCanvas();
    return this.enterEditStage(ground, events);
  }

  enterEditStage(ground: Mesh, events: EditCameraEvents): number {
    const scene = this.scene;
    const view = this.view;
    if (!scene || !view || ground.getScene() !== scene) throw new Error('編輯場景已失效');
    this.leaveEditStage();
    ground.isPickable = true;
    this.currentModels = new GisStageModels(scene);
    const gizmos = (this.currentGizmos ??= new GizmoManager(scene));
    gizmos.usePointerToAttachGizmos = false;
    gizmos.positionGizmoEnabled = false;
    gizmos.rotationGizmoEnabled = false;
    gizmos.scaleGizmoEnabled = false;
    gizmos.clearGizmoOnEmptyPointerEvent = false;
    gizmos.attachToMesh(null);

    const edit = (this.currentCamera = new GisEditCamera(
      scene,
      view.canvas,
      ground.getBoundingInfo().boundingBox,
      events,
    ));
    gizmos.utilityLayer.utilityLayerScene.activeCamera = edit.camera;
    scene.activeCamera = edit.camera;
    scene.activeCameras = [edit.camera];
    scene.cameraToUseForPointers = edit.camera;
    this.resize();
    return edit.sceneScale;
  }

  private leaveEditStage(): void {
    const models = this.currentModels;
    const edit = this.currentCamera;
    this.currentModels = null;
    this.currentCamera = null;
    models?.dispose();
    if (!edit) return;
    const scene = this.scene;
    const utility = this.gizmos?.utilityLayer.utilityLayerScene;
    if (utility?.activeCamera === edit.camera) utility.activeCamera = null;
    if (scene?.activeCamera === edit.camera) {
      scene.activeCameras = [];
      scene.activeCamera = scene.getCameraByName('bootstrapCamera');
    }
    if (scene?.cameraToUseForPointers === edit.camera) scene.cameraToUseForPointers = null;
    edit.dispose();
  }

  resetEditor(): void {
    this.resetEditorStage(false);
  }

  applyNetworkChange({ network, stationIds }: GisNetworkChange): boolean {
    const editor = this.editor;
    if (!editor) return false;
    let removed = false;
    editor.editing.removeStations(editor.targets.stationTargets(stationIds), (owner) => {
      if (editor.selection.remove(owner)) removed = true;
    });
    editor.placement.cancelIfNetworkDisallowsTool();
    editor.result.syncNetwork(network);
    return removed;
  }

  applyPlanningMode(mode: GoalMode): void {
    const editor = this.editor;
    if (!editor || mode !== 'simulation') return;
    if (editor.selection.editingOwner) editor.selection.exitEditing();
    editor.placement.cancel();
    if (this.scene) editor.editing.clearCandidateMeshes(this.scene);
  }

  private resetEditorStage(closing: boolean): void {
    const editor = this.editor;
    this.releaseAll([
      () => editor?.diagnostics.clearOverlays(),
      () => editor?.measurements.reset(),
      () => editor?.placement.cancel(),
      () => {
        if (closing || this.camera) editor?.selection.dispose();
      },
      () => this.leaveEditStage(),
    ]);
  }

  close(cancelProject?: () => void): void {
    if (this.closed) return;
    this.closed = true;
    if (this.mountTimer !== null) clearTimeout(this.mountTimer);
    this.mountTimer = null;
    const editor = this.editor;
    this.releaseAll([
      () => editor?.result.clear(),
      () => editor?.sync.close(),
      () => editor?.radio.closeCatalog(),
      () => this.resetEditorStage(true),
      () => cancelProject?.(),
      () => editor?.labels.clear(),
      () => editor?.diagnostics.close(),
      () => this.unmount(),
      () => editor?.objects.clear(),
    ]);
    this.editor = null;
  }

  private scheduleResize(): void {
    const view = this.view;
    const engine = this.engine;
    if (!view || !engine || this.pendingResize !== null) return;
    this.pendingResize = view.window.requestAnimationFrame(() => {
      this.pendingResize = null;
      if (this.view !== view) return;
      const width = view.host.clientWidth || view.canvas.clientWidth;
      const height = view.host.clientHeight || view.canvas.clientHeight;
      if (width <= 2 || height <= 2 || (width === this.lastWidth && height === this.lastHeight)) return;
      this.lastWidth = width;
      this.lastHeight = height;
      try {
        engine.resize();
      } catch {
        /* A lost graphics context cannot be resized. */
      }
    });
  }

  private track(release: () => void): () => void {
    this.releases.add(release);
    return () => {
      if (this.releases.delete(release)) release();
    };
  }

  private unmount(): void {
    const { view, pendingResize, engine, scene, gizmos } = this;
    this.view = null;
    if (pendingResize !== null) view?.window.cancelAnimationFrame(pendingResize);
    this.pendingResize = null;
    for (const frame of this.frames) view?.window.cancelAnimationFrame(frame);
    this.frames.clear();
    const releases = [
      () => this.leaveEditStage(),
      ...this.releases,
      () => engine?.stopRenderLoop(),
      () => gizmos?.dispose(),
      () => scene?.dispose(),
      () => engine?.dispose(),
    ];
    this.releases.clear();
    this.releaseAll(releases);
    this.currentGizmos = null;
    this.currentScene = null;
    this.currentEngine = null;
    this.lastWidth = this.lastHeight = 0;
  }

  private releaseAll(releases: Array<() => void>): void {
    for (const release of releases) {
      try {
        release();
      } catch (error) {
        console.warn('[GIS Scene] cleanup failed', error);
      }
    }
  }
}
