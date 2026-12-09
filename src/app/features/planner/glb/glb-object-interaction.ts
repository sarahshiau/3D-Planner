import {
  Color3,
  Mesh,
  type AbstractMesh,
  type PointerInfo,
  type TransformNode,
  type Vector3,
} from '@babylonjs/core';
import { SceneObjectGestures } from '../scene/scene-object-gestures';
import type { GlbSceneRuntime } from './glb-scene-runtime';

interface InteractionHooks {
  canvas(): HTMLCanvasElement;
  commit(owner: Mesh, geometry: boolean): void;
  isCylinder(owner: Mesh): boolean;
}

const moveHint = '已選取：可拖曳移動，按住 Alt 垂直移動';
const highlightColor = new Color3(128 / 255, 1, 232 / 255);

export class GlbObjectInteraction {
  selected: Mesh | null = null;
  hint = '';
  private altHeld = false;
  private properties: { owner: Mesh; position: Vector3; rotation: Vector3; scaling: Vector3 } | null = null;
  private pendingDelete: AbortController | null = null;
  private readonly gestures = new SceneObjectGestures((owner, kind) => {
    if (owner instanceof Mesh) this.hooks.commit(owner, kind !== 'position');
  });

  constructor(
    private readonly runtime: GlbSceneRuntime,
    private readonly hooks: InteractionHooks,
  ) {}

  get activeOwner() {
    const owner = this.gestures.activeOwner;
    return owner instanceof Mesh ? owner : null;
  }

  get moveBehavior() {
    return this.gestures.moveBehavior;
  }

  get propertyTarget() {
    return this.properties?.owner ?? this.selected;
  }

  resolveOwner(mesh: AbstractMesh | TransformNode | null | undefined): Mesh | null {
    const scene = this.runtime.scene;
    if (!mesh || !scene || mesh.isDisposed() || mesh.getScene() !== scene) return null;
    for (let node = mesh as typeof mesh | typeof mesh.parent; node; node = node.parent) {
      if (
        node instanceof Mesh &&
        node.metadata?.glbmapEditable &&
        node.metadata.glbmapOwnerId === node.uniqueId
      )
        return node;
    }
    const ownerId = mesh.metadata?.glbmapOwnerId;
    const owner = ownerId == null ? null : scene.getMeshByUniqueId(ownerId);
    return owner instanceof Mesh &&
      !owner.isDisposed() &&
      owner.metadata?.glbmapEditable &&
      owner.metadata.glbmapOwnerId === owner.uniqueId
      ? owner
      : null;
  }

  pin(owner: Mesh | null): void {
    if (owner !== this.selected) this.gestures.cancelActive();
    this.selected = owner;
    this.updateHighlight();
  }

  focus(owner: Mesh, editable: boolean): void {
    const camera = this.runtime.camera;
    if (!camera) return;
    owner.computeWorldMatrix(true);
    camera.target = owner.getBoundingInfo().boundingBox.centerWorld.clone();
    this.pin(owner);
    if (!editable) return;
    const attached = this.gestures.gizmoOwner;
    if (!attached) this.bindMove(owner);
    else if (attached !== owner) this.enterGizmo(owner);
  }

  click(pointer: PointerInfo): Mesh | null {
    const manager = this.runtime.gizmos;
    const attached = this.gestures.gizmoOwner;
    const event = pointer.event as PointerEvent;
    if (attached && pointer.pickInfo?.pickedMesh?.getScene() === manager?.utilityLayer.utilityLayerScene)
      return this.selected;
    const owner = this.pickOwner();
    if (attached || owner) {
      event.preventDefault();
      event.stopPropagation();
      if (attached && owner && owner !== attached) this.enterGizmo(owner);
      else {
        this.stopTransforms();
        const target = owner ?? (attached instanceof Mesh && !attached.isDisposed() ? attached : null);
        this.pin(target);
        if (target) this.bindMove(target);
      }
    } else {
      this.clear();
    }
    return this.selected;
  }

