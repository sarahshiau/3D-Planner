import {
  AbstractMesh,
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  StandardMaterial,
  Vector3,
  type TransformNode,
} from '@babylonjs/core';
import type { GoalMode } from '../editing/editor-events';
import { bindGlbOwnerToFieldRow } from './glb-field-scene-sync';
import type { GlbObstacleSync } from './glb-obstacle-sync';
import type { GlbProjectSettings } from './glb-project-settings';
import type { GlbRadioSync } from './glb-radio-sync';
import type { GlbRegionSync } from './glb-region-sync';
import {
  isMovableGlbMeshName,
  isVerticalGlbMeshName,
  makeGlbMaterialDoubleSided,
  type GlbFurniture,
  type GlbSceneRuntime,
} from './glb-scene-runtime';

type PlacementMode =
  | 'none'
  | 'landscape'
  | 'antenna'
  | 'terminal'
  | 'observeZone'
  | 'customZone'
  | 'obstacle'
  | 'ris'
  | 'model';

type EditableKind = 'obstacle' | 'landscape' | 'antenna' | 'terminal' | 'observe' | 'zone' | 'model';

type ModelAssetConfig = {
  fileName: string;
  label: string;
  kind: EditableKind;
  fieldCategory?: string;
  targetHeightM: number;
  rotation?: Vector3;
  rootUrl?: string;
};

export class GlbPlacement {
  private readonly RIS_PANEL_WIDTH_M = 0.3;
  private readonly RIS_PANEL_HEIGHT_M = 0.2;
  private readonly RIS_PANEL_DEPTH_M = 0.025;
  placementMode: PlacementMode = 'none';
  selectedToolId: string | null = null;
  private pendingExtraModelFile: File | null = null;
  lastExtraGlbName = '';
  private placementCounter = 1;
  private readonly defaultAntennaRotation = new Vector3(-Math.PI / 2, 0, 0);
  private readonly defaultTerminalRotation = new Vector3(-Math.PI / 2, 0, 0);
  private readonly modelAssets: Record<string, ModelAssetConfig> = {
    antenna: {
      fileName: 'das_antenna.glb',
      label: '基站',
      kind: 'antenna',
      fieldCategory: 'existingBs',
      targetHeightM: 1.8,
      rotation: this.defaultAntennaRotation,
    },
    terminal: {
      fileName: 'phone.glb',
      label: '行動終端',
      kind: 'terminal',
      fieldCategory: 'ue',
      targetHeightM: 0.15,
      rotation: this.defaultTerminalRotation,
    },
    tree: {
      fileName: 'jungle_tree.glb',
      label: '樹木',
      kind: 'landscape',
      fieldCategory: 'obstacle',
      targetHeightM: 4.2,
    },
  };

  constructor(
    private readonly sceneRuntime: GlbSceneRuntime,
    private readonly settings: GlbProjectSettings,
    private readonly obstacleSync: GlbObstacleSync,
    private readonly radioSync: GlbRadioSync,
    private readonly regionSync: GlbRegionSync,
    private readonly resolveOwner: (mesh: AbstractMesh) => Mesh | null,
    private readonly focusMesh: (mesh: Mesh) => void,
    private readonly canUseRis: () => boolean,
  ) {}

  private get scene() {
    return this.sceneRuntime.scene;
  }
  private get camera() {
    return this.sceneRuntime.camera;
  }
  private get baseModelRoot() {
    return this.sceneRuntime.baseRoot;
  }
  private get groundPicker() {
    return this.sceneRuntime.ground;
  }

