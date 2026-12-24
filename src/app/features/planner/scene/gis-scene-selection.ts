import {
  AbstractMesh,
  Color3,
  Color4,
  Constants,
  DynamicTexture,
  HighlightLayer,
  Matrix,
  Mesh,
  MeshBuilder,
  PointerEventTypes,
  StandardMaterial,
  Vector3,
  type Observer,
  type PointerInfo,
  type Scene,
  type TransformNode,
} from '@babylonjs/core';
import type { FieldRow } from '../../../models/field-domain.model';
import type { RelativeMeters } from '../../../utils/gps-coordinate.util';
import type { GisFieldSceneSync } from './gis-field-scene-sync';
import { SceneObjectGestures, isGisPlacementMarker } from './scene-object-gestures';
import type { GisObstacleScene } from './gis-obstacle-scene';
import type { GisSceneEditing, ManualGisTransform } from './gis-scene-editing';
import type { GisTransformReason } from './gis-scene-field-transform';
import { clampAbsolutePositionToFloorBounds, clampOwnerPositionToFloorBounds } from './gis-scene-geometry';
import { attachGisObjectGizmo, isGisGizmoHandle } from './gis-scene-gizmo';
import type { GisSceneObjects } from './gis-scene-objects';
import type { GisSceneRuntime } from './gis-scene-runtime';

export class GisSceneSelection {
  selectedMesh: AbstractMesh | null = null;
  selectedOwner: TransformNode | null = null;
  private currentEditingOwner: AbstractMesh | null = null;
  private currentMenuOwner: TransformNode | null = null;
  readonly gestures = new SceneObjectGestures((owner, kind) => this.commitTransform(owner, kind));
  private hoveredOwnerUniqueId: number | null = null;
  private pinnedOwnerUniqueId: number | null = null;
  private highlightLayer: HighlightLayer | null = null;
  private outlinedHighlightMeshes = new Map<
    number,
    {
      mesh: AbstractMesh;
      hadEdgesRenderer: boolean;
      edgesWidth: number;
      edgesColor: Color4 | null;
    }
  >();
  private hoveredPickMesh: AbstractMesh | null = null;
  private pinnedPickMesh: AbstractMesh | null = null;
  private readonly HL_WAR_ACCENT = new Color3(128 / 255, 1, 232 / 255);
  private readonly HL_COLOR_HOVER = this.HL_WAR_ACCENT.scale(0.75);
  private readonly HL_COLOR_PINNED = this.HL_WAR_ACCENT.clone();
  private readonly HALO_OWNER_TYPES = new Set([
    'antenna',
    'terminal',
    'ris',
    'antenna_placeable',
    'ris_placeable',
  ]);
  private readonly HALO_MIN_RADIUS_PX = 30;
  private selectionHalos: Record<
    'pinned' | 'hover',
    { mesh: Mesh; owner: AbstractMesh | TransformNode | null } | null
  > = {
    pinned: null,
    hover: null,
  };
  private selectionHaloObserver: Observer<Scene> | null = null;

  private resourceScene: Scene | null = null;

  constructor(
    private readonly context: {
      scene(): Scene | null;
      floor(): AbstractMesh | null;
      heatmap(): AbstractMesh | null;
      registeredOwner(node: TransformNode): TransformNode | null;
      isHeatmapMesh?(node: AbstractMesh): boolean;
    },
    private readonly interaction: {
      runtime(): GisSceneRuntime;
      canEdit(): boolean;
      origin(): { x: number; z: number };
      objects: GisSceneObjects;
      editing: GisSceneEditing;
      obstacles: GisObstacleScene;
      fieldSync: GisFieldSceneSync;
      selectPanelRow?(id: string): void;
      clearPanelSelection(): void;
      clearAntennaHover(): void;
    },
  ) {}

  private get scene() {
    return this.context.scene();
  }
  private get engine() {
    return this.scene?.getEngine();
  }
  private get floorMesh() {
    return this.context.floor();
  }
  private get plotlyHeatmapPlane() {
    return this.context.heatmap();
  }

  get pinnedId() {
    return this.pinnedOwnerUniqueId;
  }
  get hoveredId() {
    return this.hoveredOwnerUniqueId;
  }

