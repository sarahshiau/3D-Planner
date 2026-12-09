// src/app/services/map-generator.service.ts
// 目的：
// - getOSMData(bbox)：呼叫 Overpass API 抓 OSM 建築資料
// - generateBuildings(scene, data)：解析 Overpass JSON，ExtrudePolygon 生成 Babylon Mesh
// - 每個建築要：
//   1) mesh.metadata 存「原始高度、衰減參數、OSM tags」
//   2) pivot 在底部（確保 scaling.y 調整高度只往上長）

import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { lastValueFrom, fromEvent, takeUntil, timeout, NEVER } from 'rxjs';
import { OsmBuildingParser } from '../utils/osm-building.util';

import {
  Scene,
  Mesh,
  MeshBuilder,
  Vector3,
  StandardMaterial,
  Color3,
} from '@babylonjs/core';

import { environment } from 'src/environments/environment';
import { MapCoordinateService } from './map-coordinate.service';

import earcutImport from 'earcut';
const earcut: any = (earcutImport as any).default ?? (earcutImport as any);

export interface BBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

@Injectable({ providedIn: 'root' })
export class MapGeneratorService {
    private readonly OVERPASS_URLS = [
      environment.localOsmInterpreterUrl,
      'https://overpass-api.de/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter',
      'https://overpass.nchc.org.tw/api/interpreter',
    ];


  constructor(
    private http: HttpClient,
    private coord: MapCoordinateService
  ) {}

  /**
   * getOSMData：
   * - 使用 BBox 抓取 building 的 way（入門版：先不處理 relation multipolygon）
   * - 使用 out geom 直接取得 geometry 座標列
   */
async getOSMData(bbox: BBox, signal?: AbortSignal): Promise<any> {
        // ✅ 防呆：bbox 太大很容易 504 / 回傳超慢
        // 建議：經度/緯度範圍各自不要超過 ~0.01（約 1km 級）
        const dLat = Math.abs(bbox.north - bbox.south);
        const dLon = Math.abs(bbox.east - bbox.west);
        if (dLat > 0.02 || dLon > 0.02) {
        throw new Error(
            `BBox 太大（dLat=${dLat.toFixed(4)}, dLon=${dLon.toFixed(4)}），Overpass 容易超時。請縮小框選範圍（建議 < 0.02）。`
        );
        }

        signal?.throwIfAborted();
        const query = this.buildOverpassQuery(bbox);

        const body = `data=${encodeURIComponent(query)}`;
        const headers = new HttpHeaders({
          'Content-Type': 'application/x-www-form-urlencoded',
        });

        let lastErr: any = null;

        // ✅ 輪詢多個 Overpass 站點（避免單點 504）
        for (const url of this.OVERPASS_URLS) {
        try {
            signal?.throwIfAborted();
            const resp = await lastValueFrom(
            this.http.post(url, body, { headers, responseType: 'json' }).pipe(
              timeout(15000),
              takeUntil(signal ? fromEvent(signal, 'abort') : NEVER)
            )
            );
            return resp;
        } catch (err) {
            signal?.throwIfAborted();
            lastErr = err;
            // 504/429 很常見，直接換下一個 endpoint
            continue;
        }
        }

        throw lastErr ?? new Error('Overpass 全部 endpoint 失敗');
    }


  /**
   * generateBuildings：
   * - 解析 Overpass JSON elements
   * - 將每個 way.geometry（lat/lon）轉成「相對中心點」的 Vector3
   * - ExtrudePolygon(depth=height) 生成 Mesh
   */
generateBuildings(
    scene: Scene,
    data: any,
    bbox?: BBox,
    toScene = (lat: number, lon: number) => this.coord.convertToVector3(lat, lon),
  ): Mesh[] {
    const definitions = new OsmBuildingParser(toScene).parse(data, bbox);
    const meshes: Mesh[] = [];
    try {
      for (const definition of definitions) {
        const mesh = MeshBuilder.ExtrudePolygon(
          'building_' + definition.osmId,
          { shape: definition.footprintVertices.map(p => new Vector3(p.x, 0, p.z)), depth: definition.baseHeightM },
          scene,
          earcut,
        );
        meshes.push(mesh);
        const material = new StandardMaterial('mat_' + definition.osmId, scene);
        material.diffuseColor = new Color3(0.75, 0.75, 0.78);
        material.emissiveColor = new Color3(0.12, 0.12, 0.12);
        material.specularColor = Color3.Black();
        material.specularPower = 16;
        mesh.material = material;
        mesh.metadata = { ...definition, type: 'osm_building', createdAtISO: new Date().toISOString() };
        mesh.computeWorldMatrix(true);
        const bottom = mesh.getBoundingInfo().boundingBox.minimum.y;
        mesh.setPivotPoint(new Vector3(0, bottom, 0));
        mesh.position.y -= bottom;
      }
      return meshes;
    } catch (error) {
      meshes.forEach(mesh => mesh.dispose(false, true));
      throw error;
    }
  }

  // -------------------- helpers --------------------

  private buildOverpassQuery(b: BBox): string {
    // ✅ timeout 降低，避免卡太久；出錯就讓上層換 endpoint
    // ✅ out geom 只拿幾何點
    // ✅ limit 結果量（避免 bbox 內建築太多爆掉）
    return `
      [out:json][timeout:12];
      (
        way["building"](${b.south},${b.west},${b.north},${b.east});
      );
      out geom 200;
    `;
  }





  /** Scene XZ clip rect aligned with mapPreviewGround (same as buildGroundFromBBox). */








  /**
   * Secondary interpretation only: compare active camera view direction (world) to geo-north in scene XZ.
   * Oblique cameras project poorly onto XZ; do not treat as ground truth for flips.
   */


  /** Debug: locate a ground mesh if present (preview ground is created before buildings). */

}