  selectTool(shape: string | { id?: string }, goalMode: GoalMode): void {
    const resolvedKey = (typeof shape === 'string' ? shape : (shape?.id ?? '')).toString().trim();
    const normalizedKey = resolvedKey.toLowerCase();

    if (
      (normalizedKey === 'ris_panel' ||
        normalizedKey === 'ris_placeable' ||
        normalizedKey.startsWith('ris')) &&
      !this.canUseRis()
    ) {
      this.clearTool();
      return;
    }

    if (
      goalMode === 'simulation' &&
      (resolvedKey === 'antenna_placeable' || resolvedKey === 'ris_placeable')
    ) {
      return;
    }

    if (this.selectedToolId === resolvedKey && this.placementMode !== 'none') {
      this.clearTool();
      return;
    }

    this.selectedToolId = resolvedKey;

    if (resolvedKey === 'box' || resolvedKey === 'cylinder') {
      this.placementMode = 'obstacle';
      return;
    }

    if (resolvedKey === 'tree' || resolvedKey.startsWith('landscape')) {
      this.placementMode = 'landscape';
      return;
    }

    if (resolvedKey.startsWith('terminal') || resolvedKey.startsWith('phone')) {
      this.placementMode = 'terminal';
      return;
    }

    if (resolvedKey === 'observe_rect') {
      this.placementMode = 'observeZone';
      return;
    }

    if (resolvedKey === 'zone_rect') {
      this.placementMode = 'customZone';
      return;
    }

    if (resolvedKey.startsWith('ris')) {
      this.placementMode = 'ris';
      return;
    }

    if (
      resolvedKey === 'das_antenna' ||
      resolvedKey.startsWith('das_antenna') ||
      resolvedKey.startsWith('antenna')
    ) {
      this.placementMode = 'antenna';
      return;
    }

    this.clearTool();
  }

  selectExtraModel(file: File): void {
    this.pendingExtraModelFile = file;
    this.lastExtraGlbName = file.name;
    this.selectedToolId = 'extra_glb';
    this.placementMode = 'model';
  }

  cancel(): void {
    this.pendingExtraModelFile = null;
    this.clearTool();
  }

  close(): void {
    this.cancel();
    this.lastExtraGlbName = '';
  }

  placeAtPointer(): Promise<void> {
    return this.placePendingItem(this.getPointerPlacementPosition());
  }

  registerBaseFurnitureObstacle(furniture: GlbFurniture): void {
    if (furniture.mesh.isDisposed() || furniture.mesh.getScene() !== this.scene) return;
    const { owner, row } = this.obstacleSync.addFurniture(
      furniture,
      this.getDefaultObstacleMaterial('primitive'),
      (position, size) => this.createEditableOwner('obstacle', furniture.label, position, size),
    );
    bindGlbOwnerToFieldRow(owner, row);
  }

  private async importExtraModelFile(file: File, position: Vector3): Promise<void> {
    const scene = this.scene;
    const meshes = await this.sceneRuntime.importFile(file, `extra_${Date.now()}`);
    if (!meshes || this.scene !== scene) return;
    const owner = this.createEditableOwner(
      'model',
      file.name,
      position,
      this.scalePlacementVector(new Vector3(1, 1, 1)),
    );
    owner.metadata = {
      ...owner.metadata,
      fileName: file.name,
    };

    meshes.forEach((mesh) => {
      if (mesh instanceof Mesh && mesh.name !== owner.name) {
        mesh.parent = owner;
        this.markChildEditable(mesh, owner, 'model');
      }
    });

    this.applyComponentPlacementScaleToOwner(owner);
    this.alignPlacedOwnerBottom(owner, position.y);
    this.lastExtraGlbName = file.name;
    this.focusMesh(owner);
  }

