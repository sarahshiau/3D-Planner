import {
  PointerDragBehavior,
  Vector3,
  type AbstractMesh,
  type GizmoManager,
  type Observable,
  type Quaternion,
  type TransformNode,
} from '@babylonjs/core';

type GestureKind = 'position' | 'rotation' | 'scale';
type SelectionAction = 'clear' | 'ignore' | 'select' | 'move' | 'gizmo';

const editableObjectTypes = new Set([
  'obstacle',
  'building',
  'antenna',
  'terminal',
  'landscape',
  'observeZone',
  'customZone',
  'ris',
  'intelligentPanel',
  'antenna_placeable',
  'ris_placeable',
]);

export function isGisPlacementMarker(owner: TransformNode | null | undefined): boolean {
  const { type, category } = owner?.metadata ?? {};
  return (
    type === 'antenna_placeable' ||
    type === 'ris_placeable' ||
    category === 'candidateBs' ||
    category === 'candidateRis'
  );
}

interface MeshTransform {
  mesh: AbstractMesh;
  position: Vector3;
  rotation: Vector3;
  quaternion: Quaternion | null;
  scaling: Vector3;
}

interface ActiveGesture {
  owner: AbstractMesh;
  kind: GestureKind;
  transforms: MeshTransform[];
}

interface MoveHooks {
  clampPosition?(owner: AbstractMesh, target: Vector3): void;
  clampOwner?(owner: AbstractMesh): void;
  start?(): void;
  end?(): void;
  dragButtons?: number[];
  dragDeltaRatio?: number;
}

interface GizmoHooks {
  start(kind: 'rotation' | 'scale'): void;
  scale(): void;
  finishScale(): void;
  end(): void;
}

function capture(mesh: AbstractMesh): MeshTransform {
  return {
    mesh,
    position: mesh.position.clone(),
    rotation: mesh.rotation.clone(),
    quaternion: mesh.rotationQuaternion?.clone() ?? null,
    scaling: mesh.scaling.clone(),
  };
}

function restore({ mesh, position, rotation, quaternion, scaling }: MeshTransform): void {
  if (mesh.isDisposed()) return;
  mesh.position.copyFrom(position);
  mesh.rotationQuaternion = quaternion;
  mesh.rotation.copyFrom(rotation);
  mesh.scaling.copyFrom(scaling);
  mesh.computeWorldMatrix(true);
}

function transformChanged({ mesh, position, rotation, quaternion, scaling }: MeshTransform): boolean {
  return (
    !position.equals(mesh.position) ||
    !rotation.equals(mesh.rotation) ||
    !scaling.equals(mesh.scaling) ||
    (quaternion
      ? !mesh.rotationQuaternion || !quaternion.equals(mesh.rotationQuaternion)
      : !!mesh.rotationQuaternion)
  );
}

export class SceneObjectGestures {
  private move: {
    owner: AbstractMesh;
    behavior: PointerDragBehavior;
    vertical: boolean;
    hooks: MoveHooks;
  } | null = null;
  private gizmo: {
    owner: AbstractMesh;
    manager: GizmoManager;
    hooks: GizmoHooks;
    unbind: Array<() => void>;
  } | null = null;
  private active: ActiveGesture | null = null;

  constructor(private readonly commit: (owner: AbstractMesh, kind: GestureKind) => void) {}

  get moveOwner() {
    return this.move?.owner ?? null;
  }
  get moveBehavior() {
    return this.move?.behavior ?? null;
  }
  get gizmoOwner() {
    return this.gizmo?.owner ?? null;
  }
  get activeOwner() {
    return this.active?.owner ?? null;
  }
  get moving() {
    return this.active?.kind === 'position';
  }
  get usingGizmo() {
    return !!this.active && !this.moving;
  }

  selectionAction(owner: AbstractMesh | null): SelectionAction {
    if (!owner) return 'clear';
    if (!editableObjectTypes.has(owner.metadata?.type)) return 'ignore';
    if (!this.gizmo || isGisPlacementMarker(owner)) return 'move';
    return this.gizmo.owner === owner ? 'select' : 'gizmo';
  }

  release(owner: TransformNode | null | undefined): void {
    if (owner && (owner === this.moveOwner || owner === this.gizmoOwner)) this.reset();
  }

