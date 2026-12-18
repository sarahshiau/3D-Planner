// src/app/services/map-preview.service.ts
import { Injectable } from '@angular/core';
import * as L from 'leaflet';
import { environment } from 'src/environments/environment';

import {
  Scene,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  DynamicTexture,
  Texture,
  Vector3,
  TransformNode,
  AbstractMesh,
  Color3,
  VertexBuffer,
} from '@babylonjs/core';

import { MapCoordinateService } from './map-coordinate.service';
import { MapGeneratorService, BBox as GenBBox } from './map-generator.service';
import type { CommittedMapData } from '../models/committed-map-data.model';

export interface GeneratedSceneAssets {
  root: TransformNode;
  ground: Mesh;
  buildingsRoot: TransformNode;
  bbox: GenBBox;
  zoom: number;
  texture: DynamicTexture;
}

@Injectable({ providedIn: 'root' })
export class MapPreviewService {
  constructor(
    private coord: MapCoordinateService,
    private mapGen: MapGeneratorService
  ) {}

  generateCommitted(
    scene: Scene,
    { bbox, zoom }: Pick<CommittedMapData, 'bbox' | 'zoom'>,
    options: { includeBuildings: boolean; signal: AbortSignal },
  ): Promise<GeneratedSceneAssets> {
    const bounds = L.latLngBounds(L.latLng(bbox.south, bbox.west), L.latLng(bbox.north, bbox.east));
    return this.generate(scene, bounds, zoom ?? 17, options);
  }

  async generate(
    scene: Scene,
    bounds: L.LatLngBounds,
    zoom = 18,
    options?: { includeBuildings?: boolean; signal?: AbortSignal }
  ): Promise<GeneratedSceneAssets> {
    const includeBuildings = options?.includeBuildings !== false;
    
    const bbox: GenBBox = {
      south: bounds.getSouthWest().lat,
      west: bounds.getSouthWest().lng,
      north: bounds.getNorthEast().lat,
      east: bounds.getNorthEast().lng,
    };

    const previewZoom = Math.max(18, zoom ?? 18);

    // ReferencePoint：Mercator center
    const centerLon = (bbox.west + bbox.east) / 2;
    const ySouth = this.coord.latToMercYPublic(bbox.south);
    const yNorth = this.coord.latToMercYPublic(bbox.north);
    const yMid = (ySouth + yNorth) / 2;
    const centerLat = this.coord.mercYToLat(yMid);
    this.coord.setReferencePoint(centerLat, centerLon);
    const reference = { ...this.coord.refPoint };
    const toScene = (lat: number, lon: number) => this.coord.convertAtReference(lat, lon, reference);

    const controller = new AbortController();
    const signal = controller.signal;
    const cancel = () => controller.abort(options?.signal?.reason);
    options?.signal?.throwIfAborted();
    options?.signal?.addEventListener('abort', cancel, { once: true });
    const timeoutId = setTimeout(() => controller.abort(new Error('Map loading timeout')), 60000);
    const disposeObserver = scene.onDisposeObservable.add(() => controller.abort());

    const root = new TransformNode('mapPreviewRoot', scene);
    root.setEnabled(false);
    try {
    
    // Ground
    const ground = this.buildGroundFromBBox(scene, bbox);
    ground.setParent(root);

    // Tiles -> bbox texture -> apply to ground
    const bboxTex = await this.createBBoxTextureFromTiles(scene, bbox, previewZoom, signal);
    signal.throwIfAborted();
    const mat = new StandardMaterial('mapPreviewGroundMat', scene);
    mat.diffuseTexture = bboxTex;
    const previewTex = mat.diffuseTexture as Texture;
    previewTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    previewTex.wrapV = Texture.CLAMP_ADDRESSMODE;

    // Identity texture transform; axis mapping image X→world X / image Y→world Z is done on mesh UV (u↔v swap on mapPreviewGround).
    previewTex.uScale = 1;
    previewTex.uOffset = 0;
    previewTex.vScale = 1;
    previewTex.vOffset = 0;
    previewTex.uAng = 0;
    previewTex.vAng = 0;
    previewTex.wAng = 0;
    previewTex.uRotationCenter = 0.5;
    previewTex.vRotationCenter = 0.5;
    previewTex.wRotationCenter = 0.5;

    // [UX] Make map ground readable: unlit/emissive to avoid dark look & avoid specular glare
    mat.disableLighting = true;
    // Let the texture be self-lit (stable across camera angles)
    if (mat.diffuseTexture) {
      mat.emissiveTexture = mat.diffuseTexture;
    }
    mat.emissiveColor = new Color3(1, 1, 1);
    // Avoid glare
    mat.specularColor = Color3.Black();
    mat.specularPower = 16;

    ground.material = mat;

    // Buildings (optional — history restore uses obstacleList instead of OSM footprints)
    const buildingsRoot = new TransformNode('mapPreviewBuildingsRoot', scene);
    buildingsRoot.setParent(root);

    if (includeBuildings) {
      const osm = await this.mapGen.getOSMData(bbox, signal);
      signal.throwIfAborted();
      const meshes = this.mapGen.generateBuildings(scene, osm, bbox, toScene);
      if (!Array.isArray(meshes)) {
        throw new Error('Building generation failed: invalid mesh result');
      }
      for (const m of meshes as AbstractMesh[]) {
        m.setParent(buildingsRoot);
      }
    }

    signal.throwIfAborted();
    root.setEnabled(true);
    return { root, ground, buildingsRoot, bbox, zoom: previewZoom, texture: bboxTex };
    } catch (error) {
      controller.abort();
      root.dispose(false, true);
      throw error;
    } finally {
      clearTimeout(timeoutId);
      options?.signal?.removeEventListener('abort', cancel);
      scene.onDisposeObservable.remove(disposeObserver);
    }
  }

