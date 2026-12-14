import {
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
  type AssetContainer,
  type Scene,
} from '@babylonjs/core';
import type { Subscription } from 'rxjs';
import type { AntennaApiDto } from '../../../models/antenna/antenna.api.dto';
import { isWifiAntennaName } from '../../../utils/radio-band-options.util';
import type {
  CandidateBsFieldRow,
  CandidateRisFieldRow,
  IntelligentPanelFieldRow,
} from '../../../models/field-domain.model';
import {
  getExistingBsFieldDefaults,
  getWifiExistingBsFieldDefaults,
} from '../../../models/existing-bs-defaults.helper';
import { resolveAntennaDisplayFieldsFromAntenna } from '../../../models/existing-bs-settings.helper';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import type { AntennaService } from '../../../services/antenna.service';
import type { ResourceCatalogService } from '../../../services/resource-catalog.service';
import type { SceneCoord3D } from '../../../utils/field-coordinate.util';
import { buildOutdoorStandardAntennaMesh } from '../../../utils/outdoor-standard-antenna-mesh.util';
import { selectDefaultAntenna } from '../../../utils/resource-catalog.util';
import { moveOwnerOriginToModelBottom, readFieldScenePose } from './field-scene-pose';
import type { GisPlacementSurface } from './gis-placement';
import {
  attachMeshesToOwner,
  clampOwnerPositionToFloorBounds,
  reparentLooseChildrenToOwner,
  WIFI_AP_HEIGHT_M,
} from './gis-scene-geometry';
import { createGisObjectOwner, type GisSceneObjects } from './gis-scene-objects';
import { createGisRisModel } from './gis-stage-models';

interface RadioLocation {
  scene: Scene;
  floor: AbstractMesh | null;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
}

const DEFAULT_ANTENNA_HEIGHT_M = 5;
const STANDARD_ANTENNA_TARGET_HEIGHT_M = 2.0;
const RIS_PANEL_WIDTH_M = 1.2;
const RIS_PANEL_MODEL_WIDTH = 6;
export const PLACEABLE_MARKER_VISUAL_SCALE = 1.3;
const PLACEABLE_MARKER_HEAD_RADIUS_M = 0.22;
export const PLACEABLE_MARKER_STEM_HEIGHT_M = 1.05;
const PLACEABLE_MARKER_STEM_RADIUS_M = 0.04;
export const PLACEABLE_MARKER_BASE_RADIUS_M = 0.38;
export const DEFAULT_ANTENNA_ROT = new Vector3(-Math.PI / 2, 0, 0);

export class GisRadioScenePlacement {
  private __placeableSeq = 0;
  private antennas: AntennaApiDto[] = [];
  planningAntennas: { value: string; label: string }[] = [];
  private antennaLoad: Subscription | null = null;

  constructor(
    private readonly fieldDomainStore: FieldDomainStoreService,
    private readonly objects: GisSceneObjects,
  ) {}

  preloadAntennas(catalog: Pick<AntennaService, 'getAntennasAsDto'>, session: string): void {
    if (!session.trim() || this.antennaLoad) return;
    this.antennaLoad = catalog.getAntennasAsDto(session).subscribe({
      next: (ants) => {
        this.antennas = ants ?? [];
        this.planningAntennas = this.antennas
          .filter((a) => Number(a.antennaID) > 0 && !isWifiAntennaName(a.antennaName))
          .map((a) => ({ value: String(a.antennaID), label: a.antennaName }));
      },
      error: () => {
        this.antennas = [];
      },
    });
  }

  defaultAntenna(preferWifi = false): AntennaApiDto | null {
    const antenna = selectDefaultAntenna(this.antennas, preferWifi);
    if (!antenna) return null;
    return typeof structuredClone === 'function'
      ? structuredClone(antenna)
      : JSON.parse(JSON.stringify(antenna));
  }

  closeCatalog(): void {
    this.antennaLoad?.unsubscribe();
    this.antennaLoad = null;
    this.antennas = [];
    this.planningAntennas = [];
  }

  async defaultRis(catalog: Pick<ResourceCatalogService, 'defaultRis'>, signal?: AbortSignal) {
    try {
      return await catalog.defaultRis(signal);
    } catch {
      return { risID: null, profileID: null };
    }
  }

  async placeCatalogRis(
    point: Vector3,
    placedOn: GisPlacementSurface,
    catalog: Pick<ResourceCatalogService, 'defaultRis'>,
    currentLocation: () => RadioLocation | null,
  ): Promise<void> {
    const defaults = await this.defaultRis(catalog);
    const location = currentLocation();
    if (location && !location.scene.isDisposed) this.placeRis(location, point, placedOn, defaults);
  }