  private pickOwner(): Mesh | null {
    const scene = this.runtime.scene;
    if (!scene?.activeCamera) return null;
    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, null, scene.activeCamera);
    const hits = (scene.multiPickWithRay(ray, (mesh) => this.resolveOwner(mesh) !== null) ?? [])
      .slice()
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
    for (const hit of hits) {
      const owner = this.resolveOwner(hit.pickedMesh);
      if (owner) return owner;
    }
    return null;
  }

  private updateHighlight(): void {
    const highlight = this.runtime.highlight;
    if (!highlight) return;
    highlight.removeAllMeshes();
    if (!this.selected) return;
    for (const mesh of [this.selected, ...this.selected.getChildMeshes(true)]) {
      if (mesh instanceof Mesh && !mesh.metadata?.glbmapBase && mesh.visibility > 0.01) {
        highlight.addMesh(mesh, highlightColor);
      }
    }
  }

  bindMove(owner: Mesh, vertical = this.altHeld): void {
    this.gestures.bindMove(owner, vertical, {
      dragButtons: [0, 1, 2],
      dragDeltaRatio: 0.2,
      start: () => {
        this.runtime.camera?.detachControl();
        this.hint = vertical ? '垂直移動中（放開 Alt 恢復平面移動）' : '平面移動中（按住 Alt 改為垂直移動）';
      },
      end: () => {
        this.resumeCamera();
        this.hint = this.altHeld ? 'Alt 已啟用：拖曳時為垂直移動' : moveHint;
        this.updateHighlight();
      },
    });
    this.hint = vertical ? 'Alt 已啟用：拖曳時為垂直移動' : moveHint;
  }

  setAlt(event: KeyboardEvent, held: boolean): void {
    if (event.key !== 'Alt' || held === this.altHeld) return;
    if (held) event.preventDefault();
    this.altHeld = held;
    const owner = this.gestures.moveOwner;
    if (owner instanceof Mesh && !this.gestures.activeOwner) this.bindMove(owner, held);
    else if (this.selected && !this.gestures.activeOwner)
      this.hint = held ? 'Alt 已啟用：拖曳時為垂直移動' : moveHint;
  }

  enterGizmo(owner: Mesh): void {
    this.stopTransforms();
    const manager = this.runtime.gizmos;
    if (!manager) return;
    this.pin(owner);
    const kind = owner.metadata?.glbmapKind ?? owner.metadata?.fieldCategory;
    manager.rotationGizmoEnabled = true;
    manager.scaleGizmoEnabled = !['antenna', 'terminal', 'existingBs', 'ue'].includes(kind);
    manager.attachToMesh(owner);
    const { rotationGizmo, scaleGizmo } = manager.gizmos;
    if (rotationGizmo) {
      rotationGizmo.xGizmo.isEnabled = false;
      rotationGizmo.yGizmo.isEnabled = true;
      rotationGizmo.zGizmo.isEnabled = false;
    }
    const cylinder =
      this.hooks.isCylinder(owner) ||
      String(owner.metadata?.shape ?? '').toLowerCase() === 'cylinder' ||
      owner.name.toLowerCase().includes('cylinder');
    if (scaleGizmo) {
      scaleGizmo.xGizmo.isEnabled = true;
      scaleGizmo.yGizmo.isEnabled = true;
      scaleGizmo.zGizmo.isEnabled = !cylinder;
      scaleGizmo.uniformScaleGizmo.isEnabled = !cylinder;
    }
    const keepDiameter = () => {
      if (cylinder) owner.scaling.z = owner.scaling.x;
    };
    this.gestures.bindGizmo(owner, owner, manager, {
      start: () => this.runtime.camera?.detachControl(),
      scale: keepDiameter,
      finishScale: keepDiameter,
      end: () => this.resumeCamera(),
    });
    this.hint = 'Gizmo 編輯中：再次左鍵點同一物件或空白處可退出';
  }

  stopTransforms(): void {
    this.gestures.reset();
    const manager = this.runtime.gizmos;
    if (!manager) return;
    manager.positionGizmoEnabled = false;
    manager.rotationGizmoEnabled = false;
    manager.scaleGizmoEnabled = false;
  }

  private resumeCamera(): void {
    this.runtime.camera?.attachControl(this.hooks.canvas(), true);
  }

  beginProperties(owner: Mesh): void {
    this.stopTransforms();
    this.properties = {
      owner,
      position: owner.position.clone(),
      rotation: owner.rotation.clone(),
      scaling: owner.scaling.clone(),
    };
  }

  editTransform(kind: string, value: number): void {
    const owner = this.propertyTarget;
    if (!owner || owner.isDisposed()) return;
    switch (kind) {
      case 'scale':
        owner.scaling.setAll(Math.max(0.05, value));
        break;
      case 'scaleX':
        owner.scaling.x = Math.max(0.05, value);
        break;
      case 'scaleY':
        owner.scaling.y = Math.max(0.05, value);
        break;
      case 'scaleZ':
        owner.scaling.z = Math.max(0.05, value);
        break;
      case 'height':
        owner.position.y = value;
        break;
      case 'rotationX':
        owner.rotation.x = (value * Math.PI) / 180;
        break;
      case 'rotationY':
        owner.rotation.y = (value * Math.PI) / 180;
        break;
      case 'rotationZ':
        owner.rotation.z = (value * Math.PI) / 180;
        break;
      default:
        return;
    }
    this.hooks.commit(owner, true);
  }

  finishProperties(confirmed: boolean): void {
    const initial = this.properties;
    this.properties = null;
    if (!initial || initial.owner.isDisposed() || initial.owner.getScene() !== this.runtime.scene) return;
    const { owner, position, rotation, scaling } = initial;
    if (!confirmed) {
      owner.position.copyFrom(position);
      owner.rotation.copyFrom(rotation);
      owner.scaling.copyFrom(scaling);
    }
    this.hooks.commit(owner, true);
  }

  async confirmDelete(
    owner: Mesh,
    dialog: (signal: AbortSignal) => Promise<boolean>,
    remove: (owner: Mesh) => void,
  ): Promise<void> {
    const scene = this.runtime.scene;
    if (this.pendingDelete || !scene || owner.isDisposed() || owner.getScene() !== scene) return;
    const request = (this.pendingDelete = new AbortController());
    try {
      if (
        (await dialog(request.signal)) &&
        !request.signal.aborted &&
        this.runtime.scene === scene &&
        !owner.isDisposed()
      )
        remove(owner);
    } finally {
      if (this.pendingDelete === request) this.pendingDelete = null;
    }
  }

  release(owner: Mesh): void {
    this.gestures.release(owner);
    if (owner === this.selected) this.clear();
  }

  clear(): void {
    this.properties = null;
    this.stopTransforms();
    this.pin(null);
    this.hint = '';
  }

  close(): void {
    const pending = this.pendingDelete;
    this.pendingDelete = null;
    pending?.abort();
    this.clear();
    this.altHeld = false;
  }
}