  pickMesh(): AbstractMesh | null {
    const scene = this.scene;
    const pick = scene?.pick(scene.pointerX, scene.pointerY);
    return pick?.hit ? pick.pickedMesh : null;
  }

  selectPick(picked: AbstractMesh | null | undefined): void {
    const owner = picked ? this.context.registeredOwner(picked) : null;
    this.selectedMesh = owner instanceof AbstractMesh ? owner : (picked ?? null);
    this.selectedOwner = owner;
  }

  get editingOwner(): TransformNode | null {
    return this.currentEditingOwner;
  }

  get menuOwner(): TransformNode | null {
    return this.currentMenuOwner;
  }

  activeOwner(): TransformNode | null {
    const picked = this.selectedMesh;
    return (
      this.selectedOwner ??
      this.currentEditingOwner ??
      (picked && (this.context.registeredOwner(picked) ?? picked))
    );
  }

  actionOwner(): TransformNode | null {
    const selected = this.activeOwner() ?? this.currentMenuOwner ?? this.selectedMesh;
    return selected ? (this.context.registeredOwner(selected) ?? selected) : null;
  }

  selectFieldOwner(owner: TransformNode): void {
    this.attachGizmo(isGisPlacementMarker(owner) ? null : owner);
    this.pin(owner);
  }

  clearFieldSelection(): void {
    this.attachGizmo(null);
    this.selectedOwner = null;
    this.interaction.clearPanelSelection();
    this.pin(null);
  }

  openContextTarget(): boolean {
    this.detachAttachedGizmo();
    const target = this.pickContextMenuTarget();
    if (target === 'ground') return false;
    this.currentMenuOwner = target?.owner ?? null;
    return !!target;
  }

  beginProperties(descriptor: Parameters<GisSceneEditing['beginProperties']>[1]): void {
    this.interaction.editing.beginProperties(
      { selected: this.selectedMesh, owner: this.selectedOwner, context: this.currentMenuOwner },
      descriptor,
    );
    this.detachAttachedGizmo();
  }

  closeContextSelection(): void {
    this.interaction.editing.endProperties();
    this.selectedMesh = null;
    this.selectedOwner = null;
  }

  handleSelectionPointer(info: PointerInfo): void {
    if (!this.interaction.canEdit() || info.type !== PointerEventTypes.POINTERDOWN || info.event.button !== 0)
      return;
    const runtime = this.interaction.runtime();
    if (isGisGizmoHandle(info.pickInfo?.pickedMesh, runtime.gizmos)) return;

    const owner = this.pickOwner();
    this.selectPick(owner ?? this.pickMesh());
    const action = this.gestures.selectionAction(owner);
    if (action === 'clear') {
      this.exitEditing();
      this.pin(null);
      return;
    }
    if (!owner || action === 'ignore') return;

    this.togglePin(owner);
    if (action === 'move') this.startDrag(owner, info.event.altKey);
    if (action === 'gizmo') this.attachGizmo(owner);
    const entry = this.interaction.objects.getByTarget(owner);
    if (entry) this.interaction.selectPanelRow?.(entry.rowId);
    else this.interaction.clearPanelSelection();
  }

  bindMove(owner: AbstractMesh, vertical = false): void {
    this.gestures.bindMove(owner, vertical, {
      clampPosition: (mesh, position) => clampAbsolutePositionToFloorBounds(this.floorMesh, mesh, position),
      clampOwner: (mesh) => clampOwnerPositionToFloorBounds(this.floorMesh, mesh),
    });
  }

  startDrag(owner: AbstractMesh, altPressed = false): void {
    this.bindMove(owner, altPressed || (this.interaction.runtime().camera?.altHeld ?? false));
    this.currentEditingOwner = owner;
    this.selectedOwner = owner;
  }

  altChanged(held: boolean): void {
    const owner = this.gestures.moveOwner;
    if (owner && !this.gestures.moving) this.bindMove(owner, held);
  }

  startGizmo(owner: TransformNode): void {
    if (!isGisPlacementMarker(owner)) this.attachGizmo(owner);
  }