  async placePendingItem(position: Vector3): Promise<void> {
    const scene = this.scene;
    const shapeId = this.selectedToolId;
    const placementPosition = this.resolvePlacementPosition(position);

    if (this.placementMode === 'model' && this.pendingExtraModelFile) {
      const file = this.pendingExtraModelFile;
      this.pendingExtraModelFile = null;
      await this.importExtraModelFile(file, placementPosition);
      if (this.scene === scene) this.clearTool();
      return;
    }

    if (shapeId === 'box' || shapeId === 'cylinder') {
      this.placePrimitive(shapeId, placementPosition);
    } else if (shapeId === 'tree') {
      await this.placeLandscape(placementPosition);
    } else if (shapeId === 'phone') {
      await this.placeTerminal(placementPosition);
    } else if (shapeId === 'observe_rect') {
      this.placeObserveZone(placementPosition);
    } else if (shapeId === 'zone_rect') {
      this.placeZone(placementPosition);
    } else if (shapeId === 'ris_panel' || (this.placementMode === 'ris' && shapeId !== 'ris_placeable')) {
      this.placeRis(placementPosition);
    } else if (shapeId === 'antenna_placeable') {
      this.placeCandidateAntenna(placementPosition);
    } else if (shapeId === 'ris_placeable') {
      this.placeCandidateRis(placementPosition);
    } else {
      await this.placeAntenna(placementPosition);
    }

    if (this.scene === scene) this.clearTool();
  }