  placeImportedAntenna(
    location: RadioLocation,
    point: Vector3,
    placedOn: GisPlacementSurface,
    template: TransformNode | null,
    antennaForBs: AntennaApiDto | null,
    band: string,
  ): Mesh | undefined {
    const { scene } = location;
    if (!template) {
      console.warn('[Phase4][Antenna] spawn aborted: template not loaded');
      return;
    }
    const instanceRoot = template.clone('antenna_instance_root', null);
    if (!instanceRoot) {
      console.warn('[Phase4][Antenna] clone failed');
      return;
    }
    instanceRoot.setEnabled(true);
    const owner = createGisObjectOwner(scene, 'antenna_owner', 0.01, point, false);
    owner.rotation = DEFAULT_ANTENNA_ROT.clone();
    (instanceRoot as any).parent = owner;
    instanceRoot.position = Vector3.Zero();
    const childMeshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes() : [];
    for (const m of childMeshes) {
      m.setEnabled(true);
      m.isPickable = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'antenna',
        itemId: 'antenna',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }
    attachMeshesToOwner(instanceRoot as any, childMeshes);
    reparentLooseChildrenToOwner(this.objects, owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });
    attachMeshesToOwner(instanceRoot as any, childMeshes);
    reparentLooseChildrenToOwner(this.objects, owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });
    attachMeshesToOwner(instanceRoot as any, childMeshes);
    reparentLooseChildrenToOwner(this.objects, owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });
    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      type: 'antenna',
      itemId: 'antenna',
      placedOn,
    };
    let minY = Infinity;
    let maxY = -Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
    }
    const height = Math.max(0.001, maxY - minY);
    const s = DEFAULT_ANTENNA_HEIGHT_M / height;
    owner.scaling = new Vector3(s, s, s);
    minY = Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
    }
    owner.position.y += (point.y ?? owner.position.y) - minY;
    clampOwnerPositionToFloorBounds(location.floor, owner);
    const antennaFlat = resolveAntennaDisplayFieldsFromAntenna(antennaForBs);
    const defaults = getExistingBsFieldDefaults(antennaForBs, band);
    const existingBsRow = this.fieldDomainStore.addExistingBs({
      ...readFieldScenePose(owner, location.origin),
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
      antenna: antennaForBs,
      ...defaults,
      ...antennaFlat,
      antennaName: antennaFlat.antennaName || 'antenna',
      objectName: 'antenna',
    });
    this.objects.register(
      existingBsRow.id,
      'existingBs',
      owner,
      childMeshes[0] ?? null,
      'antenna',
      'antenna',
    );
    this.objects.bindIdentity(owner, existingBsRow.id, 'existingBs', 'antenna');
    return owner;
  }

  placeStandardAntenna(
    location: RadioLocation,
    point: Vector3,
    placedOn: GisPlacementSurface,
    antennaForBs: AntennaApiDto | null,
    band: string,
    keepPointHeight: boolean,
    savedId?: number,
  ): Mesh {
    const { scene } = location;
    const owner = createGisObjectOwner(scene, 'antenna_std_owner', 0.25, point, true);
    const yaw = DEFAULT_ANTENNA_ROT?.y ?? 0;
    owner.rotation = new Vector3(0, yaw, 0);
    owner.metadata = owner.metadata ?? {};
    owner.metadata.type = 'antenna';
    owner.metadata.itemId = 'antenna_1';
    const root = new TransformNode('antenna_std_root', scene);
    root.parent = owner;
    buildOutdoorStandardAntennaMesh(scene, root, owner.uniqueId);
    const meshes = root.getChildMeshes(false);
    const poleMeshes = meshes.filter((m) => (m as any)?.metadata?.role === 'pole');
    const topMeshes = meshes.filter((m) => (m as any)?.metadata?.role !== 'pole');
    let poleTopY = -Infinity;
    for (const m of poleMeshes) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      poleTopY = Math.max(poleTopY, b.maximumWorld.y);
    }
    let topMinY = Infinity;
    for (const m of topMeshes) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      topMinY = Math.min(topMinY, b.minimumWorld.y);
    }
    if (Number.isFinite(poleTopY) && Number.isFinite(topMinY)) {
      const deltaY = poleTopY - topMinY;
      const topNode = root.getChildTransformNodes(false).find((n) => n.name === 'antenna_std_top');
      if (topNode) {
        topNode.position.y += deltaY;
      } else {
        // Fallback: shift all non-pole meshes if top transform cannot be found.
        for (const m of topMeshes) {
          m.position.y += deltaY;
        }
      }
      let alignedTopMinY = Infinity;
      for (const m of topMeshes) {
        m.computeWorldMatrix(true);
        const b = m.getBoundingInfo().boundingBox;
        alignedTopMinY = Math.min(alignedTopMinY, b.minimumWorld.y);
      }
    } else {
      console.warn('[ALIGN] invalid bounds', {
        poleTopY,
        topMinY,
        poleCount: poleMeshes.length,
        topCount: topMeshes.length,
      });
    }
    owner.rotation.x = 0;
    owner.rotation.z = 0;
    const childMeshes = root.getChildMeshes ? root.getChildMeshes() : [];
    for (const m of childMeshes) {
      m.isPickable = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'antenna',
        itemId: 'antenna_1',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }
    attachMeshesToOwner(root, childMeshes);
    reparentLooseChildrenToOwner(this.objects, owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      return meta.ownerMeshUniqueId === owner.uniqueId;
    });
    const poleMeshesAfter = childMeshes.filter((m) => (m as any)?.metadata?.role === 'pole');
    const topMeshesAfter = childMeshes.filter((m) => (m as any)?.metadata?.role !== 'pole');
    let poleTopYAfter = -Infinity;
    for (const m of poleMeshesAfter) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      poleTopYAfter = Math.max(poleTopYAfter, b.maximumWorld.y);
    }
    let topMinYAfterHierarchy = Infinity;
    for (const m of topMeshesAfter) {
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      topMinYAfterHierarchy = Math.min(topMinYAfterHierarchy, b.minimumWorld.y);
    }
    if (Number.isFinite(poleTopYAfter) && Number.isFinite(topMinYAfterHierarchy)) {
      const deltaYAfterHierarchy = poleTopYAfter - topMinYAfterHierarchy;
      if (Math.abs(deltaYAfterHierarchy) > 1e-6) {
        for (const m of topMeshesAfter) {
          m.position.y += deltaYAfterHierarchy;
        }
      }
    }
    let poleBottomY = Infinity;
    let bodyBottomY = Infinity;
    let bodyTopY = -Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      const role = (cm as any)?.metadata?.role;
      poleBottomY = Math.min(poleBottomY, bb.minimumWorld.y);
      if (role === 'pole') continue;
      bodyBottomY = Math.min(bodyBottomY, bb.minimumWorld.y);
      if (role !== 'rod') bodyTopY = Math.max(bodyTopY, bb.maximumWorld.y);
    }
    let poleLength = 0;
    let scale = 1;
    if (Number.isFinite(poleBottomY) && Number.isFinite(bodyBottomY) && Number.isFinite(bodyTopY)) {
      const originShift = owner.position.y - bodyBottomY;
      for (const child of owner.getChildren()) {
        if (child instanceof TransformNode) child.position.y += originShift;
      }
      poleLength = bodyBottomY - poleBottomY;
      const bodyHeight = bodyTopY - poleBottomY;
      if (bodyHeight > 1e-6) scale = STANDARD_ANTENNA_TARGET_HEIGHT_M / bodyHeight;
    }
    owner.scaling = new Vector3(scale, scale, scale);
    owner.metadata.visualBaseScale = scale;
    owner.position.y = (point.y ?? 0) + (keepPointHeight ? 0 : poleLength * scale);
    clampOwnerPositionToFloorBounds(location.floor, owner);
    const antennaFlat = resolveAntennaDisplayFieldsFromAntenna(antennaForBs);
    const defaults = getExistingBsFieldDefaults(antennaForBs, band);
    const existingBsRow = this.fieldDomainStore.addExistingBs(
      {
        ...readFieldScenePose(owner, location.origin),
        rxGain: 0,
        ownerMeshId: owner.uniqueId,
        antenna: antennaForBs,
        ...defaults,
        ...antennaFlat,
        antennaName: antennaFlat.antennaName || 'antenna',
        objectName: 'antenna',
      },
      savedId,
    );
    this.objects.register(existingBsRow.id, 'existingBs', owner, root, 'antenna', 'antenna_1');
    this.objects.bindIdentity(owner, existingBsRow.id, 'existingBs', 'antenna');
    return owner;
  }

  placeWifiAccessPoint(
    location: RadioLocation,
    point: Vector3,
    placedOn: GisPlacementSurface,
    template: AssetContainer | null,
    antennaForBs: AntennaApiDto | null,
    band: string,
    savedId?: number,
  ): Mesh | undefined {
    const { scene } = location;
    if (!template) {
      console.warn('[Phase4][WiFiBs] 生成中止：模板未載入');
      return;
    }
    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e5)}`;
    const entries = template.instantiateModelsToScene((name) => `${name}_das_${stamp}`, true);
    const instanceRoot = new TransformNode(`das_antenna_instance_root_${stamp}`, scene);
    for (const node of entries.rootNodes ?? []) {
      if (!node) continue;
      node.parent = instanceRoot;
      node.setEnabled(true);
    }
    const owner = createGisObjectOwner(scene, 'das_antenna_owner', 0.01, point, true);
    owner.rotation = Vector3.Zero();
    instanceRoot.parent = owner;
    instanceRoot.position = Vector3.Zero();
    instanceRoot.rotation = Vector3.Zero();
    instanceRoot.scaling = Vector3.One();
    const childMeshes = instanceRoot.getChildMeshes ? instanceRoot.getChildMeshes(false) : [];
    for (const m of childMeshes) {
      m.setEnabled(true);
      m.isPickable = true;
      m.isVisible = true;
      m.metadata = {
        ...(m.metadata ?? {}),
        type: 'antenna',
        itemId: 'das_antenna',
        placedOn,
        ownerMeshUniqueId: owner.uniqueId,
      };
    }
    (owner as any).metadata = {
      ...((owner as any).metadata ?? {}),
      type: 'antenna',
      itemId: 'das_antenna',
      placedOn,
    };
    let minY = Infinity;
    let maxY = -Infinity;
    for (const cm of childMeshes) {
      cm.computeWorldMatrix(true);
      const bb = cm.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
    }
    const height = Math.max(0.001, maxY - minY);
    const s = WIFI_AP_HEIGHT_M / height;
    owner.scaling = new Vector3(s, s, s);
    (owner as any).metadata.visualBaseScale = s;
    moveOwnerOriginToModelBottom(owner, childMeshes);
    owner.position.y = point.y ?? owner.position.y;
    clampOwnerPositionToFloorBounds(location.floor, owner);
    const antennaFlat = resolveAntennaDisplayFieldsFromAntenna(antennaForBs);
    const defaults = getWifiExistingBsFieldDefaults(antennaForBs, band);
    const existingBsRow = this.fieldDomainStore.addExistingBs(
      {
        ...readFieldScenePose(owner, location.origin),
        rxGain: 0,
        ownerMeshId: owner.uniqueId,
        antenna: antennaForBs,
        ...defaults,
        ...antennaFlat,
        antennaName: antennaFlat.antennaName || 'WiFi AP',
        objectName: 'das_antenna',
      },
      savedId,
    );
    this.objects.register(
      existingBsRow.id,
      'existingBs',
      owner,
      childMeshes[0] ?? null,
      'antenna',
      'das_antenna',
    );
    this.objects.bindIdentity(owner, existingBsRow.id, 'existingBs', 'antenna');
    return owner;
  }

  placeRis(
    location: RadioLocation,
    point: Vector3,
    placedOn: GisPlacementSurface,
    defaultRisInit: { risID: number | null; profileID: number | null },
  ): IntelligentPanelFieldRow {
    const { scene } = location;
    const timestamp = Date.now();
    const risMesh = createGisRisModel(scene, `ris_panel_${timestamp}`);
    const owner = createGisObjectOwner(scene, `ris_owner_${timestamp}`, 0.01, point, true);
    risMesh.parent = owner;
    risMesh.position = Vector3.Zero();
    owner.metadata = {
      type: 'ris',
      risId: timestamp,
      placedOn,
      blocksSignal: true,
    };
    const childMeshes = risMesh.getChildMeshes ? risMesh.getChildMeshes() : [];
    attachMeshesToOwner(risMesh, childMeshes);
    reparentLooseChildrenToOwner(this.objects, owner, (mesh) => {
      const meta = (mesh as any)?.metadata ?? {};
      const meshName = (mesh?.name ?? '').toLowerCase();
      return (
        meta.ownerMeshUniqueId === owner.uniqueId || meshName.includes(`ris_panel_${timestamp}`.toLowerCase())
      );
    });
    const risScale = RIS_PANEL_WIDTH_M / RIS_PANEL_MODEL_WIDTH;
    owner.scaling.setAll(risScale);
    owner.metadata.visualBaseScale = risScale;
    moveOwnerOriginToModelBottom(owner, owner.getChildMeshes(false));
    owner.position.y = point.y ?? owner.position.y;
    const { x, y, z, angle } = readFieldScenePose(owner, location.origin);
    const risRow = this.fieldDomainStore.addIntelligentPanel({
      x,
      y,
      z,
      angle,
      position: { x, y, z },
      objectName: 'ris_panel',
      risID: defaultRisInit.risID,
      risId: defaultRisInit.risID,
      profileID: defaultRisInit.profileID,
      profileId: defaultRisInit.profileID,
      insHorizontal: 0,
      installHorizontalAngle: 0,
      insVertical: 0,
      installVerticalAngle: 0,
      rxGain: 0,
      ownerMeshId: owner.uniqueId,
    });
    this.objects.register(risRow.id, 'intelligentPanel', owner, risMesh, 'ris', 'ris_panel');
    this.objects.bindIdentity(owner, risRow.id, 'intelligentPanel', 'ris');
    return risRow;
  }

  placeCandidate(
    location: RadioLocation,
    point: Vector3,
    placedOn: GisPlacementSurface,
    markerType: 'antenna_placeable' | 'ris_placeable',
  ): CandidateBsFieldRow | CandidateRisFieldRow {
    const { scene } = location;
    const color = markerType === 'antenna_placeable' ? new Color3(1, 0, 0) : new Color3(0.12, 0.53, 0.95);
    const seq = ++this.__placeableSeq;
    const root = MeshBuilder.CreateBox(`${markerType}_owner_${seq}`, { size: 0.05 }, scene);
    root.isVisible = false;
    root.isPickable = true;
    root.position.copyFrom(point);
    const headRadius = PLACEABLE_MARKER_HEAD_RADIUS_M;
    const stemHeight = PLACEABLE_MARKER_STEM_HEIGHT_M;
    const stemRadius = PLACEABLE_MARKER_STEM_RADIUS_M;
    const baseRadius = PLACEABLE_MARKER_BASE_RADIUS_M;
    const mat = new StandardMaterial(`${markerType}_mat_${seq}`, scene);
    mat.diffuseColor = color;
    mat.emissiveColor = color.scale(0.15);
    mat.specularColor = new Color3(0.25, 0.25, 0.25);
    mat.specularPower = 64;
    const head = MeshBuilder.CreateSphere(
      `${markerType}_head_${seq}`,
      { diameter: headRadius * 2, segments: 48 },
      scene,
    );
    head.parent = root;
    head.material = mat;
    head.position.y = stemHeight + headRadius * 0.55;
    head.isPickable = true;
    const stem = MeshBuilder.CreateCylinder(
      `${markerType}_stem_${seq}`,
      { height: stemHeight, diameter: stemRadius * 2, tessellation: 24 },
      scene,
    );
    stem.parent = root;
    stem.material = mat;
    stem.position.y = stemHeight * 0.5;
    stem.isPickable = true;
    const baseDisc = MeshBuilder.CreateDisc(
      `${markerType}_base_${seq}`,
      { radius: baseRadius, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE },
      scene,
    );
    baseDisc.parent = root;
    baseDisc.rotation.x = Math.PI / 2;
    baseDisc.position.y = 0.01;
    const baseMat = new StandardMaterial(`${markerType}_base_mat_${seq}`, scene);
    baseMat.diffuseColor = color.scale(0.35);
    baseMat.emissiveColor = color.scale(0.05);
    baseMat.alpha = 0.85;
    baseDisc.material = baseMat;
    baseDisc.isPickable = true;
    const md = {
      type: markerType,
      itemId: markerType,
      placedOn,
    };
    head.metadata = { ...(head.metadata ?? {}), ...md };
    stem.metadata = { ...(stem.metadata ?? {}), ...md };
    baseDisc.metadata = { ...(baseDisc.metadata ?? {}), ...md };
    root.metadata = {
      ...(root.metadata ?? {}),
      ...md,
      visualBaseScale: PLACEABLE_MARKER_VISUAL_SCALE,
    };
    attachMeshesToOwner(root, [head, stem, baseDisc]);
    root.computeWorldMatrix(true);
    let minY = Infinity;
    for (const mesh of [head, stem, baseDisc]) {
      mesh.computeWorldMatrix(true);
      minY = Math.min(minY, mesh.getBoundingInfo().boundingBox.minimumWorld.y);
    }
    if (Number.isFinite(minY)) {
      root.position.y += (point.y ?? 0) - minY;
    }
    root.computeWorldMatrix(true);
    const candidateBs = markerType === 'antenna_placeable';
    const pose = {
      ...readFieldScenePose(root, location.origin),
      ownerMeshId: root.uniqueId,
      objectName: markerType,
    };
    const row = candidateBs
      ? this.fieldDomainStore.addCandidateBs(pose)
      : this.fieldDomainStore.addCandidateRis(pose);
    this.objects.register(row.id, row.category, root, head, row.category, markerType);
    this.objects.bindIdentity(root, row.id, row.category, markerType);
    return row;
  }
}