  attachGizmo(target: TransformNode | null): void {
    const runtime = this.interaction.runtime();
    const manager = runtime.gizmos;
    if (!manager || !this.interaction.canEdit()) return;
    const { editing, objects, obstacles } = this.interaction;
    const { owner, clearSelection } = attachGisObjectGizmo({
      target,
      objects,
      manager,
      gestures: this.gestures,
      editing,
      obstacles,
      canvas: runtime.canvas,
    });
    if (owner) {
      this.currentEditingOwner = owner;
      this.selectedOwner = owner;
    } else if (clearSelection) {
      this.clearEditingSelection();
    }
  }

  exitEditing(): void {
    if (!this.interaction.canEdit()) return;
    const owner = this.currentEditingOwner;
    this.currentEditingOwner = null;
    this.selectedOwner = null;
    this.attachGizmo(null);
    if (owner && this.belongsToOwner(this.selectedMesh, owner)) this.selectedMesh = null;
  }

  remove(target: TransformNode | null | undefined): boolean {
    const scene = this.scene;
    if (!target || !scene || !this.interaction.canEdit()) return false;
    if (!this.interaction.editing.remove(target, scene, (owner) => this.forgetRemoved(owner))) return false;
    this.interaction.editing.endProperties();
    return true;
  }

  forgetRemoved(owner: TransformNode, root?: TransformNode | null): void {
    const edited = this.currentEditingOwner?.uniqueId === owner.uniqueId;
    const selectedMesh = this.selectedMesh;
    const selected =
      this.selectedOwner?.uniqueId === owner.uniqueId ||
      (selectedMesh !== null &&
        (selectedMesh === owner || selectedMesh === root || this.belongsToOwner(selectedMesh, owner)));
    this.gestures.release(owner);
    this.interaction.runtime().detachGizmoFor(owner);
    if (edited) this.currentEditingOwner = null;
    if (this.belongsToOwner(this.currentMenuOwner, owner) || this.currentMenuOwner === owner)
      this.currentMenuOwner = null;
    this.forget(owner);
    if (selected) this.selectedMesh = null;
    if (edited || selected) this.interaction.clearPanelSelection();
    this.interaction.clearAntennaHover();
  }

  commitTransform(owner: AbstractMesh, reason: GisTransformReason): void {
    this.commit(owner, owner, reason);
  }

  editPropertyPosition(row: FieldRow | undefined, position: RelativeMeters, propertiesActive: boolean): void {
    if (!this.interaction.canEdit()) return;
    const { editing } = this.interaction;
    const mesh = editing.propertyMesh(propertiesActive, this.selectedMesh);
    if (editing.editPropertyPosition(row, mesh, position) === 'scene') {
      this.commitSelection('position', propertiesActive);
    }
  }

  editPropertyTransform(property: ManualGisTransform, value: number, propertiesActive: boolean): void {
    if (!this.interaction.canEdit()) return;
    const { editing } = this.interaction;
    const mesh = editing.propertyMesh(propertiesActive, this.selectedMesh);
    if (!mesh) return;
    this.commitSelection(editing.applyManualTransform(mesh, property, value), propertiesActive);
  }

  fieldProjection() {
    const scene = this.scene;
    if (!scene) return null;
    return {
      scene,
      origin: this.interaction.origin(),
      activeOwner: this.gestures.activeOwner,
      beforeRemove: (owner: TransformNode, root: TransformNode | null) => this.forgetRemoved(owner, root),
    };
  }

  private commitSelection(reason: GisTransformReason, propertiesActive: boolean): void {
    const locked = propertiesActive ? this.interaction.editing.propertyTarget?.mesh : null;
    const fallback = this.selectedMesh ?? this.currentEditingOwner;
    this.commit(locked ?? this.activeOwner() ?? fallback, fallback, reason);
  }

  private commit(
    target: TransformNode | null,
    fallback: AbstractMesh | null,
    reason: GisTransformReason,
  ): void {
    const scene = this.scene;
    if (!scene) return;
    const { editing, fieldSync } = this.interaction;
    fieldSync.write(() =>
      editing.commitOwnedTransform(target, fallback, scene, this.interaction.origin(), reason),
    );
  }

  private detachAttachedGizmo(): void {
    const runtime = this.interaction.runtime();
    if (runtime.gizmos?.attachedMesh) {
      runtime.detachGizmo();
      this.attachGizmo(null);
    }
  }

