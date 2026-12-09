import { Color3, MeshBuilder, StandardMaterial, type AbstractMesh, type Scene } from '@babylonjs/core';
import {
  isGisTaskBuilding,
  readGisTaskObstacleFootprint,
  type GisTaskObstacleMeasurement,
} from '../project/gis-task-obstacle';
import type { GisTaskSceneMeasurements } from '../project/gis-project-task-snapshot';
import type { FieldDomainState, ObstacleFieldRow } from '../../../models/field-domain.model';
import { isAccessPointRow } from '../../../models/existing-bs-defaults.helper';
import type { BuildingObstacleMeasurement } from '../../../utils/building-obstacle-normalize.helper';
import type { SceneCoord3D } from '../../../utils/field-coordinate.util';
import { readGisObservationPosition } from './gis-observation-sync';
import type { GisObstacleScene } from './gis-obstacle-scene';
import { WIFI_AP_HEIGHT_M } from './gis-scene-geometry';
import { collectGisAntennaOwners, type GisSceneObjects } from './gis-scene-objects';
import { readGisRegionRectangle } from './gis-zone-sync';

interface TaskSceneContext {
  scene: Scene | null;
  floor: AbstractMesh | null;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
}

export class GisSceneTaskMeasurements {
  private reprojectionMarkers: AbstractMesh[] = [];

  constructor(
    private readonly obstacles: GisObstacleScene,
    private readonly objects: GisSceneObjects,
    private readonly context: () => TaskSceneContext,
  ) {}

  hasSimulationAntenna(scene: Scene | null): boolean {
    if (!scene) return false;
    try {
      return collectGisAntennaOwners(scene).some((owner) => owner.isEnabled());
    } catch {
      return true;
    }
  }

  obstacle(row: ObstacleFieldRow): GisTaskObstacleMeasurement {
    const mesh = this.obstacles.resolveObstacleMeshFromRow(row);
    const enriched = mesh && isGisTaskBuilding(row) ? this.withBuildingFootprint(row, mesh) : row;
    const raw = readGisTaskObstacleFootprint(enriched);
    const footprint =
      isGisTaskBuilding(enriched) && raw.length >= 3
        ? this.obstacles.footprintVerticesToFieldFootprintPoints(raw as { x?: number; z?: number }[], mesh)
        : [];
    return {
      row: enriched,
      position: this.obstacles.readObstacleFieldPosition(enriched, mesh),
      footprintPoints: footprint.length >= 3 ? footprint : null,
    };
  }

  private withBuildingFootprint(row: ObstacleFieldRow, mesh: AbstractMesh): ObstacleFieldRow {
    const metadata = mesh.metadata ?? {};
    const footprintVertices =
      Array.isArray(metadata.footprintVertices) && metadata.footprintVertices.length >= 3
        ? metadata.footprintVertices
        : Array.isArray(row.metadata?.footprintVertices)
          ? row.metadata.footprintVertices
          : undefined;
    return {
      ...row,
      isBuildingObstacle: true,
      metadata: { ...row.metadata, ...metadata, ...(footprintVertices ? { footprintVertices } : {}) },
    };
  }

  read(
    field: FieldDomainState,
    dimensions: { length: number; width: number; height: number },
    mapAltitude: number | undefined,
  ): GisTaskSceneMeasurements {
    const { scene, floor, origin } = this.context();
    const sceneBuildingMeshes = this.buildings(scene, floor, dimensions);
    const floorHeight = this.floorHeight(scene, floor, field.existingBs, dimensions.height, mapAltitude);
    const obstacles = field.obstacles.map((row) => this.obstacle(row));
    const legacyObservations = field.subfields.length
      ? []
      : field.observes.map((row) => {
          const mesh = this.obstacles.resolveObstacleMeshFromRow(row);
          const center = mesh ? readGisObservationPosition(mesh, origin) : row;
          const rectangle = mesh ? readGisRegionRectangle(mesh) : { width: 50, length: 50, angleDeg: 0 };
          return { x: center.x, y: center.y, ...rectangle };
        });
    return { sceneBuildingMeshes, floorHeight, obstacles, legacyObservations };
  }

  reset(): void {
    for (const marker of this.reprojectionMarkers) {
      if (!marker.isDisposed()) marker.dispose(false, true);
    }
    this.reprojectionMarkers = [];
  }

