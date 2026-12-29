import {
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  Vector3,
  type AbstractMesh,
  type Scene,
} from '@babylonjs/core';
import { readRelativeMeters } from '../../../utils/api-coordinate.util';
import { fieldToScenePosition, type SceneCoord3D } from '../../../utils/field-coordinate.util';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';
import { getRayTracingOutput } from '../../../utils/result-payload.util';
import type { CommittedMapMeta } from '../project/gis-project-task-snapshot';
import { readGisFloorBounds } from './gis-scene-geometry';

interface RaySceneContext {
  scene: Scene;
  floor: AbstractMesh | null;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
  result: unknown;
  gpsAnchor: GpsAnchor | null;
  bbox?: CommittedMapMeta['bbox'];
  originAltitude: unknown;
}

export class GisResultRays {
  private context: RaySceneContext | null = null;
  private restoreRenderGroup: (() => void) | null = null;

  private get scene(): Scene | null {
    return this.context?.scene ?? null;
  }
  get meshes(): readonly Mesh[] {
    return this.paths;
  }

  private paths: Mesh[] = [];

  private readonly RAY_TRACING_RENDERING_GROUP = 1;

  private readonly RAY_TUBE_RADIUS_PX = 1.5;

  private readonly RAY_TUBE_MIN_RADIUS_M = 0.02;

  private readonly RAY_TUBE_MAX_RADIUS_M = 0.55;

  private readonly RAY_TUBE_SEGMENT_M = 8;

  private lastCameraSize: { position: Vector3; screenH: number } | null = null;

  clear(): void {
    for (const mesh of this.paths) {
      try {
        mesh?.dispose?.(false, true);
      } catch {}
    }
    this.paths = [];
    this.lastCameraSize = null;
    this.restoreRenderGroup?.();
    this.restoreRenderGroup = null;
    this.context = null;
  }

  private resolveRayGpsAnchor(): GpsAnchor | null {
    const current = this.context?.gpsAnchor ?? null;
    if (current) return current;

    const alt = Number(this.context?.originAltitude);
    const originAlt = Number.isFinite(alt) ? alt : 0;
    const bbox = this.context?.bbox;
    if (bbox && Number.isFinite(bbox.south) && Number.isFinite(bbox.west)) {
      return { originLat: bbox.south, originLon: bbox.west, originAlt };
    }

    const result = this.context?.result;
    const bounds = (
      result as
        | { input?: { map?: { gpsBounds?: { latitudeMin?: unknown; longitudeMin?: unknown } } } }
        | undefined
    )?.input?.map?.gpsBounds;
    const originLat = Number(bounds?.latitudeMin);
    const originLon = Number(bounds?.longitudeMin);
    if (Number.isFinite(originLat) && Number.isFinite(originLon)) {
      return { originLat, originLon, originAlt };
    }
    return null;
  }

  private anchorFromCommittedBBox(): GpsAnchor | null {
    const bbox = this.context?.bbox;
    if (!bbox || !Number.isFinite(bbox.south) || !Number.isFinite(bbox.west)) return null;
    const alt = Number(this.context?.originAltitude);
    return {
      originLat: bbox.south,
      originLon: bbox.west,
      originAlt: Number.isFinite(alt) ? alt : 0,
    };
  }

  private looksLikeGpsPair(lat: number, lon: number, anchor: GpsAnchor | null): boolean {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
    if (anchor) {
      return Math.abs(lat - anchor.originLat) < 1.5 && Math.abs(lon - anchor.originLon) < 1.5;
    }
    return Math.abs(lon) > 90;
  }

  private unwrapRtPoint(raw: unknown): unknown {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const obj = raw as Record<string, unknown>;
    if (obj['latitude'] != null || obj['lat'] != null || obj['xM'] != null || obj['x'] != null) {
      return raw;
    }
    if (obj['position'] != null) return this.unwrapRtPoint(obj['position']);
    if (obj['coordinate'] != null) return obj['coordinate'];
    return raw;
  }