  private clearEditingSelection(): void {
    this.currentEditingOwner = null;
    this.selectedOwner = null;
    this.interaction.clearPanelSelection();
  }

  belongsToOwner(node: TransformNode | null, owner: TransformNode): boolean {
    return !!node && this.context.registeredOwner(node)?.uniqueId === owner.uniqueId;
  }

  hoverAtPointer(): TransformNode | null {
    const owner = this.resolveOwner(this.pickMesh());
    this.hover(owner);
    return owner;
  }

  togglePointerPin(): void {
    this.togglePin(this.resolveOwner(this.pickMesh()));
  }

  togglePin(owner: TransformNode | null): void {
    this.pin(owner?.uniqueId === this.pinnedId ? null : owner);
  }

  private pickContextMenuTarget(): { owner: TransformNode | null } | 'ground' | null {
    const picked = this.pickMesh();
    if (!picked) return null;
    const type = picked.metadata?.type;
    if (type === 'ground' || type === 'floor' || picked.name.toLowerCase().includes('ground'))
      return 'ground';

    const owner = this.pickOwner() ?? this.resolveOwner(picked) ?? this.context.registeredOwner(picked);
    this.selectPick(picked);
    if (owner instanceof AbstractMesh) {
      this.selectedMesh = owner;
      this.selectedOwner = owner;
    }
    return { owner };
  }

  hover(owner: TransformNode | null): void {
    const id = owner?.uniqueId ?? null;
    const mesh = owner instanceof AbstractMesh ? owner : null;
    if (id === this.hoveredOwnerUniqueId && mesh === this.hoveredPickMesh) return;
    this.hoveredOwnerUniqueId = id;
    this.hoveredPickMesh = mesh;
    this.updateHighlight();
  }

  forget(owner: TransformNode | null | undefined): void {
    if (owner) {
      const id = owner.uniqueId;
      if (this.selectedOwner?.uniqueId === id) this.selectedOwner = null;
      if (this.selectedMesh && this.context.registeredOwner(this.selectedMesh)?.uniqueId === id)
        this.selectedMesh = null;
      if (
        this.pinnedOwnerUniqueId === id ||
        (this.pinnedPickMesh && this.context.registeredOwner(this.pinnedPickMesh)?.uniqueId === id)
      ) {
        this.pinnedOwnerUniqueId = null;
        this.pinnedPickMesh = null;
      }
      if (
        this.hoveredOwnerUniqueId === id ||
        (this.hoveredPickMesh && this.context.registeredOwner(this.hoveredPickMesh)?.uniqueId === id)
      ) {
        this.hoveredOwnerUniqueId = null;
        this.hoveredPickMesh = null;
      }
    }
    this.updateHighlight();
  }

  dispose(): void {
    this.gestures.reset();
    this.interaction.editing.endProperties();
    this.currentMenuOwner = null;
    this.clearEditingSelection();
    if (this.selectionHaloObserver)
      this.resourceScene?.onBeforeRenderObservable.remove(this.selectionHaloObserver);
    this.selectionHaloObserver = null;
    for (const kind of ['pinned', 'hover'] as const) {
      this.selectionHalos[kind]?.mesh.dispose(false, true);
      this.selectionHalos[kind] = null;
    }
    this.clearOutlineHighlights();
    this.highlightLayer?.dispose();
    this.highlightLayer = null;
    this.resourceScene = null;
    this.pinnedOwnerUniqueId = null;
    this.hoveredOwnerUniqueId = null;
    this.pinnedPickMesh = null;
    this.hoveredPickMesh = null;
    this.selectedMesh = null;
    this.selectedOwner = null;
  }

  resolveOwner(target: AbstractMesh | TransformNode | null | undefined): AbstractMesh | TransformNode | null {
    if (!target) return null;

    const owner = this.context.registeredOwner(target as any) ?? target;

    if (!owner) return null;

    const meta = (owner as any).metadata ?? {};
    const type = meta.type ?? null;
    const name = (owner as any).name?.toLowerCase?.() ?? '';

    if (owner === this.floorMesh) return null;
    if (type === 'ground' || type === 'floor') return null;
    if (name.includes('ground') || name.includes('floor')) {
      return null;
    }

    return owner as any;
  }