  private buildings(
    scene: Scene | null,
    floor: AbstractMesh | null,
    dimensions: { length: number; width: number },
  ): BuildingObstacleMeasurement[] {
    if (!scene) return [];
    const flags = globalThis as typeof globalThis & {
      __dbgBuildingReproject?: boolean;
      __dbgBuildingReprojectLimit?: number;
    };
    const showDebug = flags.__dbgBuildingReproject === true;
    if (showDebug) this.reset();
    const floorMin = floor?.getBoundingInfo().boundingBox.minimumWorld;
    const floorMinX = floorMin?.x ?? 0;
    const floorMinZ = floorMin?.z ?? 0;
    const fieldWidth = Number(dimensions.length);
    const fieldLength = Number(dimensions.width);
    return scene.meshes
      .filter((mesh) => mesh.metadata?.type === 'building')
      .map((mesh, index) => {
        const bounds = mesh.getBoundingInfo()?.boundingBox;
        const centerX = bounds?.centerWorld.x ?? mesh.position.x;
        const centerZ = bounds?.centerWorld.z ?? mesh.position.z;
        const x = centerX - floorMinX;
        const z = centerZ - floorMinZ;
        if (fieldWidth > 0 && fieldLength > 0 && (x < 0 || z < 0 || x > fieldWidth || z > fieldLength)) {
          console.warn('[Building][RangeCheck][OUT]', {
            meshName: mesh.name,
            osmId: String(mesh.metadata?.osmId ?? mesh.metadata?.osm_id ?? ''),
            x,
            y: z,
            fieldWidth,
            fieldLength,
            floorMinWorld: { x: floorMinX, z: floorMinZ },
            bboxCenterWorld: { x: centerX, z: centerZ },
          });
        }
        if (showDebug && index < (flags.__dbgBuildingReprojectLimit ?? 5)) {
          this.showReprojection(scene, mesh.name, centerX, centerZ, floorMinX + x, floorMinZ + z);
        }
        return {
          name: mesh.name,
          metadata: { ...mesh.metadata, finalLocalForMesh: { x, z } },
          boundingBox: bounds
            ? {
                minimumWorld: {
                  x: bounds.minimumWorld.x,
                  y: bounds.minimumWorld.y,
                  z: bounds.minimumWorld.z,
                },
                maximumWorld: {
                  x: bounds.maximumWorld.x,
                  y: bounds.maximumWorld.y,
                  z: bounds.maximumWorld.z,
                },
                centerWorld: { x: bounds.centerWorld.x, y: bounds.centerWorld.y, z: bounds.centerWorld.z },
              }
            : undefined,
          position: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z },
        };
      });
  }

  private floorHeight(
    scene: Scene | null,
    floor: AbstractMesh | null,
    stations: FieldDomainState['existingBs'],
    settingsHeight: number,
    mapAltitude: number | undefined,
  ): number {
    const fromSettings = Number(settingsHeight);
    const roundPositive = (value: number) =>
      Number.isFinite(value) && value > 0 ? Number(value.toFixed(4)) : 0;
    const floorMinY = floor?.getBoundingInfo().boundingBox.minimumWorld.y ?? 0;
    let maxTopY = floorMinY;
    const apMeshIds = new Set<number>();
    for (const row of stations) {
      if (!isAccessPointRow(row)) continue;
      const baseY = Number(row.z);
      if (Number.isFinite(baseY)) maxTopY = Math.max(maxTopY, baseY + WIFI_AP_HEIGHT_M);
      const owner = this.objects.findFieldTarget(scene, row);
      if (owner) {
        apMeshIds.add(owner.uniqueId);
        for (const child of owner.getChildMeshes()) apMeshIds.add(child.uniqueId);
      }
    }
    // The AP display scale also affects the bounds reported by its ancestors.
    const includeMesh = (mesh: AbstractMesh) => !apMeshIds.has(mesh.uniqueId);
    for (const mesh of scene?.meshes ?? []) {
      if (mesh === floor || !includeMesh(mesh)) continue;
      const type = String(mesh.metadata?.type ?? '').toLowerCase();
      const name = mesh.name.toLowerCase();
      if (type === 'ground' || type === 'floor' || name.includes('ground') || name.includes('floor'))
        continue;
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(true, false);
      if (
        'thinInstanceRefreshBoundingInfo' in mesh &&
        'thinInstanceCount' in mesh &&
        typeof mesh.thinInstanceRefreshBoundingInfo === 'function' &&
        Number(mesh.thinInstanceCount) > 0
      ) {
        mesh.thinInstanceRefreshBoundingInfo(true);
      }
      const top = mesh.getHierarchyBoundingVectors(true, apMeshIds.size ? includeMesh : undefined).max.y;
      if (Number.isFinite(top)) maxTopY = Math.max(maxTopY, top);
    }
    const height = Math.max(0, maxTopY - floorMinY);
    if (height > 0) return roundPositive(height);
    if (Number.isFinite(fromSettings) && fromSettings > 0) return roundPositive(fromSettings);
    return scene ? roundPositive(Number(mapAltitude)) : 0;
  }

  private showReprojection(
    scene: Scene,
    name: string,
    centerX: number,
    centerZ: number,
    x: number,
    z: number,
  ): void {
    const green = MeshBuilder.CreateSphere(`__dbg_bldg_green_${name}`, { diameter: 4 }, scene);
    green.position.set(centerX, 20, centerZ);
    const greenMaterial = new StandardMaterial(`__dbg_bldg_gmat_${name}`, scene);
    greenMaterial.emissiveColor = Color3.Green();
    greenMaterial.disableLighting = true;
    green.material = greenMaterial;

    const red = MeshBuilder.CreateSphere(`__dbg_bldg_red_${name}`, { diameter: 4 }, scene);
    red.position.set(x, 20.5, z);
    const redMaterial = new StandardMaterial(`__dbg_bldg_rmat_${name}`, scene);
    redMaterial.emissiveColor = Color3.Red();
    redMaterial.disableLighting = true;
    red.material = redMaterial;
    this.reprojectionMarkers.push(green, red);
  }
}