  private placePrimitive(type: 'box' | 'cylinder', position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const sizeVec = this.scalePlacementVector(new Vector3(2.4, 2.4, 2.4));
    const owner = this.createEditableOwner(
      'obstacle',
      type === 'box' ? '立方體' : '圓柱體',
      position,
      sizeVec,
    );
    const mesh =
      type === 'box'
        ? MeshBuilder.CreateBox(
            `box_${Date.now()}`,
            { width: sizeVec.x, height: sizeVec.y, depth: sizeVec.z },
            this.scene,
          )
        : MeshBuilder.CreateCylinder(
            `cylinder_${Date.now()}`,
            { height: sizeVec.y, diameter: sizeVec.x },
            this.scene,
          );

    mesh.parent = owner;
    mesh.position.y = sizeVec.y * 0.5;
    mesh.material = this.createStandardMaterial(`mat_${Date.now()}`, new Color3(1, 1, 1));
    this.markChildEditable(mesh, owner, 'obstacle');
    this.alignPlacedOwnerBottom(owner, position.y);
    const row = this.obstacleSync.addPrimitive(
      owner,
      mesh,
      type,
      this.getDefaultObstacleMaterial('primitive'),
    );
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  private async placeAntenna(position: Vector3): Promise<void> {
    const owner = await this.createOwnerFromModelAsset(this.modelAssets.antenna, position);
    if (!owner || owner.getScene() !== this.scene) return;
    const row = this.radioSync.addExistingBs(owner, position.y, this.settings.state.band);
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  private placeRis(position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const risSize = this.scalePlacementVector(
      new Vector3(this.RIS_PANEL_WIDTH_M, this.RIS_PANEL_HEIGHT_M, this.RIS_PANEL_DEPTH_M),
    );
    const owner = this.createEditableOwner('antenna', '智慧反射面板', position, risSize);
    owner.metadata.fieldCategory = 'intelligentPanel';
    owner.metadata.glbmapKind = 'antenna';

    const panel = this.buildRisPanelMesh(`ris_panel_${Date.now()}`, owner, risSize);
    this.markChildEditable(panel, owner, 'antenna');
    panel.metadata = {
      ...(panel.metadata ?? {}),
      type: 'ris',
      risComponent: 'main_panel',
    };

    this.alignPlacedOwnerBottom(owner, position.y);

    const row = this.radioSync.addExistingRis(owner, panel, position.y);
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  /** 與 EditScene 相同風格：綠色 PBR 板 + 格線，預設寬 30cm。 */
  private buildRisPanelMesh(
    name: string,
    owner: Mesh,
    panelSize: Vector3 = new Vector3(this.RIS_PANEL_WIDTH_M, this.RIS_PANEL_HEIGHT_M, this.RIS_PANEL_DEPTH_M),
  ): Mesh {
    if (!this.scene) {
      throw new Error('Scene has not been initialized');
    }

    const panelW = panelSize.x;
    const panelH = panelSize.y;
    const panelD = panelSize.z;
    const halfW = panelW * 0.5;
    const halfH = panelH * 0.5;
    const faceZ = panelD * 0.5 + 0.002;

    const panel = MeshBuilder.CreateBox(
      `${name}_panel`,
      { width: panelW, height: panelH, depth: panelD },
      this.scene,
    );
    panel.parent = owner;
    panel.position.y = halfH;

    const pbr = new PBRMaterial(`${name}_pbr`, this.scene);
    pbr.albedoColor = new Color3(1.0, 1.0, 0.0);
    pbr.alpha = 0.5;
    pbr.transparencyMode = 2;
    pbr.metallic = 0.1;
    pbr.roughness = 0.3;
    pbr.directIntensity = 1.2;
    pbr.environmentIntensity = 0.8;
    pbr.emissiveColor = new Color3(0.0, 1.0, 0.0);
    pbr.emissiveIntensity = 0.15;
    panel.material = pbr;
    panel.isPickable = true;

    const gridColor = new Color3(0.0, 1.0, 0.0);
    const gridCellSize = 0.05;
    const lineRadius = 0.0015;

    for (let x = -halfW; x <= halfW + 1e-6; x += gridCellSize) {
      const vLine = MeshBuilder.CreateTube(
        `${name}_vline_${Math.round(x * 1000)}`,
        {
          path: [new Vector3(x, -halfH, faceZ), new Vector3(x, halfH, faceZ)],
          radius: lineRadius,
          updatable: false,
        },
        this.scene,
      );
      vLine.parent = panel;
      vLine.isPickable = false;
      const lineMat = new StandardMaterial(`${name}_vline_mat_${Math.round(x * 1000)}`, this.scene);
      lineMat.emissiveColor = gridColor;
      lineMat.alpha = 0.65;
      lineMat.backFaceCulling = false;
      vLine.material = lineMat;
    }

    for (let y = -halfH; y <= halfH + 1e-6; y += gridCellSize) {
      const hLine = MeshBuilder.CreateTube(
        `${name}_hline_${Math.round(y * 1000)}`,
        {
          path: [new Vector3(-halfW, y, faceZ), new Vector3(halfW, y, faceZ)],
          radius: lineRadius,
          updatable: false,
        },
        this.scene,
      );
      hLine.parent = panel;
      hLine.isPickable = false;
      const lineMat = new StandardMaterial(`${name}_hline_mat_${Math.round(y * 1000)}`, this.scene);
      lineMat.emissiveColor = gridColor;
      lineMat.alpha = 0.65;
      lineMat.backFaceCulling = false;
      hLine.material = lineMat;
    }

    const frameMat = new StandardMaterial(`${name}_frame_mat`, this.scene);
    frameMat.emissiveColor = new Color3(0.3, 0.3, 0.35);
    frameMat.specularColor = new Color3(0.6, 0.6, 0.6);

    const frameTop = MeshBuilder.CreateBox(
      `${name}_frame_top`,
      { width: panelW + 0.02, height: 0.01, depth: panelD + 0.01 },
      this.scene,
    );
    frameTop.parent = panel;
    frameTop.position.y = halfH + 0.005;
    frameTop.isPickable = false;
    frameTop.material = frameMat;

    const frameBottom = MeshBuilder.CreateBox(
      `${name}_frame_bottom`,
      { width: panelW + 0.02, height: 0.01, depth: panelD + 0.01 },
      this.scene,
    );
    frameBottom.parent = panel;
    frameBottom.position.y = -halfH - 0.005;
    frameBottom.isPickable = false;
    frameBottom.material = frameMat.clone(`${name}_frame_mat_bottom`);

    return panel;
  }

  private placeCandidateAntenna(position: Vector3): void {
    const owner = this.createMarker('antenna', '可放置基站位置', position, new Color3(0.35, 0.55, 1));
    const row = this.radioSync.addCandidateBs(owner, position.y);
    bindGlbOwnerToFieldRow(owner, row);
  }

  private placeCandidateRis(position: Vector3): void {
    const owner = this.createMarker('antenna', '可放置RIS位置', position, new Color3(0.55, 0.95, 1));
    const row = this.radioSync.addCandidateRis(owner, position.y);
    bindGlbOwnerToFieldRow(owner, row);
  }

  private async placeTerminal(position: Vector3): Promise<void> {
    const owner = await this.createOwnerFromModelAsset(this.modelAssets.terminal, position);
    if (!owner || owner.getScene() !== this.scene) return;
    const row = this.radioSync.addUe(owner, position.y);
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  private placeObserveZone(position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const zoneSize = this.scalePlacementVector(new Vector3(3, 0.9, 3));
    const owner = this.createEditableOwner('observe', '觀測區', position, zoneSize);
    const box = this.createRegionBoxMesh(`observe_zone_${Date.now()}`, owner, zoneSize, 'observe');
    this.alignPlacedOwnerBottom(owner, position.y);
    const row = this.regionSync.addObserve(owner, box);
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  private placeZone(position: Vector3): void {
    if (!this.scene) {
      return;
    }

    const zoneSize = this.scalePlacementVector(new Vector3(2.4, 0.72, 2.4));
    const owner = this.createEditableOwner('zone', '自訂分區', position, zoneSize);
    const box = this.createRegionBoxMesh(`zone_${Date.now()}`, owner, zoneSize, 'zone');
    this.alignPlacedOwnerBottom(owner, position.y);
    const row = this.regionSync.addZone(owner, box);
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  private async placeLandscape(position: Vector3): Promise<void> {
    const owner = await this.createOwnerFromModelAsset(this.modelAssets.tree, position);
    if (!owner || owner.getScene() !== this.scene) return;
    const row = this.obstacleSync.addLandscape(owner, position, this.getDefaultObstacleMaterial('landscape'));
    bindGlbOwnerToFieldRow(owner, row);
    this.focusMesh(owner);
  }

  private createMarker(kind: EditableKind, label: string, position: Vector3, color: Color3): Mesh {
    const owner = this.createEditableOwner(
      kind,
      label,
      position,
      this.scalePlacementVector(new Vector3(0.8, 1.3, 0.8)),
    );
    const headRadius = this.scalePlacementLength(0.18);
    const stemHeight = this.scalePlacementLength(0.9);
    const stemRadius = this.scalePlacementLength(0.035);
    const baseRadius = this.scalePlacementLength(0.36);
    const material = this.createStandardMaterial(`markerMat_${Date.now()}`, color, 0.95);
    material.emissiveColor = color.scale(0.15);

    const head = MeshBuilder.CreateSphere(
      `marker_head_${Date.now()}`,
      { diameter: headRadius * 2, segments: 48 },
      this.scene!,
    );
    head.parent = owner;
    head.position.y = stemHeight + headRadius * 0.55;
    head.material = material;
    this.markChildEditable(head, owner, kind);

    const stem = MeshBuilder.CreateCylinder(
      `marker_stem_${Date.now()}`,
      { height: stemHeight, diameter: stemRadius * 2, tessellation: 24 },
      this.scene!,
    );
    stem.parent = owner;
    stem.position.y = stemHeight * 0.5;
    stem.material = material;
    this.markChildEditable(stem, owner, kind);

    const base = MeshBuilder.CreateDisc(
      `marker_base_${Date.now()}`,
      { radius: baseRadius, tessellation: 48, sideOrientation: Mesh.DOUBLESIDE },
      this.scene!,
    );
    base.parent = owner;
    base.rotation.x = Math.PI / 2;
    base.position.y = 0.01;
    base.material = this.createStandardMaterial(`markerBaseMat_${Date.now()}`, color.scale(0.35), 0.85);
    this.markChildEditable(base, owner, kind);

    this.alignPlacedOwnerBottom(owner, position.y);
    this.focusMesh(owner);
    return owner;
  }

  private resolvePlacementPosition(position: Vector3): Vector3 {
    const resolved = position.clone();
    resolved.y = this.resolvePlacementSurfaceY(position.y);
    return resolved;
  }

  private resolvePlacementSurfaceY(fallbackY: number): number {
    if (!this.scene) {
      return fallbackY;
    }

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => {
      return this.isSurfacePickTarget(mesh);
    });

    if (!pick?.hit || !pick.pickedPoint) {
      return fallbackY;
    }

    return this.resolvePlacementSurfaceYFromPick(pick, fallbackY);
  }

  private resolvePlacementSurfaceYFromPick(
    pick:
      | {
          pickedMesh?: AbstractMesh | null;
          pickedPoint?: Vector3 | null;
          getNormal?: (useWorldCoordinates?: boolean) => Vector3 | null;
        }
      | null
      | undefined,
    fallbackY: number,
  ): number {
    if (!pick?.pickedPoint) {
      return fallbackY;
    }

    const pickedMesh = pick.pickedMesh ?? null;
    if (pickedMesh === this.groundPicker) {
      return this.groundPicker?.position.y ?? fallbackY;
    }

    const editableOwner = pickedMesh ? this.resolveOwner(pickedMesh) : null;
    if (editableOwner) {
      return this.getOwnerWorldBounds(editableOwner).maximum.y;
    }

    if (pickedMesh) {
      pickedMesh.computeWorldMatrix(true);
      pickedMesh.refreshBoundingInfo(false, false);
      const bounds = pickedMesh.getBoundingInfo()?.boundingBox ?? null;
      if (bounds) {
        const normal = pick.getNormal?.(true);
        const isUpwardSurface = !!normal && normal.y > 0.35;
        const pickedNameRaw = String(pickedMesh.name ?? '')
          .trim()
          .toLowerCase();
        const pickedName = pickedNameRaw.startsWith('base_')
          ? pickedNameRaw.slice('base_'.length)
          : pickedNameRaw;

        // 牆面/門窗：維持點擊高度，不跳到 mesh 最高點（智慧反射面板貼牆用）
        if (isVerticalGlbMeshName(pickedName)) {
          return pick.pickedPoint.y;
        }

        if (
          isUpwardSurface ||
          pickedMesh.metadata?.movable === true ||
          isMovableGlbMeshName(pickedName) ||
          pickedName.startsWith('floor_')
        ) {
          return bounds.maximumWorld.y;
        }

        return pick.pickedPoint.y;
      }
    }

    return pick.pickedPoint.y;
  }

  private async createOwnerFromModelAsset(config: ModelAssetConfig, position: Vector3): Promise<Mesh | null> {
    const scene = this.scene;
    const childMeshes = await this.sceneRuntime.importAsset(
      config.rootUrl ?? 'assets/models/',
      config.fileName,
    );
    if (!childMeshes || this.scene !== scene) return null;
    const owner = this.createEditableOwner(config.kind, config.label, Vector3.Zero(), Vector3.One());
    owner.metadata.fieldCategory = config.fieldCategory ?? config.kind;
    if (config.rotation) {
      owner.rotation.copyFrom(config.rotation);
    }

    childMeshes.forEach((mesh) => {
      mesh.parent = owner;
      mesh.setEnabled(true);
      mesh.isPickable = true;
      makeGlbMaterialDoubleSided(mesh);
      this.markChildEditable(mesh, owner, config.kind);
    });

    this.scaleOwnerToTargetHeight(owner, config.targetHeightM);
    this.applyComponentPlacementScaleToOwner(owner);
    owner.position.copyFrom(position);
    this.alignPlacedOwnerBottom(owner, position.y);
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
    return owner;
  }

  private scaleOwnerToTargetHeight(owner: Mesh, targetHeightM: number): void {
    const bounds = this.getOwnerWorldBounds(owner);
    const currentHeight = Math.max(0.001, bounds.size.y);
    const scale = targetHeightM / currentHeight;
    owner.scaling.set(scale, scale, scale);
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }

  private alignOwnerBottomToWorldY(owner: Mesh, targetWorldY: number): void {
    const bounds = this.getOwnerWorldBounds(owner);
    owner.position.y += targetWorldY - bounds.minimum.y;
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }

  private alignPlacedOwnerBottom(owner: Mesh, surfaceY: number): void {
    owner.getChildMeshes(true).forEach((mesh) => {
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);
    });
    owner.computeWorldMatrix(true);
    owner.refreshBoundingInfo(false, false);
    this.alignOwnerBottomToWorldY(owner, surfaceY);
  }

  private getOwnerWorldBounds(owner: AbstractMesh | TransformNode): {
    minimum: Vector3;
    maximum: Vector3;
    size: Vector3;
    center: Vector3;
  } {
    const meshes =
      owner.getChildMeshes?.(true).filter((mesh) => mesh.isEnabled() && mesh.getTotalVertices() > 0) ?? [];
    if (!meshes.length && owner instanceof AbstractMesh) {
      owner.computeWorldMatrix(true);
      owner.refreshBoundingInfo(false, false);
      const box = owner.getBoundingInfo().boundingBox;
      const size = box.maximumWorld.subtract(box.minimumWorld);
      return {
        minimum: box.minimumWorld.clone(),
        maximum: box.maximumWorld.clone(),
        size,
        center: box.minimumWorld.add(box.maximumWorld).scale(0.5),
      };
    }

    const min = new Vector3(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY);
    const max = new Vector3(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY);
    meshes.forEach((mesh) => {
      mesh.computeWorldMatrix(true);
      mesh.refreshBoundingInfo(false, false);
      const box = mesh.getBoundingInfo().boundingBox;
      min.minimizeInPlace(box.minimumWorld);
      max.maximizeInPlace(box.maximumWorld);
    });

    const size = max.subtract(min);
    return {
      minimum: min,
      maximum: max,
      size,
      center: min.add(max).scale(0.5),
    };
  }

  private createEditableOwner(kind: EditableKind, label: string, position: Vector3, size: Vector3): Mesh {
    const owner = MeshBuilder.CreateBox(
      `glbmap_owner_${this.placementCounter++}_${kind}`,
      {
        width: Math.max(size.x, 0.2),
        height: Math.max(size.y, 0.2),
        depth: Math.max(size.z, 0.2),
      },
      this.scene!,
    );
    owner.position.copyFrom(position);
    owner.visibility = 0;
    owner.isPickable = false;
    owner.metadata = {
      glbmapEditable: true,
      glbmapOwnerId: owner.uniqueId,
      glbmapKind: kind,
      label,
      fieldCategory: kind,
      rowId: null,
    };
    return owner;
  }

  private markChildEditable(mesh: AbstractMesh, owner: Mesh, kind: EditableKind): void {
    mesh.isPickable = true;
    mesh.metadata = {
      ...(mesh.metadata ?? {}),
      glbmapEditable: true,
      glbmapOwnerId: owner.uniqueId,
      glbmapKind: kind,
    };
  }

  private getDefaultObstacleMaterial(kind: 'primitive' | 'landscape'): string {
    return kind === 'landscape' ? 'Wood' : '304牆壁_殼';
  }

  private createRegionBoxMesh(
    name: string,
    owner: Mesh,
    size: Vector3,
    regionType: 'observe' | 'zone',
  ): Mesh {
    const box = MeshBuilder.CreateBox(
      name,
      {
        width: Math.max(size.x, 0.2),
        height: Math.max(size.y, 0.2),
        depth: Math.max(size.z, 0.2),
      },
      this.scene!,
    );
    box.parent = owner;
    box.position.y = size.y * 0.5;

    const material = new StandardMaterial(`${name}_mat`, this.scene!);
    if (regionType === 'observe') {
      material.diffuseColor = new Color3(1, 0.6, 0.2);
      material.alpha = 0.25;
    } else {
      material.diffuseColor = new Color3(1, 1, 1);
      material.alpha = 0.3;
    }
    material.backFaceCulling = false;

    box.material = material;
    box.renderingGroupId = 3;
    const depthEngine = this.sceneRuntime.engine as {
      setDepthFunctionToAlways?(): void;
      setDepthFunctionToLessOrEqual?(): void;
    } | null;
    box.onBeforeRenderObservable.add(() => {
      depthEngine?.setDepthFunctionToAlways?.();
    });
    box.onAfterRenderObservable.add(() => {
      depthEngine?.setDepthFunctionToLessOrEqual?.();
    });
    box.metadata = {
      ...(box.metadata ?? {}),
      regionKind: regionType === 'observe' ? 'observeZone' : 'customZone',
      blocksSignal: false,
    };
    this.markChildEditable(box, owner, regionType);
    return box;
  }

  private createStandardMaterial(name: string, color: Color3, alpha = 1): StandardMaterial {
    const material = new StandardMaterial(name, this.scene!);
    material.diffuseColor = color;
    material.alpha = alpha;
    material.specularColor = new Color3(0.5, 0.5, 0.5);
    material.ambientColor = color.scale(0.4);
    if (alpha < 1) {
      material.backFaceCulling = false;
    }
    return material;
  }

  private getPointerPlacementPosition(): Vector3 {
    if (!this.scene || !this.camera) {
      return Vector3.Zero();
    }

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => {
      return this.isSurfacePickTarget(mesh);
    });

    if (pick?.hit && pick.pickedPoint) {
      const resolved = pick.pickedPoint.clone();
      resolved.y = this.resolvePlacementSurfaceYFromPick(pick, resolved.y);
      return resolved;
    }

    const planeY = this.getSceneGroundY();
    const planePoint = this.pickPointOnHorizontalPlane(planeY);
    if (planePoint) {
      return planePoint;
    }

    return this.camera.target.clone();
  }

  private isSurfacePickTarget(mesh: AbstractMesh): boolean {
    if (!mesh.isVisible || !mesh.isPickable) {
      return false;
    }
    if (mesh === this.groundPicker) {
      return true;
    }
    if (this.resolveOwner(mesh)) {
      return true;
    }
    if (mesh.metadata?.glbmapBase) {
      return true;
    }
    if (this.baseModelRoot && mesh.parent === this.baseModelRoot) {
      return true;
    }
    let parent = mesh.parent;
    while (parent) {
      if (parent === this.baseModelRoot) {
        return true;
      }
      parent = parent.parent;
    }
    return false;
  }

  private getSceneGroundY(): number {
    return this.getPlacementFallbackSurfaceY();
  }

  private getPlacementFallbackSurfaceY(): number {
    if (!this.scene) {
      return 0;
    }

    return this.sceneRuntime.groundSurfaceY();
  }

  private pickPointOnHorizontalPlane(planeY: number): Vector3 | null {
    if (!this.scene || !this.camera) {
      return null;
    }

    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, null, this.camera);
    const dy = ray.direction.y;
    if (Math.abs(dy) < 1e-6) {
      return null;
    }

    const t = (planeY - ray.origin.y) / dy;
    if (t < 0) {
      return null;
    }

    return ray.origin.add(ray.direction.scale(t));
  }

  clearTool(): void {
    this.placementMode = 'none';
    this.selectedToolId = null;
  }

  private scalePlacementVector(v: Vector3): Vector3 {
    const u = this.settings.placementScale;
    return v.scale(u);
  }

  private scalePlacementLength(value: number): number {
    return value * this.settings.placementScale;
  }

  /** 將新建專案等比比例套到已建立好的可編輯 owner（不作用於 baseModel）。 */
  private applyComponentPlacementScaleToOwner(owner: Mesh): void {
    const u = this.settings.placementScale;
    if (Math.abs(u - 1) < 1e-6) {
      return;
    }

    owner.scaling.set(owner.scaling.x * u, owner.scaling.y * u, owner.scaling.z * u);
    owner.computeWorldMatrix(true);
    owner.getChildMeshes(false).forEach((mesh) => mesh.computeWorldMatrix(true));
  }
}