  bindMove(owner: AbstractMesh, vertical: boolean, hooks: MoveHooks): void {
    if (this.active?.owner === owner && this.moving && this.move?.vertical === vertical) return;
    this.reset();
    const behavior = vertical
      ? new PointerDragBehavior({ dragAxis: new Vector3(0, 1, 0) })
      : new PointerDragBehavior({ dragPlaneNormal: new Vector3(0, 1, 0) });
    behavior.detachCameraControls = true;
    behavior.dragButtons = hooks.dragButtons ?? [0];
    behavior.dragDeltaRatio = hooks.dragDeltaRatio ?? 1;
    behavior.useObjectOrientationForDragging = false;
    behavior.validateDrag = (target) => {
      if (!vertical) hooks.clampPosition?.(owner, target);
      return true;
    };

    // Babylon temporarily removes a scaled mesh's pivot while emitting drag start.
    let idle = capture(owner);
    let pivot = owner.getPivotPoint();
    behavior.onDragStartObservable.add(() => {
      const transform = owner.getPivotPoint().equals(pivot) ? capture(owner) : idle;
      if (this.begin(owner, 'position', [transform])) hooks.start?.();
    });
    behavior.onDragObservable.add(() => {
      if (!vertical && this.active?.owner === owner && this.moving) hooks.clampOwner?.(owner);
    });
    behavior.onDragEndObservable.add(() => {
      const gesture = this.takeGesture(owner, 'position');
      if (!gesture) return;
      try {
        if (gesture.transforms[0].position.equals(owner.position)) return;
        if (!vertical) hooks.clampOwner?.(owner);
        idle = capture(owner);
        pivot = owner.getPivotPoint();
        if (!gesture.transforms[0].position.equals(owner.position)) this.commit(owner, 'position');
      } finally {
        hooks.end?.();
      }
    });
    this.move = { owner, behavior, vertical, hooks };
    owner.addBehavior(behavior);
  }

  bindGizmo(owner: AbstractMesh, handle: AbstractMesh, manager: GizmoManager, hooks: GizmoHooks): void {
    this.reset();
    const unbind: Array<() => void> = [];
    this.gizmo = { owner, manager, hooks, unbind };
    const observe = (observable: Observable<unknown>, callback: () => void) => {
      const observer = observable.add(callback);
      unbind.push(() => observable.remove(observer));
    };
    const start = (kind: 'rotation' | 'scale') => {
      if (this.active) return;
      const transforms = handle === owner ? [capture(owner)] : [capture(handle), capture(owner)];
      if (this.begin(owner, kind, transforms)) hooks.start(kind);
    };
    const finish = (kind: 'rotation' | 'scale') => {
      const gesture = this.takeGesture(owner, kind);
      if (!gesture) return;
      try {
        if (kind === 'scale') hooks.finishScale();
        if (gesture.transforms.some(transformChanged)) this.commit(owner, kind);
      } finally {
        hooks.end();
      }
    };
    const { rotationGizmo, scaleGizmo } = manager.gizmos;
    if (rotationGizmo) {
      observe(rotationGizmo.onDragStartObservable, () => start('rotation'));
      observe(rotationGizmo.onDragEndObservable, () => finish('rotation'));
    }
    if (scaleGizmo) {
      observe(scaleGizmo.onDragStartObservable, () => start('scale'));
      observe(scaleGizmo.onDragObservable, () => {
        if (this.active?.owner === owner && this.active.kind === 'scale') hooks.scale();
      });
      observe(scaleGizmo.onDragEndObservable, () => finish('scale'));
    }
  }

  detachMove(): void {
    if (!this.move) return;
    const { owner, behavior } = this.move;
    this.cancelActive();
    this.move = null;
    behavior.onDragStartObservable.clear();
    behavior.onDragObservable.clear();
    behavior.onDragEndObservable.clear();
    if (owner.behaviors.includes(behavior)) owner.removeBehavior(behavior);
  }

  reset(): void {
    this.cancelActive();
    this.detachMove();
    if (!this.gizmo) return;
    const { manager, unbind } = this.gizmo;
    this.gizmo = null;
    for (const remove of unbind) remove();
    manager.attachToMesh(null);
  }

  cancelActive(): void {
    const active = this.active;
    if (!active) return;
    // Babylon emits drag end while releasing. Consume the gesture first so cancellation cannot commit.
    this.active = null;
    if (active.kind === 'position') this.move?.behavior.releaseDrag();
    else this.gizmo?.manager.releaseDrag();
    for (const transform of active.transforms) restore(transform);
    if (active.kind === 'position') this.move?.hooks.end?.();
    else this.gizmo?.hooks.end();
  }

  private begin(owner: AbstractMesh, kind: GestureKind, transforms: MeshTransform[]): boolean {
    if (this.active || owner.isDisposed()) return false;
    this.active = { owner, kind, transforms };
    return true;
  }

  private takeGesture(owner: AbstractMesh, kind: GestureKind): ActiveGesture | null {
    const gesture = this.active;
    if (gesture?.owner !== owner || gesture.kind !== kind) return null;
    this.active = null;
    return owner.isDisposed() ? null : gesture;
  }
}