  private normalizeRtPoint(raw: unknown, anchor: GpsAnchor | null): unknown {
    const point = this.unwrapRtPoint(raw);
    if (Array.isArray(point)) {
      const x = Number(point[0]);
      const y = Number(point[1]);
      const z = Number(point[2] ?? 0);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return point;
      const direct = this.looksLikeGpsPair(x, y, anchor);
      const swapped = !direct && this.looksLikeGpsPair(y, x, anchor);
      if (direct || swapped) {
        return {
          latitude: swapped ? y : x,
          longitude: swapped ? x : y,
          zM: Number.isFinite(z) ? z : 0,
        };
      }
      return point;
    }

    if (!point || typeof point !== 'object') return point;
    const obj = point as Record<string, unknown>;
    const latitude = obj['latitude'] ?? obj['lat'];
    const longitude = obj['longitude'] ?? obj['lon'] ?? obj['lng'];
    if (latitude == null || longitude == null) return point;
    return {
      ...obj,
      latitude,
      longitude,
      zM: obj['zM'] ?? obj['heightM'] ?? obj['z'] ?? obj['alt'] ?? 0,
    };
  }

  private rayWorldInFloor(world: { x: number; y: number; z: number }): boolean {
    const bounds = readGisFloorBounds(this.context?.floor ?? null);
    if (!bounds) return true;
    const slack = Math.max(80, bounds.floorW, bounds.floorD);
    return (
      world.x >= bounds.floorMin.x - slack &&
      world.x <= bounds.floorMax.x + slack &&
      world.z >= bounds.floorMin.z - slack &&
      world.z <= bounds.floorMax.z + slack
    );
  }

  private rayPointToWorld(
    raw: unknown,
    anchor: GpsAnchor | null,
  ): { x: number; y: number; z: number } | null {
    const rel = readRelativeMeters(this.normalizeRtPoint(raw, anchor), anchor);
    if (!rel) return null;
    const world = fieldToScenePosition(rel, this.context?.origin);
    if (![world.x, world.y, world.z].every((n) => Number.isFinite(n))) return null;
    return world;
  }

  private rtPointsToScene(rawPoints: unknown[], anchor: GpsAnchor | null): Vector3[] {
    const primary = rawPoints.map((pt) => this.rayPointToWorld(pt, anchor));
    const fallbackAnchor = this.anchorFromCommittedBBox();
    const useFallback =
      !!fallbackAnchor &&
      (anchor == null ||
        Math.abs(fallbackAnchor.originLat - anchor.originLat) > 1e-6 ||
        Math.abs(fallbackAnchor.originLon - anchor.originLon) > 1e-6) &&
      primary.some((world) => world != null && !this.rayWorldInFloor(world));
    const chosen = useFallback
      ? rawPoints.map((pt, index) => {
          const world = primary[index];
          if (world && this.rayWorldInFloor(world)) return world;
          return this.rayPointToWorld(pt, fallbackAnchor) ?? world;
        })
      : primary;

    const scenePoints: Vector3[] = [];
    for (const world of chosen) {
      if (!world) continue;
      const next = new Vector3(world.x, world.y + 0.35, world.z);
      const prev = scenePoints[scenePoints.length - 1];
      if (prev && Vector3.Distance(prev, next) < 0.05) continue;
      scenePoints.push(next);
    }
    return scenePoints.length >= 2 ? scenePoints : [];
  }

