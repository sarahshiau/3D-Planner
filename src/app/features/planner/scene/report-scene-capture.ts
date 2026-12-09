import {
  ArcRotateCamera,
  Camera,
  Color3,
  Color4,
  Constants,
  DynamicTexture,
  Matrix,
  MeshBuilder,
  RenderTargetTexture,
  StandardMaterial,
  Texture,
  Vector3,
  Viewport,
  type AbstractMesh,
  type Mesh,
  type Scene,
} from '@babylonjs/core';
import { mathToScene, type MathCoord3D, type SceneCoord3D } from '../../../utils/field-coordinate.util';
import type { ObstacleFieldRow } from '../../../models/field-domain.model';
import { buildHeatmapCanvas } from '../result/report/report-colorscale.util';
import {
  composeSceneHeatmapImage,
  pixelsToCanvas,
  type ReportSceneLabel,
} from '../result/report/report-scene-figure.util';
import type {
  ReportHeatmapOverlay,
  ReportHeatmapSet,
  ReportOverlayPoint,
} from '../result/report/report.model';
import type { GisFieldViewFilters, GisSceneObjects } from './gis-scene-objects';

export interface ReportSceneContext {
  scene: Scene;
  floor: AbstractMesh;
  maxObstacleTop: number;
  toWorld(position: MathCoord3D): SceneCoord3D;
  excludeLiveMeshes(): ReadonlySet<AbstractMesh>;
  forceObjectsVisible(): () => void;
}

interface GisReportScene {
  scene: Scene | null;
  floor: AbstractMesh | null;
  width: number;
  height: number;
  obstacles: readonly ObstacleFieldRow[];
  objects: GisSceneObjects;
  readFilters(): GisFieldViewFilters;
  liveOverlays(): readonly (AbstractMesh | null)[];
}

export function createGisReportSceneContext(input: GisReportScene): ReportSceneContext | null {
  const { scene, floor, width, height } = input;
  if (!scene || !floor) return null;
  const maxObstacleTop = input.obstacles.reduce(
    (max, row) => Math.max(max, (Number(row.startHeight) || 0) + (Number(row.height) || 0)),
    3,
  );
  return {
    scene,
    floor,
    maxObstacleTop,
    toWorld: (position) => mathToScene(position, width, height),
    excludeLiveMeshes: () => {
      const meshes = new Set(input.liveOverlays().filter((mesh): mesh is AbstractMesh => !!mesh));
      for (const mesh of scene.meshes) {
        if (
          mesh.name !== 'reportHeatmapPlane' &&
          (mesh.metadata?.type === 'heatmap' || /^heatmap/i.test(mesh.name))
        ) {
          meshes.add(mesh);
        }
      }
      return meshes;
    },
    forceObjectsVisible: () => {
      const { showTerminals, showObstacles, showAntennas } = input.readFilters();
      input.objects.setVisibility({ ue: true, obstacle: true, existingBs: true });
      return () =>
        input.objects.setVisibility({ ue: showTerminals, obstacle: showObstacles, existingBs: showAntennas });
    },
  };
}

type OwnReportResource = <T extends { dispose(): void }>(resource: T) => T;

function untilCancelled<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', cancel);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', cancel);
        reject(error);
      },
    );
  });
}

export class ReportSceneCapture {
  private readonly REPORT_OBLIQUE_SIZE = { width: 1600, height: 1000 };
  private readonly REPORT_TOP_WIDTH = 1600;
  private readonly REPORT_OBLIQUE_TILT_RAD = (38 * Math.PI) / 180;
  private readonly REPORT_LAYER_MASK = 0x10000000;