  node(uid: number | null | undefined): AbstractMesh | TransformNode | null {
    if (uid == null || !this.scene) return null;
    return (
      (this.scene.getMeshByUniqueId(uid) as AbstractMesh | null) ??
      (this.scene.getTransformNodeByUniqueId(uid) as TransformNode | null) ??
      null
    );
  }

  ensureHighlightLayer(): void {
    if (!this.scene) return;
    if (this.highlightLayer) return;

    // Babylon 7.x 的 HighlightLayer 只在建構時讀取 blur 大小，事後設定 blurHorizontalSize 不會生效。
    // 模糊放大後 alpha 會被攤薄，光暈看起來灰；收小 blur，讓戰情室綠留在輪廓上。
    this.resourceScene = this.scene;
    this.highlightLayer = new HighlightLayer('hl_main', this.resourceScene, {
      mainTextureRatio: 1,
      blurTextureSizeRatio: 0.5,
      alphaBlendingMode: Constants.ALPHA_COMBINE,
      blurHorizontalSize: 2.2,
      blurVerticalSize: 2.2,
    });
    this.highlightLayer.outerGlow = true;
    this.highlightLayer.innerGlow = false;

    // HighlightLayer 依 stencil 排除物件本體；熱力圖 / 區域 / 選取光圈所在的 group 2、3
    // 若照預設清除 stencil，光暈會整片蓋在物件上。
    for (const groupId of [2, 3]) {
      this.scene.setRenderingAutoClearDepthStencil(groupId, true, true, false);
    }
  }

  private isGlowExcluded(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return true;

    if (this.floorMesh && mesh === this.floorMesh) return true;

    const meshType = (mesh as any)?.metadata?.type ?? null;
    if (meshType === 'ground' || meshType === 'floor') return true;

    const meshName = (mesh as any)?.name?.toLowerCase?.() ?? '';
    if (meshName.includes('ground') || meshName.includes('floor')) return true;

    return false;
  }

  private isHighlightExcludedMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return false;

    if (this.plotlyHeatmapPlane && mesh === this.plotlyHeatmapPlane) return true;

    const meshName = (mesh as any)?.name?.toLowerCase?.() ?? '';
    if (meshName === 'plotly_heatmap_plane' || meshName.includes('plotly_heatmap_plane')) return true;