  private parseRaySegmentColor(raw: unknown, fallback: Color3): Color3 {
    if (typeof raw !== 'string' || !/^#([0-9a-fA-F]{6})$/.test(raw.trim())) return fallback;
    return Color3.FromHexString(raw.trim());
  }

  private looksLikeRtPoint(raw: unknown): boolean {
    if (Array.isArray(raw)) {
      return raw.length >= 2 && raw.slice(0, 3).every((n) => Number.isFinite(Number(n)));
    }
    if (!raw || typeof raw !== 'object') return false;
    const obj = raw as Record<string, unknown>;
    const hasGps =
      (obj['latitude'] ?? obj['lat']) != null && (obj['longitude'] ?? obj['lon'] ?? obj['lng']) != null;
    const hasMeters = (obj['xM'] ?? obj['x']) != null && (obj['yM'] ?? obj['y'] ?? obj['z']) != null;
    return hasGps || hasMeters;
  }

  private collectRayPolylines(root: unknown): unknown[][] {
    const found: unknown[][] = [];
    const visit = (node: unknown, depth: number): void => {
      if (depth > 7 || node == null) return;
      if (Array.isArray(node)) {
        if (node.length >= 2 && node.every((pt) => this.looksLikeRtPoint(pt))) {
          found.push(node);
          return;
        }
        node.forEach((child) => visit(child, depth + 1));
        return;
      }
      if (typeof node !== 'object') return;
      const obj = node as Record<string, unknown>;
      const start = obj['start'] ?? obj['from'];
      const end = obj['end'] ?? obj['to'];
      if (this.looksLikeRtPoint(start) && this.looksLikeRtPoint(end)) {
        found.push([start, end]);
      }
      Object.values(obj).forEach((child) => visit(child, depth + 1));
    };
    visit(root, 0);
    return found;
  }

  private sceneRadioEndpointPositions(kind: 'antenna' | 'terminal'): Vector3[] {
    if (!this.scene) return [];
    const out: Vector3[] = [];
    for (const mesh of this.scene.meshes) {
      const meta = (mesh.metadata ?? {}) as { type?: string; ownerMeshUniqueId?: number };
      if (meta.type !== kind || meta.ownerMeshUniqueId != null) continue;
      mesh.computeWorldMatrix(true);
      const pos = mesh.getAbsolutePosition();
      if (![pos.x, pos.y, pos.z].every((n) => Number.isFinite(n))) continue;
      out.push(pos.clone());
    }
    return out;
  }

  private snapRayPathToAntenna(points: Vector3[]): Vector3[] {
    const antennas = this.sceneRadioEndpointPositions('antenna');
    if (antennas.length === 0 || points.length < 2) return points;
    const onField = points.some((pt) => this.rayWorldInFloor(pt));
    if (onField) return points;
    const start = points[0];
    let nearest = antennas[0];
    let best = Number.POSITIVE_INFINITY;
    for (const antenna of antennas) {
      const horizontal = Math.hypot(antenna.x - start.x, antenna.z - start.z);
      if (horizontal < best) {
        best = horizontal;
        nearest = antenna;
      }
    }
    const delta = nearest.subtract(start);
    return points.map((pt) => pt.add(delta));
  }

  private densifyRayPath(points: Vector3[]): Vector3[] {
    const out: Vector3[] = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1];
      const to = points[i];
      const steps = Math.max(1, Math.ceil(Vector3.Distance(from, to) / this.RAY_TUBE_SEGMENT_M));
      for (let s = 1; s <= steps; s++) {
        out.push(Vector3.Lerp(from, to, s / steps));
      }
    }
    return out;
  }

  private rayTubeRadiusFunction(path: Vector3[]): (index: number) => number {
    const camera = this.scene?.activeCamera;
    const screenH = Math.max(1, this.scene?.getEngine()?.getRenderHeight() ?? 1);
    const tanHalf = Math.tan((Number((camera as any)?.fov) || 0.8) / 2);
    const camPos = camera?.globalPosition ?? null;
    return (index: number) => {
      if (!camPos) return this.RAY_TUBE_MAX_RADIUS_M;
      const dist = Vector3.Distance(camPos, path[index] ?? path[0]);
      const worldPerPx = (2 * dist * tanHalf) / screenH;
      return Math.min(
        this.RAY_TUBE_MAX_RADIUS_M,
        Math.max(this.RAY_TUBE_MIN_RADIUS_M, worldPerPx * this.RAY_TUBE_RADIUS_PX),
      );
    };
  }

  resize(): void {
    if (this.paths.length === 0) return;
    const camera = this.scene?.activeCamera;
    const engine = this.scene?.getEngine();
    if (!camera || !engine) return;
    const camPos = camera.globalPosition;
    const screenH = engine.getRenderHeight();
    const last = this.lastCameraSize;
    if (last && last.screenH === screenH && Vector3.Distance(last.position, camPos) < 0.3) {
      return;
    }
    this.lastCameraSize = { position: camPos.clone(), screenH };

    for (const tube of this.paths) {
      const path = (tube.metadata as { rayPath?: Vector3[] } | null)?.rayPath;
      if (!path || tube.isDisposed()) continue;
      MeshBuilder.CreateTube(tube.name, {
        path,
        radiusFunction: this.rayTubeRadiusFunction(path),
        tessellation: 6,
        cap: Mesh.CAP_ALL,
        instance: tube,
      });
    }
  }

  private addRayTracingPolyline(name: string, points: Vector3[], color: Color3): void {
    const scene = this.scene;
    if (!scene || points.length < 2) return;
    const path = this.densifyRayPath(this.snapRayPathToAntenna(points));
    try {
      const tube = MeshBuilder.CreateTube(
        name,
        {
          path,
          radiusFunction: this.rayTubeRadiusFunction(path),
          tessellation: 6,
          cap: Mesh.CAP_ALL,
          updatable: true,
        },
        scene,
      );
      tube.metadata = { ...(tube.metadata ?? {}), rayPath: path };
      const mat = new StandardMaterial(`${name}_mat`, scene);
      mat.emissiveColor = color;
      mat.diffuseColor = color;
      mat.disableLighting = true;
      tube.material = mat;
      tube.isPickable = false;
      tube.renderingGroupId = this.RAY_TRACING_RENDERING_GROUP;
      if (!this.restoreRenderGroup) {
        const group = this.RAY_TRACING_RENDERING_GROUP;
        const { autoClear, depth, stencil } = scene.getAutoClearDepthStencilSetup(group);
        this.restoreRenderGroup = () => {
          if (!scene.isDisposed) scene.setRenderingAutoClearDepthStencil(group, autoClear, depth, stencil);
        };
        scene.setRenderingAutoClearDepthStencil(group, false, false, false);
      }
      this.paths.push(tube);
    } catch (err) {
      console.warn('[RayTracing][render path failed]', { name, err });
    }
  }

  show(context: RaySceneContext): void {
    this.clear();
    if (context.scene.isDisposed) return;
    this.context = context;

    const rt = getRayTracingOutput(this.context?.result);
    if (!rt) {
      const result = this.context?.result;
      console.warn('[RayTracing][render] no output.rayTracing', {
        resultKeys: result ? Object.keys(result) : null,
        outputKeys:
          result &&
          typeof result === 'object' &&
          'output' in result &&
          result.output &&
          typeof result.output === 'object'
            ? Object.keys(result.output)
            : null,
      });
      return;
    }

    const anchor = this.resolveRayGpsAnchor();
    const rayColor = new Color3(0.15, 0.95, 1);
    const paths = rt['paths'];
    const pathObj =
      paths && typeof paths === 'object' && !Array.isArray(paths) ? (paths as Record<string, unknown>) : {};
    const items = Array.isArray(pathObj['items']) ? pathObj['items'] : Array.isArray(paths) ? paths : [];
    const fromItems = items.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const pts = (raw as Record<string, unknown>)['points'];
      return Array.isArray(pts) && pts.length >= 2 ? [pts] : [];
    });
    const segments = Array.isArray(pathObj['segments']) ? pathObj['segments'] : [];
    if (paths === 0 || (pathObj['pathCount'] === 0 && !items.length && !segments.length)) return;
    const fromSegments = segments.flatMap((raw) => {
      if (!raw || typeof raw !== 'object') return [];
      const seg = raw as Record<string, unknown>;
      const start = seg['start'] ?? seg['from'];
      const end = seg['end'] ?? seg['to'];
      return this.looksLikeRtPoint(start) && this.looksLikeRtPoint(end) ? [[start, end]] : [];
    });
    const polylines =
      fromItems.length > 0
        ? fromItems
        : fromSegments.length > 0
          ? fromSegments
          : this.collectRayPolylines(paths ?? rt);
    let renderedCount = 0;

    polylines.forEach((apiPoints, index) => {
      const scenePoints = this.rtPointsToScene(apiPoints, anchor);
      if (scenePoints.length < 2) return;
      const color = this.parseRaySegmentColor((apiPoints as unknown as { color?: unknown }).color, rayColor);
      this.addRayTracingPolyline(`ray_tracing_path_${index}`, scenePoints, color);
      renderedCount++;
    });

    if (renderedCount === 0) {
      console.warn('[RayTracing][render] no drawable paths', {
        pathKeys: Object.keys(pathObj),
        itemCount: items.length,
        segmentCount: segments.length,
        anchor,
        sample: polylines[0]?.[0] ?? null,
      });
    }
  }
}
