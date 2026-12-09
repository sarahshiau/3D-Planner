import {
  ArcRotateCamera,
  Color4,
  Engine,
  GizmoManager,
  HemisphericLight,
  ImportMeshAsync,
  MeshBuilder,
  Scene,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type ImportMeshOptions,
  type Mesh,
  type PointerInfo,
} from '@babylonjs/core';
import { HighlightLayer } from '@babylonjs/core/Layers/highlightLayer';
import '@babylonjs/loaders/glTF';

const FURNITURE = [
  { prefix: 'chair_', objectName: 'chair', label: '椅子' },
  { prefix: 'table_', objectName: 'table', label: '桌子' },
  { prefix: 'refrigerator', objectName: 'refrigerator', label: '冰箱' },
  { prefix: 'washer_dryer', objectName: 'washer_dryer', label: '洗烘衣機' },
  { prefix: 'storage_cabinet_', objectName: 'storage_cabinet', label: '收納櫃' },
] as const;

const STRUCTURAL_PREFIXES = ['wall_', 'floor_', 'door_', 'window_', 'joint_'];

export function isMovableGlbMeshName(name: string): boolean {
  return FURNITURE.some(({ prefix }) => name.startsWith(prefix));
}

export function isGlbFurnitureShape(shape: string | undefined): boolean {
  return FURNITURE.some(({ objectName }) => objectName === shape);
}

export function isVerticalGlbMeshName(name: string): boolean {
  return name.startsWith('wall_') || name.startsWith('door_') || name.startsWith('window_');
}

export interface GlbFurniture {
  mesh: AbstractMesh;
  sourceName: string;
  objectName: string;
  label: string;
}

interface GlbSceneEvents {
  mounted(): void;
  releasing(): void;
  loaded(): void;
  failed(error: unknown): void;
  pointer(info: PointerInfo): void;
  contextMenu(event: MouseEvent): void;
  altDown(event: KeyboardEvent): void;
  altUp(event: KeyboardEvent): void;
  addFurniture(furniture: GlbFurniture): void;
}

interface GlbView {
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  window: Window;
  engine: Engine;
  scene: Scene;
  events: GlbSceneEvents;
  releases: Array<() => void>;
  camera?: ArcRotateCamera;
  gizmos?: GizmoManager;
  highlight?: HighlightLayer;
  baseRoot?: TransformNode;
  ground?: Mesh;
  resizeFrame: number | null;
  lastWidth: number;
  lastHeight: number;
}

export function makeGlbMaterialDoubleSided(mesh: AbstractMesh): void {
  const material = mesh.material as
    | { backFaceCulling: boolean; subMaterials?: Array<{ backFaceCulling: boolean } | null> }
    | Array<{ backFaceCulling: boolean } | null>
    | null;
  if (!material) return;
  const surfaces = Array.isArray(material) ? material : [material, ...(material.subMaterials ?? [])];
  for (const surface of surfaces) {
    if (surface && typeof surface.backFaceCulling === 'boolean') surface.backFaceCulling = false;
  }
}

export class GlbSceneRuntime {
  private view: GlbView | null = null;
  private mountTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly fileUrls = new Set<string>();

  constructor(private readonly loadMeshes = ImportMeshAsync) {}

  get engine() {
    return this.view?.engine ?? null;
  }

  get scene() {
    return this.view?.scene ?? null;
  }

  get camera() {
    return this.view?.camera ?? null;
  }

  get gizmos() {
    return this.view?.gizmos ?? null;
  }

  get highlight() {
    return this.view?.highlight ?? null;
  }

  get baseRoot() {
    return this.view?.baseRoot ?? null;
  }

  get ground() {
    return this.view?.ground ?? null;
  }

  schedule(file: File, canvas: HTMLCanvasElement, host: HTMLElement, events: GlbSceneEvents): void {
    this.close();
    this.mountTimer = setTimeout(() => {
      this.mountTimer = null;
      void this.open(file, canvas, host, events);
    }, 0);
  }

  close(): void {
    if (this.mountTimer !== null) clearTimeout(this.mountTimer);
    this.mountTimer = null;

    const view = this.view;
    this.view = null;
    if (!view) return;
    const releases = [
      () => view.engine.stopRenderLoop(),
      () => {
        if (view.resizeFrame !== null) view.window.cancelAnimationFrame(view.resizeFrame);
      },
      ...view.releases,
      () => view.events.releasing(),
      () => {
        for (const url of this.fileUrls) URL.revokeObjectURL(url);
        this.fileUrls.clear();
      },
      () => view.highlight?.dispose(),
      () => view.gizmos?.dispose(),
      () => view.scene.dispose(),
      () => view.engine.dispose(),
    ];
    this.releaseAll(releases);
  }

