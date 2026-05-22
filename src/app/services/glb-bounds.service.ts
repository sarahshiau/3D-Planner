import { Injectable } from '@angular/core';
import {
  AbstractMesh,
  Engine,
  Scene,
  SceneLoader,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

export type FieldSizeMeters = {
  length: number;
  width: number;
  height: number;
};

/**
 * 讀取 GLB 檔案世界座標包圍盒，推得場域長/寬/高（公尺）。
 * Babylon 座標：X=長、Z=寬、Y=高。
 */
@Injectable({ providedIn: 'root' })
export class GlbBoundsService {
  async measureFieldSizeMeters(file: File): Promise<FieldSizeMeters> {
    const canvas = document.createElement('canvas');
    const engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true,
    });
    const scene = new Scene(engine);
    const url = URL.createObjectURL(file);

    try {
      const result = await SceneLoader.ImportMeshAsync('', url, '', scene, undefined, '.glb');
      const meshes = result.meshes.filter(
        (mesh): mesh is AbstractMesh =>
          !!mesh && mesh.getTotalVertices() > 0 && mesh.isVisible !== false
      );

      if (!meshes.length) {
        return { length: 1, width: 1, height: 1 };
      }

      const min = new Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
      const max = new Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);

      meshes.forEach((mesh) => {
        mesh.computeWorldMatrix(true);
        const box = mesh.getBoundingInfo().boundingBox;
        min.minimizeInPlace(box.minimumWorld);
        max.maximizeInPlace(box.maximumWorld);
      });

      const size = max.subtract(min);
      return {
        length: this.round2(Math.max(0.01, size.x)),
        width: this.round2(Math.max(0.01, size.z)),
        height: this.round2(Math.max(0.01, size.y)),
      };
    } finally {
      URL.revokeObjectURL(url);
      scene.dispose();
      engine.dispose();
    }
  }

  private round2(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