  disposeAssets(assets: GeneratedSceneAssets | null): void {
    if (!assets) return;

    try {
      const mat = assets.ground.material as any;
      const tex = mat?.diffuseTexture as any;
      if (tex?.dispose) tex.dispose();
      if (mat?.dispose) mat.dispose();

      assets.ground.dispose(false, true);
      assets.buildingsRoot?.dispose(false, true);
      assets.root?.dispose(false, true);
    } catch (e) {
      console.warn('[MapPreviewService] disposeAssets error', e);
    }
  }

  private buildGroundFromBBox(scene: Scene, bbox: GenBBox): Mesh {
    const sw = this.coord.convertToVector3(bbox.south, bbox.west);
    const se = this.coord.convertToVector3(bbox.south, bbox.east);
    const ne = this.coord.convertToVector3(bbox.north, bbox.east);
    const nw = this.coord.convertToVector3(bbox.north, bbox.west);

    const width = Math.abs(se.x - sw.x);
    const height = Math.abs(nw.z - sw.z);

    const center = new Vector3((sw.x + ne.x) / 2, 0, (sw.z + ne.z) / 2);

    const ground = MeshBuilder.CreateGround('mapPreviewGround', { width, height }, scene);
    ground.position = center;
    ground.isPickable = true;
    ground.receiveShadows = true;

    this.swapMapPreviewGroundMeshUvAxes(ground);

    return ground;
  }

  /** Swap u↔v so canvas horizontal (image X / texture u) maps along world +X and canvas vertical (image Y / texture v) along world +Z. */
  private swapMapPreviewGroundMeshUvAxes(ground: Mesh): void {
    const uv = ground.getVerticesData(VertexBuffer.UVKind);
    if (!uv || uv.length < 4) return;
    for (let i = 0; i < uv.length; i += 2) {
      const u = uv[i];
      const v = uv[i + 1];
      uv[i] = v;
      uv[i + 1] = u;
    }
    ground.updateVerticesData(VertexBuffer.UVKind, uv);
  }

  /* -------------------- Tiles pipeline (mosaic -> crop bbox-only) -------------------- */