  async importFile(file: File, prefix: string, options?: ImportMeshOptions): Promise<AbstractMesh[] | null> {
    const view = this.view;
    if (!view) return null;
    const url = URL.createObjectURL(file);
    this.fileUrls.add(url);
    try {
      const meshes = await this.importMeshes(view, url, { ...options, pluginExtension: '.glb' });
      if (this.view !== view || !meshes) return null;
      for (const mesh of meshes) mesh.name = `${prefix}_${mesh.name || mesh.id}`;
      return meshes;
    } finally {
      if (this.fileUrls.delete(url)) URL.revokeObjectURL(url);
    }
  }

  async importAsset(rootUrl: string, fileName: string): Promise<AbstractMesh[] | null> {
    const view = this.view;
    return view ? await this.importMeshes(view, rootUrl + fileName) : null;
  }

  resetCamera(): void {
    if (!this.camera) {
      return;
    }
    const bounds = this.bounds();
    this.camera.alpha = Math.PI / 4;
    this.camera.beta = Math.PI / 3;
    this.camera.radius = Math.max(8, bounds.size.length() * 0.9);
    this.camera.target = bounds.center;
  }

  bounds(baseOnly = false): { minimum: Vector3; maximum: Vector3; center: Vector3; size: Vector3 } {
    const scene = this.scene;
    const root = this.baseRoot;
    const visible = (scene?.meshes ?? []).filter(
      (mesh) => mesh.isVisible && !mesh.isAnInstance && mesh !== this.ground && mesh.getTotalVertices() > 0,
    );
    const base = baseOnly
      ? visible.filter((mesh) => (root ? mesh.isDescendantOf(root) : !!mesh.metadata?.glbmapBase))
      : [];
    const meshes = base.length ? base : visible;
    if (!meshes.length) {
      return {
        minimum: Vector3.Zero(),
        maximum: Vector3.Zero(),
        center: Vector3.Zero(),
        size: Vector3.One(),
      };
    }

    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const mesh of meshes) {
      if (base.length) mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(box.minimumWorld);
      max.maximizeInPlace(box.maximumWorld);
    }
    return { minimum: min, maximum: max, center: min.add(max).scale(0.5), size: max.subtract(min) };
  }

  groundSurfaceY(fallbackY = this.bounds(true).minimum.y): number {
    const floorTopYs = (this.scene?.meshes ?? [])
      .filter((mesh) => {
        if (mesh === this.ground || mesh.getTotalVertices() <= 0) return false;
        return mesh.name
          .trim()
          .toLowerCase()
          .replace(/^base_/, '')
          .startsWith('floor_');
      })
      .map((mesh) => mesh.getBoundingInfo().boundingBox.maximumWorld.y)
      .filter(Number.isFinite);
    return floorTopYs.reduce(
      (nearest, current) =>
        Math.abs(current - fallbackY) < Math.abs(nearest - fallbackY) ? current : nearest,
      floorTopYs[0] ?? fallbackY,
    );
  }

  private async open(file: File, canvas: HTMLCanvasElement, host: HTMLElement, events: GlbSceneEvents) {
    let view: GlbView;
    try {
      view = this.mount(canvas, host, events);
    } catch (error) {
      this.close();
      events.failed(error);
      return;
    }

    try {
      // A movable source mesh must be disposable independently of other nodes in the file.
      const meshes = await this.importFile(file, 'base', {
        pluginOptions: { gltf: { createInstances: false } },
      });
      if (!meshes || this.view !== view) return;
      this.attachBaseModel(view, meshes);
      this.buildGroundPicker(view);
      events.loaded();
      this.scheduleResize(view);
    } catch (error) {
      if (this.view !== view) return;
      this.close();
      events.failed(error);
    }
  }

  private mount(canvas: HTMLCanvasElement, host: HTMLElement, events: GlbSceneEvents): GlbView {
    const window = canvas.ownerDocument.defaultView;
    if (!window) throw new Error('GLB 場景缺少視窗');
    const engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true }, true);
    let scene: Scene;
    try {
      scene = new Scene(engine);
    } catch (error) {
      engine.dispose();
      throw error;
    }
    const view: GlbView = {
      engine,
      scene,
      canvas,
      host,
      window,
      events,
      releases: [],
      resizeFrame: null,
      lastWidth: 0,
      lastHeight: 0,
    };
    this.view = view;

    scene.clearColor = new Color4(0.06, 0.08, 0.13, 1);
    const camera = (view.camera = new ArcRotateCamera(
      'main-camera',
      Math.PI / 4,
      Math.PI / 3,
      14,
      Vector3.Zero(),
      scene,
    ));
    camera.minZ = 0.05;
    camera.wheelDeltaPercentage = 0.02;
    camera.panningSensibility = 100;
    camera.lowerRadiusLimit = 0.6;
    camera.upperRadiusLimit = 1000;
    camera.attachControl(canvas, true);
    camera.useAutoRotationBehavior = false;
    new HemisphericLight('hemi-light', new Vector3(0, 1, 0), scene).intensity = 1.2;

    const pointer = scene.onPointerObservable.add(events.pointer);
    view.releases.push(() => scene.onPointerObservable.remove(pointer));
    const gizmos = (view.gizmos = new GizmoManager(scene));
    gizmos.usePointerToAttachGizmos = false;
    gizmos.positionGizmoEnabled = false;
    gizmos.rotationGizmoEnabled = false;
    gizmos.scaleGizmoEnabled = false;
    gizmos.clearGizmoOnEmptyPointerEvent = false;

    const highlight = (view.highlight = new HighlightLayer('glbmap_hl_main', scene, {
      mainTextureRatio: 1,
      blurTextureSizeRatio: 0.5,
      blurHorizontalSize: 4,
      blurVerticalSize: 4,
    }));
    highlight.outerGlow = true;
    highlight.innerGlow = true;
    events.mounted();

    canvas.addEventListener('contextmenu', events.contextMenu);
    host.addEventListener('contextmenu', events.contextMenu);
    window.addEventListener('keydown', events.altDown);
    window.addEventListener('keyup', events.altUp);
    view.releases.push(() => {
      canvas.removeEventListener('contextmenu', events.contextMenu);
      host.removeEventListener('contextmenu', events.contextMenu);
      window.removeEventListener('keydown', events.altDown);
      window.removeEventListener('keyup', events.altUp);
    });

    const resize = () => this.scheduleResize(view);
    if (typeof window.ResizeObserver === 'function') {
      const observer = new window.ResizeObserver(resize);
      view.releases.push(() => observer.disconnect());
      observer.observe(host);
    } else {
      window.addEventListener('resize', resize, { passive: true });
      view.releases.push(() => window.removeEventListener('resize', resize));
    }
    resize();
    engine.runRenderLoop(() => {
      if (this.view === view) scene.render();
    });
    return view;
  }

  private async importMeshes(view: GlbView, source: string, options?: ImportMeshOptions) {
    try {
      const result = await this.loadMeshes(source, view.scene, options);
      if (this.view === view && !view.scene.isDisposed) return result.meshes;
      this.releaseAll([
        ...result.meshes.map((mesh) => () => {
          if (!mesh.isDisposed()) mesh.dispose(false, true);
        }),
        ...result.transformNodes.map((node) => () => {
          if (!node.isDisposed()) node.dispose();
        }),
        ...[
          ...result.animationGroups,
          ...result.particleSystems,
          ...result.skeletons,
          ...result.geometries,
          ...result.lights,
          ...result.spriteManagers,
        ].map((resource) => () => resource.dispose()),
      ]);
      return null;
    } catch (error) {
      if (this.view !== view) return null;
      throw error;
    }
  }

  private releaseAll(releases: Array<() => void>): void {
    for (const release of releases) {
      try {
        release();
      } catch (error) {
        console.warn('[GLB Scene] cleanup failed', error);
      }
    }
  }

  private attachBaseModel(view: GlbView, meshes: AbstractMesh[]): void {
    const root = (view.baseRoot = new TransformNode('glbmap_base_model_root', view.scene));
    const furniture: GlbFurniture[] = [];
    for (const mesh of meshes) {
      if (!mesh.parent) mesh.parent = root;
      makeGlbMaterialDoubleSided(mesh);
      const sourceName = mesh.name.trim().replace(/^base_/, '');
      const movable = FURNITURE.find(({ prefix }) => sourceName.startsWith(prefix));
      const structural = STRUCTURAL_PREFIXES.some((prefix) => sourceName.startsWith(prefix));
      mesh.isPickable = true;
      mesh.metadata = {
        ...mesh.metadata,
        glbmapBase: true,
        ...(movable ? { movable: true } : structural ? { movable: false } : {}),
      };
      if (movable) furniture.push({ mesh, sourceName, objectName: movable.objectName, label: movable.label });
    }
    root.computeWorldMatrix(true);
    for (const item of furniture) view.events.addFurniture(item);
  }

  private buildGroundPicker(view: GlbView): void {
    const bounds = this.bounds(true);
    const width = Math.max(20, bounds.size.x * 2.5);
    const height = Math.max(20, bounds.size.z * 2.5);
    const surfaceY = this.groundSurfaceY(bounds.minimum.y);
    const ground = (view.ground = MeshBuilder.CreateGround(
      'glbmap_ground_picker',
      { width, height },
      view.scene,
    ));
    ground.position.set(bounds.center.x, surfaceY, bounds.center.z);
    ground.isVisible = false;
    ground.isPickable = true;
  }

  private scheduleResize(view: GlbView): void {
    if (this.view !== view || view.resizeFrame !== null) return;
    view.resizeFrame = view.window.requestAnimationFrame(() => {
      view.resizeFrame = null;
      if (this.view !== view) return;
      const width = view.host.clientWidth || view.canvas.clientWidth;
      const height = view.host.clientHeight || view.canvas.clientHeight;
      if (width <= 2 || height <= 2 || (width === view.lastWidth && height === view.lastHeight)) return;
      view.lastWidth = width;
      view.lastHeight = height;
      try {
        view.engine.resize();
      } catch {
        /* A lost graphics context cannot be resized. */
      }
    });
  }
}
