import { Injectable } from '@angular/core';
import {
  AbstractMesh,
  ArcRotateCamera,
  Color4,
  Engine,
  HemisphericLight,
  Scene,
  SceneLoader,
  Tools,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { buildOutdoorStandardAntennaMesh } from '../utils/outdoor-standard-antenna-mesh.util';

const THUMB_SIZE = 96;

@Injectable({ providedIn: 'root' })
export class ModelToolIconService {
  private readonly cache = new Map<string, string>();

  /** 從 GLB 產生工具列縮圖（與場景放置同一模型） */
  getGlbThumbnail(
    rootUrl: string,
    fileName: string,
    options?: { rotation?: Vector3 }
  ): Promise<string | null> {
    const rot = options?.rotation;
    const rotKey = rot ? `${rot.x},${rot.y},${rot.z}` : '0,0,0';
    const key = `glb:${rootUrl}|${fileName}|${rotKey}`;
    return this.capture(key, async (scene) => {
      const result = await SceneLoader.ImportMeshAsync('', rootUrl, fileName, scene);
      const root = new TransformNode('tool_icon_glb_root', scene);
      if (rot) {
        root.rotation.copyFrom(rot);
      }
      for (const mesh of result.meshes) {
        if (!mesh) continue;
        if (mesh === scene.meshes[0]) continue;
        mesh.setEnabled(true);
        mesh.isPickable = false;
        mesh.parent = root;
      }
    });
  }

  /** 5G 程序化基站縮圖 */
  get5gOutdoorAntennaThumbnail(): Promise<string | null> {
    return this.capture('proc:5g-outdoor-antenna', (scene) => {
      const root = new TransformNode('tool_icon_5g_root', scene);
      buildOutdoorStandardAntennaMesh(scene, root, 0);
    });
  }

  private async capture(
    cacheKey: string,
    populate: (scene: Scene) => void | Promise<void>
  ): Promise<string | null> {
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = THUMB_SIZE;
    canvas.height = THUMB_SIZE;

    const engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true,
      antialias: true,
    });

    try {
      const scene = new Scene(engine);
      scene.clearColor = new Color4(0, 0, 0, 1);

      new HemisphericLight('tool_icon_light', new Vector3(0.2, 1, 0.3), scene);

      const camera = new ArcRotateCamera(
        'tool_icon_cam',
        -Math.PI / 4,
        Math.PI / 2.6,
        10,
        Vector3.Zero(),
        scene
      );
      await populate(scene);

      const meshes = scene.meshes.filter((m) => m.isEnabled() && m.isVisible);
      this.fitCameraToMeshes(camera, meshes);

      scene.render();
      const dataUrl = await Tools.CreateScreenshotUsingRenderTargetAsync(engine, camera, {
        width: THUMB_SIZE,
        height: THUMB_SIZE,
      });

      if (dataUrl) {
        this.cache.set(cacheKey, dataUrl);
      }
      return dataUrl ?? null;
    } catch (err) {
      console.warn('[ModelToolIcon] capture failed', { cacheKey, err });
      return null;
    } finally {
      engine.dispose();
    }
  }

  private fitCameraToMeshes(camera: ArcRotateCamera, meshes: AbstractMesh[]): void {
    if (!meshes.length) return;

    let min = new Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    let max = new Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);

    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
      const bb = mesh.getBoundingInfo().boundingBox;
      min = Vector3.Minimize(min, bb.minimumWorld);
      max = Vector3.Maximize(max, bb.maximumWorld);
    }

    const center = min.add(max).scale(0.5);
    const extent = max.subtract(min);
    const radius = Math.max(extent.x, extent.y, extent.z, 0.5);

    camera.setTarget(center);
    camera.radius = radius * 2.2;
    camera.alpha = -Math.PI / 4;
    camera.beta = Math.PI / 2.65;
    camera.minZ = 0.01;
  }
}