    return false;
  }

  private isHighlightDisabledMesh(mesh: AbstractMesh | null | undefined): boolean {
    if (!mesh) return true;
    if (this.isGlowExcluded(mesh)) return true;
    if (this.isHighlightExcludedMesh(mesh)) return true;
    return false;
  }

  private shouldUseOutlineHighlight(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    const type = (owner as any)?.metadata?.type ?? null;
    return type === 'landscape';
  }

  private clearOutlineHighlights(): void {
    for (const state of this.outlinedHighlightMeshes.values()) {
      const mesh = state.mesh as any;
      if (!mesh || mesh.isDisposed?.()) continue;
      if (!state.hadEdgesRenderer) {
        mesh.disableEdgesRendering?.();
        continue;
      }
      mesh.edgesWidth = state.edgesWidth;
      mesh.edgesColor = state.edgesColor ?? mesh.edgesColor;
    }
    this.outlinedHighlightMeshes.clear();
  }

  private addOutlineHighlight(mesh: AbstractMesh, color: Color3): void {
    if (this.isHighlightDisabledMesh(mesh)) return;
    if (mesh.isVisible === false || mesh.visibility <= 0.01) return;

    if (!this.outlinedHighlightMeshes.has(mesh.uniqueId)) {
      const meshAny = mesh as any;
      this.outlinedHighlightMeshes.set(mesh.uniqueId, {
        mesh,
        hadEdgesRenderer: !!meshAny.edgesRenderer,
        edgesWidth: Number(meshAny.edgesWidth ?? 1),
        edgesColor: (meshAny.edgesColor?.clone?.() as Color4 | undefined) ?? null,
      });
    }

    const meshAny = mesh as any;
    meshAny.enableEdgesRendering?.(0.95, true);
    meshAny.edgesColor = new Color4(color.r, color.g, color.b, 1.0);
    meshAny.edgesWidth = 160.0;
  }

  private updateHighlight(): void {
    if (!this.scene) return;
    this.ensureHighlightLayer();
    if (!this.highlightLayer) return;
    this.highlightLayer.removeAllMeshes();
    this.clearOutlineHighlights();

    let pinnedOwner = this.resolveOwner(this.pinnedPickMesh as any);
    if (!pinnedOwner && this.pinnedOwnerUniqueId != null) {
      pinnedOwner = this.resolveOwner(this.node(this.pinnedOwnerUniqueId) as any);
    }

    let hoveredOwner = this.resolveOwner(this.hoveredPickMesh as any);
    if (!hoveredOwner && this.hoveredOwnerUniqueId != null) {
      hoveredOwner = this.resolveOwner(this.node(this.hoveredOwnerUniqueId) as any);
    }

    const addOwnerHierarchy = (
      owner: AbstractMesh | TransformNode | null | undefined,
      color: Color3,
    ): void => {
      if (!owner || !this.highlightLayer) return;

      if (this.shouldUseOutlineHighlight(owner)) {
        if (owner instanceof AbstractMesh) {
          this.addOutlineHighlight(owner, color);
        }
        const outlineChildren = owner.getChildMeshes?.(false) ?? [];
        for (const child of outlineChildren) {
          this.addOutlineHighlight(child, color);
        }
        return;
      }

      if (
        owner instanceof Mesh &&
        !this.isHighlightDisabledMesh(owner) &&
        owner.isVisible !== false &&
        owner.visibility > 0.01
      ) {
        this.highlightLayer.addMesh(owner, color);
      }

      // 基站 / 天線等 GLB 模型的可見 mesh 位於 __root__ 之下多層，需取全部後代
      const children = owner.getChildMeshes?.(false) ?? [];
      for (const child of children) {
        if (!(child instanceof Mesh)) continue;
        if (this.isHighlightDisabledMesh(child)) continue;
        if (child.isVisible === false || child.visibility <= 0.01) continue;
        this.highlightLayer.addMesh(child, color);
      }
    };

    if (pinnedOwner) {
      addOwnerHierarchy(pinnedOwner, this.HL_COLOR_PINNED);
    }

    const hoverDistinct =
      hoveredOwner && (!pinnedOwner || hoveredOwner.uniqueId !== pinnedOwner.uniqueId) ? hoveredOwner : null;
    if (hoverDistinct) {
      addOwnerHierarchy(hoverDistinct, this.HL_COLOR_HOVER);
    }

    this.setSelectionHalo('pinned', pinnedOwner);
    this.setSelectionHalo('hover', hoverDistinct);
  }

  private needsSelectionHalo(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    if (!owner) return false;
    const type = (owner as any).metadata?.type ?? '';
    return this.HALO_OWNER_TYPES.has(type);
  }

  private createSelectionHaloMesh(kind: 'pinned' | 'hover'): Mesh {
    const scene = this.scene!;
    const size = 512;
    const tex = new DynamicTexture(`selection_halo_tex_${kind}`, { width: size, height: size }, scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const c = size / 2;
    const [r, g, b] = [128, 255, 232];
    const peak = kind === 'pinned' ? 1 : 0.75;
    // 加色混合疊在亮色地面會整段飽和成白色，光圈看起來一邊粗一邊細。
    // 改成一般 alpha 混合，並在亮環兩側加深色描邊，任何背景下寬度都一致。
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
    grad.addColorStop(0.72, `rgba(${r},${g},${b},${0.06 * peak})`);
    grad.addColorStop(0.765, `rgba(0,40,34,${0.45 * peak})`);
    grad.addColorStop(0.778, `rgba(${r},${g},${b},${peak})`);
    grad.addColorStop(0.79, `rgba(235,255,250,${peak})`);
    grad.addColorStop(0.802, `rgba(${r},${g},${b},${peak})`);
    grad.addColorStop(0.815, `rgba(0,40,34,${0.45 * peak})`);
    grad.addColorStop(0.84, `rgba(0,40,34,0)`);
    grad.addColorStop(1, `rgba(0,40,34,0)`);
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.update();

    const mat = new StandardMaterial(`selection_halo_mat_${kind}`, scene);
    mat.diffuseColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.alphaMode = Constants.ALPHA_COMBINE;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.specularColor = Color3.Black();

    const plane = MeshBuilder.CreatePlane(`selection_halo_${kind}`, { size: 1 }, scene);
    plane.material = mat;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    plane.alphaIndex = 1000;
    plane.renderingGroupId = 3;
    plane.metadata = { type: 'selection_halo' };
    plane.setEnabled(false);
    return plane;
  }

  private setSelectionHalo(
    kind: 'pinned' | 'hover',
    owner: AbstractMesh | TransformNode | null | undefined,
  ): void {
    if (!this.scene) return;
    const target = this.needsSelectionHalo(owner) ? owner! : null;

    let halo = this.selectionHalos[kind];
    if (halo && (halo.mesh as any).isDisposed?.()) halo = this.selectionHalos[kind] = null;
    if (!target) {
      if (halo) {
        halo.owner = null;
        halo.mesh.setEnabled(false);
      }
      return;
    }

    if (!halo) {
      halo = this.selectionHalos[kind] = { mesh: this.createSelectionHaloMesh(kind), owner: null };
    }
    halo.owner = target;
    this.updateSelectionHaloTransform(kind);
    halo.mesh.setEnabled(true);

    if (!this.selectionHaloObserver) {
      this.selectionHaloObserver = this.scene.onBeforeRenderObservable.add(() => {
        this.updateSelectionHaloTransform('pinned');
        this.updateSelectionHaloTransform('hover');
      });
    }
  }

  private updateSelectionHaloTransform(kind: 'pinned' | 'hover'): void {
    const halo = this.selectionHalos[kind];
    const owner = halo?.owner;
    const camera = this.scene?.activeCamera;
    if (!halo || !owner || !camera || !this.engine) return;
    if ((owner as any).isDisposed?.()) {
      halo.owner = null;
      halo.mesh.setEnabled(false);
      return;
    }

    const { min, max } = owner.getHierarchyBoundingVectors(true, (m) => {
      if (!m.isVisible || m.visibility <= 0.01) return false;
      // 建議標記的光柱、地面圈和字牌不是圖釘本體，算進去光圈會變得很大
      let node: any = m;
      while (node) {
        if (String(node.name ?? '').startsWith('suggest_')) return false;
        node = node.parent;
      }
      return true;
    });
    if (!isFinite(min.x) || !isFinite(max.x)) return;
    // 基站模型的包圍盒會延伸到地面以下，只取 owner 原點以上的部分
    const bottomY = Math.min(max.y, Math.max(min.y, owner.getAbsolutePosition().y));
    const visMin = new Vector3(min.x, bottomY, min.z);
    const center = visMin.add(max).scale(0.5);
    const boundRadius = max.subtract(visMin).length() * 0.5;

    const dist = Vector3.Distance(camera.globalPosition, center);
    const fov = (camera as any).fov ?? 0.8;
    const worldPerPx = (2 * dist * Math.tan(fov / 2)) / Math.max(1, this.engine.getRenderHeight());
    const radius = Math.max(boundRadius * 1.2, this.HALO_MIN_RADIUS_PX * worldPerPx);
    const pulse = kind === 'pinned' ? 1 + 0.04 * Math.sin(performance.now() / 260) : 1;
    const diameter = (radius / 0.79) * 2 * pulse;

    halo.mesh.position.copyFrom(center);
    halo.mesh.scaling.set(diameter, diameter, diameter);
  }

  pin(target: AbstractMesh | TransformNode | null): void {
    this.ensureHighlightLayer();
    if (!target) {
      this.pinnedPickMesh = null;
      this.pinnedOwnerUniqueId = null;
      this.updateHighlight();
      return;
    }

    const owner = this.resolveOwner(target as any);
    if (!owner) {
      this.pinnedPickMesh = null;
      this.pinnedOwnerUniqueId = null;
      this.updateHighlight();
      return;
    }

    this.pinnedPickMesh = owner instanceof AbstractMesh ? owner : null;
    this.pinnedOwnerUniqueId = owner.uniqueId;
    this.updateHighlight();
  }

  toggleResultPick(): void {
    if (!this.scene) return;

    const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (mesh) => {
      if (!mesh?.isPickable || mesh.isVisible === false) return false;
      if (this.context.isHeatmapMesh?.(mesh) || this.isHighlightDisabledMesh(mesh)) return false;
      const type = (mesh as any).metadata?.type;
      if (type === 'selection_halo' || type === 'ground' || type === 'floor') return false;
      return true;
    });

    const owner = this.resolveOwner(pick?.pickedMesh as AbstractMesh | null);
    if (!owner || this.pinnedOwnerUniqueId === owner.uniqueId) {
      this.pin(null);
      return;
    }
    this.pin(owner);
  }

  private readonly INTERACTION_PICK_PRIORITY: string[] = [
    'terminal',
    'ue',
    'antenna',
    'existingBs',
    'antenna_placeable',
    'candidateBs',
    'ris',
    'intelligentPanel',
    'ris_placeable',
    'candidateRis',
    'observeZone',
    'observe',
    'customZone',
    'zone',
    'obstacle',
    'landscape',
    'building',
  ];

  private collectInteractionOwnersAtPointer(): AbstractMesh[] {
    if (!this.scene?.activeCamera) return [];

    const ray = this.scene.createPickingRay(
      this.scene.pointerX,
      this.scene.pointerY,
      Matrix.Identity(),
      this.scene.activeCamera,
    );
    if (!ray) return [];

    const hits = (
      this.scene.multiPickWithRay(ray, (m) => {
        if (!m.isPickable) return false;
        const t = (m as any)?.metadata?.type ?? null;
        if (t === 'ground' || t === 'floor') return false;
        const n = (m as any).name?.toLowerCase?.() ?? '';
        if (n.includes('ground') || n.includes('floor')) return false;
        return true;
      }) ?? []
    )
      .slice()
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));

    const owners: AbstractMesh[] = [];
    const seen = new Set<number>();
    for (const hit of hits) {
      if (!hit.pickedMesh) continue;
      const owner = (this.context.registeredOwner(hit.pickedMesh as any) ?? hit.pickedMesh) as AbstractMesh;
      if (!owner || owner === this.floorMesh) continue;
      const meta = (owner as any).metadata ?? {};
      const type = meta.type ?? null;
      if (type === 'ground' || type === 'floor') continue;
      const uid = owner.uniqueId;
      if (seen.has(uid)) continue;
      seen.add(uid);
      owners.push(owner);
    }
    return owners;
  }

  private isLargeHoverOccluder(owner: AbstractMesh | TransformNode | null | undefined): boolean {
    const type = (owner as any)?.metadata?.type ?? null;
    return (
      type === 'building' ||
      type === 'obstacle' ||
      type === 'landscape' ||
      type === 'observeZone' ||
      type === 'observe' ||
      type === 'customZone' ||
      type === 'zone'
    );
  }

  private selectOwnerByPickPriority(owners: AbstractMesh[]): AbstractMesh | null {
    if (!owners.length) return null;
    for (const t of this.INTERACTION_PICK_PRIORITY) {
      const found = owners.find((o) => ((o as any).metadata?.type ?? null) === t);
      if (found) return found;
    }
    return owners[0] ?? null;
  }

  private getInteractionPickPriorityRank(owner: AbstractMesh | TransformNode | null | undefined): number {
    const type = (owner as any)?.metadata?.type ?? null;
    const idx = this.INTERACTION_PICK_PRIORITY.indexOf(type);
    return idx >= 0 ? idx : this.INTERACTION_PICK_PRIORITY.length;
  }

  pickOwner(): AbstractMesh | null {
    if (!this.scene?.activeCamera) return null;

    const owners = this.collectInteractionOwnersAtPointer();
    if (!owners.length) return null;
    if (owners.length === 1) return owners[0];

    const closest = owners[0];
    if (this.isLargeHoverOccluder(closest)) {
      const preferred = this.selectOwnerByPickPriority(owners);
      if (
        preferred &&
        preferred.uniqueId !== closest.uniqueId &&
        this.getInteractionPickPriorityRank(preferred) < this.getInteractionPickPriorityRank(closest)
      ) {
        return preferred;
      }
    }

    return closest;
  }
}