  private async createBBoxTextureFromTiles(scene: Scene, bbox: GenBBox, zoom: number, signal: AbortSignal): Promise<DynamicTexture> {
    const tileSize = 256;
    const { xMin, xMax, yMin, yMax } = this.bboxToTileRange(bbox, zoom);

    const tilesX = xMax - xMin + 1;
    const tilesY = yMax - yMin + 1;
    const texW = tilesX * tileSize;
    const texH = tilesY * tileSize;

    const mosaic = new DynamicTexture('tile_mosaic', { width: texW, height: texH }, scene, false);
    const mosaicCtx = mosaic.getContext();

    const loadOne = (x: number, y: number) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        signal.throwIfAborted();
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const finish = () => {
          signal.removeEventListener('abort', cancel);
          img.onload = null;
          img.onerror = null;
        };
        const cancel = () => {
          finish();
          img.removeAttribute('src');
          reject(signal.reason);
        };
        signal.addEventListener('abort', cancel, { once: true });
        img.onload = () => { finish(); resolve(img); };
        img.onerror = () => { finish(); reject(new Error('Map tile loading failed')); };
        img.src = L.Util.template(environment.localOsmTileUrl, { z: zoom, x, y });
      });

    const tasks: Promise<void>[] = [];
    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) {
        tasks.push(
          loadOne(x, y).then((img) => {
            const dx = (x - xMin) * tileSize;
            const dy = (y - yMin) * tileSize;
            mosaicCtx.drawImage(img, dx, dy, tileSize, tileSize);
          })
        );
      }
    }
    try {
    await Promise.all(tasks);
    signal.throwIfAborted();
    mosaic.update();

    // bbox corners -> world pixel
    const swPx = this.lonLatToWorldPixel(bbox.west, bbox.south, zoom, tileSize);
    const nePx = this.lonLatToWorldPixel(bbox.east, bbox.north, zoom, tileSize);

    const mosaicOriginPx = { x: xMin * tileSize, y: yMin * tileSize };

    const left = swPx.x - mosaicOriginPx.x;
    const right = nePx.x - mosaicOriginPx.x;
    const top = nePx.y - mosaicOriginPx.y;
    const bottom = swPx.y - mosaicOriginPx.y;

    const cropLeft = Math.floor(Math.min(left, right));
    const cropRight = Math.ceil(Math.max(left, right));
    const cropTop = Math.floor(Math.min(top, bottom));
    const cropBottom = Math.ceil(Math.max(top, bottom));

    const cropW = Math.max(1, cropRight - cropLeft);
    const cropH = Math.max(1, cropBottom - cropTop);

    const upscale = 2;
    const maxOutputSize = 4096;
    const outW = Math.min(maxOutputSize, Math.max(1, cropW * upscale));
    const outH = Math.min(maxOutputSize, Math.max(1, cropH * upscale));

    const bboxTex = new DynamicTexture('bbox_only_tex', { width: outW, height: outH }, scene, false);
    const bboxCtx = bboxTex.getContext() as CanvasRenderingContext2D;
    const mosaicCanvas = (mosaic.getContext() as CanvasRenderingContext2D).canvas as HTMLCanvasElement;

    bboxCtx.imageSmoothingEnabled = true;
    bboxCtx.drawImage(
      mosaicCanvas,
      cropLeft,
      cropTop,
      cropW,
      cropH,
      0,
      0,
      outW,
      outH
    );
    bboxTex.update();

    return bboxTex;
    } finally {
      mosaic.dispose();
    }
  }

  private bboxToTileRange(bbox: GenBBox, z: number): { xMin: number; xMax: number; yMin: number; yMax: number } {
    const t1 = this.lonLatToTile(bbox.west, bbox.north, z);
    const t2 = this.lonLatToTile(bbox.east, bbox.south, z);

    return {
      xMin: Math.min(t1.x, t2.x),
      xMax: Math.max(t1.x, t2.x),
      yMin: Math.min(t1.y, t2.y),
      yMax: Math.max(t1.y, t2.y),
    };
  }

  private lonLatToTile(lon: number, lat: number, z: number): { x: number; y: number } {
    const n = Math.pow(2, z);
    const x = Math.floor(((lon + 180) / 360) * n);

    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);

    return { x, y };
  }

  private lonLatToWorldPixel(lon: number, lat: number, z: number, tileSize: number): { x: number; y: number } {
    const n = Math.pow(2, z);
    const x = ((lon + 180) / 360) * n * tileSize;

    const latRad = (lat * Math.PI) / 180;
    const y =
      ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
      n *
      tileSize;

    return { x, y };
  }
}