  async capture(
    context: ReportSceneContext,
    sets: ReportHeatmapSet[],
    progress: (ratio: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    signal.throwIfAborted();
    const { scene, floor } = context;
    const total = sets.reduce(
      (sum, set) => sum + set.groups.reduce((count, group) => count + group.layers.length, 0),
      0,
    );
    if (scene.isDisposed || !total) return;

    floor.computeWorldMatrix(true);
    const { minimumWorld, maximumWorld } = floor.getBoundingInfo().boundingBox;
    const min = minimumWorld.clone();
    const max = maximumWorld.clone();
    const floorW = Math.max(1, max.x - min.x);
    const floorD = Math.max(1, max.z - min.z);
    const center = new Vector3((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
    const disposers: Array<() => void> = [];
    const own: OwnReportResource = (resource) => {
      disposers.push(() => resource.dispose());
      return resource;
    };

    try {
      const plane = own(
        MeshBuilder.CreateGround('reportHeatmapPlane', { width: floorW, height: floorD }, scene),
      );
      plane.position.set(center.x, min.y, center.z);
      plane.layerMask = this.REPORT_LAYER_MASK;
      plane.isPickable = false;
      plane.setEnabled(false);
      const material = own(new StandardMaterial('reportHeatmapMat', scene));
      material.disableLighting = true;
      material.backFaceCulling = false;
      material.alpha = 0.85;
      material.useAlphaFromDiffuseTexture = true;
      material.specularColor = Color3.Black();
      plane.material = material;
      const top = this.buildReportTopCapture(scene, center, floorW, floorD, min.y, own);
      const oblique = this.buildReportObliqueCapture(scene, center, min, max, context.maxObstacleTop, own);
      const clear = new Color4(0.95, 0.96, 0.97, 1);
      top.rtt.clearColor = clear;
      oblique.rtt.clearColor = clear;
      const { width, height } = this.REPORT_OBLIQUE_SIZE;

      let done = 0;
      for (const set of sets) {
        const topLabels = this.projectReportLabels(
          top.camera,
          top.width,
          top.height,
          set.overlay,
          context.toWorld,
        );
        const obliqueLabels = this.projectReportLabels(
          oblique.camera,
          width,
          height,
          set.overlay,
          context.toWorld,
        );
        for (const group of set.groups) {
          for (const layer of group.layers) {
            signal.throwIfAborted();
            let texture: DynamicTexture | undefined;
            try {
              const heatCanvas = buildHeatmapCanvas(layer);
              if (heatCanvas) {
                texture = new DynamicTexture(
                  'reportHeatmapTex',
                  heatCanvas,
                  scene,
                  false,
                  layer.smooth ? Texture.BILINEAR_SAMPLINGMODE : Texture.NEAREST_SAMPLINGMODE,
                );
                texture.update(true);
                texture.hasAlpha = true;
                texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
                material.diffuseTexture = material.emissiveTexture = texture;
                plane.position.y = layer.sliceHeight + 0.03;
                const topCanvas = await this.renderReportTarget(
                  context,
                  top.rtt,
                  plane,
                  top.width,
                  top.height,
                  signal,
                );
                const obliqueCanvas = await this.renderReportTarget(
                  context,
                  oblique.rtt,
                  plane,
                  width,
                  height,
                  signal,
                );
                signal.throwIfAborted();
                if (topCanvas && obliqueCanvas) {
                  const image = composeSceneHeatmapImage(
                    [
                      { title: '俯瞰圖', canvas: topCanvas, labels: topLabels },
                      { title: '斜視圖', canvas: obliqueCanvas, labels: obliqueLabels },
                    ],
                    layer,
                  );
                  layer.sceneImageDataUrl = image.dataUrl;
                  layer.sceneImageAspect = image.aspect;
                }
              }
            } catch (error) {
              signal.throwIfAborted();
              console.warn('[Report] off-screen render failed, falling back to 2D figure', error);
            } finally {
              material.diffuseTexture = material.emissiveTexture = null;
              texture?.dispose();
            }
            progress(++done / total);
            await untilCancelled(new Promise((resolve) => setTimeout(resolve, 0)), signal);
          }
        }
      }
    } finally {
      for (const dispose of disposers.reverse()) dispose();
    }
  }

  private buildReportTopCapture(
    scene: Scene,
    center: Vector3,
    floorW: number,
    floorD: number,
    groundY: number,
    own: OwnReportResource,
  ): { camera: ArcRotateCamera; rtt: RenderTargetTexture; width: number; height: number } {
    const width = this.REPORT_TOP_WIDTH;
    const height = Math.round(Math.max(500, Math.min(1100, (width * floorD) / floorW)));
    let halfW = (floorW / 2) * 1.04;
    let halfD = (floorD / 2) * 1.04;
    if (height / width > halfD / halfW) halfD = (halfW * height) / width;
    else halfW = (halfD * width) / height;

    const radius = Math.max(floorW, floorD) + 200;
    // beta ≈ 0 looks straight down; alpha = -π/2 keeps field north at the top of the image.
    const camera = own(
      new ArcRotateCamera('reportTopCam', -Math.PI / 2, 0.002, radius, center.clone(), scene),
    );
    camera.lowerBetaLimit = null;
    camera.layerMask = 0xffffffff;
    camera.mode = Camera.ORTHOGRAPHIC_CAMERA;
    camera.minZ = 1;
    camera.maxZ = radius + Math.max(200, groundY + 50);
    camera.freezeProjectionMatrix(
      Matrix.OrthoOffCenterLH(-halfW, halfW, -halfD, halfD, camera.minZ, camera.maxZ),
    );

    const rtt = own(this.createReportRenderTarget(scene, 'reportTopRtt', width, height, camera));
    return { camera, rtt, width, height };
  }

  private buildReportObliqueCapture(
    scene: Scene,
    center: Vector3,
    min: Vector3,
    max: Vector3,
    maxObstacleTop: number,
    own: OwnReportResource,
  ): { camera: ArcRotateCamera; rtt: RenderTargetTexture } {
    const { width: W, height: H } = this.REPORT_OBLIQUE_SIZE;
    const fov = 0.75;
    const tilt = this.REPORT_OBLIQUE_TILT_RAD;

    const topY = Math.min(
      max.y + Math.max(3, maxObstacleTop),
      max.y + Math.max(max.x - min.x, max.z - min.z),
    );

    // Closed-form fit: every corner of the field box must fall inside the frustum.
    const forward = new Vector3(0, -Math.cos(tilt), Math.sin(tilt));
    const up = new Vector3(0, Math.sin(tilt), Math.cos(tilt));
    const right = new Vector3(1, 0, 0);
    const tanV = Math.tan(fov / 2);
    const tanH = tanV * (W / H);
    let dist = 1;
    for (const x of [min.x, max.x]) {
      for (const z of [min.z, max.z]) {
        for (const y of [min.y, topY]) {
          const d = new Vector3(x, y, z).subtract(center);
          const along = Vector3.Dot(d, forward);
          dist = Math.max(
            dist,
            Math.abs(Vector3.Dot(d, right)) / tanH - along,
            Math.abs(Vector3.Dot(d, up)) / tanV - along,
          );
        }
      }
    }
    dist *= 1.06;

    const camera = own(
      new ArcRotateCamera('reportObliqueCam', -Math.PI / 2, tilt, dist, center.clone(), scene),
    );
    camera.lowerBetaLimit = null;
    camera.layerMask = 0xffffffff;
    camera.fov = fov;
    // Tight depth range keeps the depth buffer precise (avoids z-fighting between map and plane).
    camera.minZ = Math.max(0.1, dist * 0.05);
    camera.maxZ = dist * 4;
    camera.freezeProjectionMatrix(Matrix.PerspectiveFovLH(fov, W / H, camera.minZ, camera.maxZ));

    const rtt = own(this.createReportRenderTarget(scene, 'reportObliqueRtt', W, H, camera));
    return { camera, rtt };
  }

  private createReportRenderTarget(
    scene: Scene,
    name: string,
    width: number,
    height: number,
    camera: Camera,
  ): RenderTargetTexture {
    const rtt = new RenderTargetTexture(
      name,
      { width, height },
      scene,
      false,
      true,
      Constants.TEXTURETYPE_UNSIGNED_BYTE,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
      true,
      false,
      false,
      Constants.TEXTUREFORMAT_RGBA,
      false,
      4,
    );
    rtt.activeCamera = camera;
    rtt.renderParticles = false;
    rtt.renderSprites = false;
    return rtt;
  }

  private async renderReportTarget(
    context: ReportSceneContext,
    target: RenderTargetTexture,
    plane: Mesh,
    width: number,
    height: number,
    signal: AbortSignal,
  ): Promise<HTMLCanvasElement | null> {
    const { scene } = context;
    try {
      for (let attempt = 0; attempt < 60; attempt++) {
        signal.throwIfAborted();
        const camera = scene.activeCamera;
        const activeCameras = scene.activeCameras;
        const pointerCamera = scene.cameraToUseForPointers;
        const restore = context.forceObjectsVisible();
        let rendered = false;
        try {
          plane.setEnabled(true);
          const excluded = context.excludeLiveMeshes();
          target.renderList = scene.meshes.filter((mesh) => !excluded.has(mesh));
          if (target.isReadyForRendering() || attempt === 59) {
            scene.incrementRenderId();
            scene.resetCachedMaterial();
            target.render();
            rendered = true;
          }
        } finally {
          plane.setEnabled(false);
          if (scene.activeCamera !== camera) scene.activeCamera = camera;
          if (scene.activeCameras !== activeCameras) scene.activeCameras = activeCameras;
          if (scene.cameraToUseForPointers !== pointerCamera) scene.cameraToUseForPointers = pointerCamera;
          restore();
        }
        if (rendered) break;
        await untilCancelled(new Promise((resolve) => requestAnimationFrame(resolve)), signal);
      }

      signal.throwIfAborted();
      const read = target.readPixels();
      const pixels = read ? await untilCancelled(read, signal) : null;
      signal.throwIfAborted();
      return pixels ? pixelsToCanvas(pixels, width, height) : null;
    } finally {
      target.renderList = [];
    }
  }

  private projectReportLabels(
    camera: Camera,
    width: number,
    height: number,
    overlay: ReportHeatmapOverlay,
    toWorld: ReportSceneContext['toWorld'],
  ): ReportSceneLabel[] {
    const transform = camera.getViewMatrix(true).multiply(camera.getProjectionMatrix());
    const viewport = new Viewport(0, 0, width, height);
    const project = (points: ReportOverlayPoint[], kind: ReportSceneLabel['kind']): ReportSceneLabel[] =>
      points
        .map((p) => {
          const world = toWorld({ x: p.x, y: p.y, z: Number(p.z) || 0 });
          const s = Vector3.Project(
            new Vector3(world.x, world.y, world.z),
            Matrix.Identity(),
            transform,
            viewport,
          );
          return { x: s.x, y: s.y, z: s.z, text: p.label, kind };
        })
        .filter((s) => s.z > 0 && s.z < 1)
        .map(({ x, y, text, kind: k }) => ({ x, y, text, kind: k }));

    return [
      ...(overlay.ue.length <= 40 ? project(overlay.ue, 'ue') : []),
      ...project(overlay.ris, 'ris'),
      ...project(overlay.existingBs, 'existingBs'),
      ...project(overlay.suggestedBs, 'suggestedBs'),
    ];
  }
}
