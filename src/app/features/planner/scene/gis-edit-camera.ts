import {
  KeyboardEventTypes,
  UniversalCamera,
  Vector3,
  type BoundingBox,
  type PointerInfo,
  type Scene,
} from '@babylonjs/core';

interface EditCameraEvents {
  canNavigate(): boolean;
  canOrbit(): boolean;
  onRightPress(): void;
  onRightClick(event: PointerEvent): void;
  onAltChange(held: boolean): void;
  onInteractionCancelled(): void;
  onSelectionPointer(info: PointerInfo): void;
  onPlacementPointer(info: PointerInfo): void;
}

interface CameraGesture {
  id: number;
  button: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  dragged: boolean;
}

export class GisEditCamera {
  readonly camera: UniversalCamera;
  readonly sceneScale: number;
  private readonly target: Vector3;
  private readonly keys = new Set<string>();
  private readonly domEvents = new AbortController();
  private readonly removeSceneObservers: () => void;
  private gesture: CameraGesture | null = null;
  private alt = false;

  constructor(
    scene: Scene,
    private readonly canvas: HTMLCanvasElement,
    bounds: BoundingBox,
    private readonly events: EditCameraEvents,
  ) {
    this.target = bounds.centerWorld.clone();
    const size = bounds.maximumWorld.subtract(bounds.minimumWorld);
    this.sceneScale = Math.max(size.x, size.z);
    const eye = this.target.add(
      new Vector3(0, Math.max(12, this.sceneScale * 0.5), Math.max(1, size.z * 0.05) - size.z * 0.5),
    );
    this.camera = new UniversalCamera('fpsCamera', eye, scene);
    this.camera.setTarget(this.target);
    this.camera.inputs.removeByType('FreeCameraMouseInput');
    this.camera.keysUp = [];
    this.camera.keysDown = [];
    this.camera.keysLeft = [];
    this.camera.keysRight = [];
    this.camera.minZ = 0.1;
    this.camera.maxZ = this.sceneScale * 200;
    scene.collisionsEnabled = true;
    this.camera.checkCollisions = true;
    this.camera.applyGravity = false;
    this.camera.ellipsoid = new Vector3(1, 1.8, 1);
    this.camera.attachControl(canvas, true);

    const keyboard = scene.onKeyboardObservable.add(({ event, type }) => {
      const key = event.key.toLowerCase();
      if (type === KeyboardEventTypes.KEYDOWN) this.keys.add(key);
      if (type === KeyboardEventTypes.KEYUP) this.keys.delete(key);
    });
    const frame = scene.onBeforeRenderObservable.add(() =>
      this.moveWithKeys(scene.getEngine().getDeltaTime() / 16.67),
    );
    const selection = scene.onPointerObservable.add((info) => events.onSelectionPointer(info));
    const placement = scene.onPointerObservable.add((info) => events.onPlacementPointer(info));
    this.removeSceneObservers = () => {
      scene.onKeyboardObservable.remove(keyboard);
      scene.onBeforeRenderObservable.remove(frame);
      scene.onPointerObservable.remove(selection);
      scene.onPointerObservable.remove(placement);
    };

    const signal = this.domEvents.signal;
    canvas.addEventListener('pointerdown', this.pointerDown, { capture: true, signal });
    canvas.addEventListener('lostpointercapture', this.pointerCancel, { signal });
    canvas.addEventListener('wheel', this.wheel, { passive: false, signal });
    window.addEventListener('pointermove', this.pointerMove, { capture: true, signal });
    window.addEventListener('pointerup', this.pointerUp, { capture: true, signal });
    window.addEventListener('pointercancel', this.pointerCancel, { capture: true, signal });
    window.addEventListener('keydown', this.altDown, { signal });
    window.addEventListener('keyup', this.altUp, { signal });
    window.addEventListener('blur', this.resetInput, { signal });
  }

  get altHeld(): boolean {
    return this.alt;
  }

  dispose(): void {
    if (this.domEvents.signal.aborted) return;
    this.domEvents.abort();
    this.removeSceneObservers();
    this.releasePointer();
    this.keys.clear();
    this.alt = false;
    this.camera.dispose();
  }

  private forward(): Vector3 {
    const yaw = this.camera.rotation.y;
    return new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  }

  private moveWithKeys(dt: number): void {
    if (!this.events.canNavigate()) return;
    const ahead = Number(this.keys.has('w')) - Number(this.keys.has('s'));
    const sideways = Number(this.keys.has('d')) - Number(this.keys.has('a'));
    if (ahead || sideways) {
      const forward = this.forward();
      const right = new Vector3(forward.z, 0, -forward.x);
      const move = forward.scale(ahead).add(right.scale(sideways)).normalize();
      this.camera.cameraDirection.addInPlace(move.scale(Math.max(0.1, this.sceneScale * 0.001) * dt));
    }
    const vertical = Number(this.keys.has(' ') || this.keys.has('space')) - Number(this.keys.has('shift'));
    if (vertical) this.camera.position.y += vertical * Math.max(1, this.sceneScale * 0.002) * dt;
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    if (!this.events.canNavigate() || this.gesture || (event.button !== 0 && event.button !== 2)) return;
    event.preventDefault();
    const { pointerId: id, button, clientX: x, clientY: y } = event;
    this.gesture = { id, button, startX: x, startY: y, lastX: x, lastY: y, dragged: false };
    try {
      this.canvas.setPointerCapture(id);
    } catch {
      /* An inactive pointer cannot be captured. */
    }
    if (button === 2) this.events.onRightPress();
  };

  private readonly pointerMove = (event: PointerEvent): void => {
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId || !this.events.canNavigate()) return;
    const { clientX: x, clientY: y } = event;
    const dx = x - gesture.lastX;
    const dy = y - gesture.lastY;
    gesture.dragged ||= Math.hypot(x - gesture.startX, y - gesture.startY) > 4;
    gesture.lastX = x;
    gesture.lastY = y;
    event.preventDefault();

    if (gesture.button === 2) {
      const forward = this.forward();
      const right = new Vector3(forward.z, 0, -forward.x);
      const pan = right.scale(-dx * 0.1).add(forward.scale(dy * 0.1));
      this.camera.position.addInPlace(pan);
      this.target.addInPlace(pan);
    } else if (this.events.canOrbit()) {
      const { radius, alpha, beta } = this.orbit();
      const nextBeta = Math.max(0.01, Math.min(Math.PI - 0.01, beta - dy * 0.005));
      this.placeOnOrbit(radius, alpha + dx * 0.005, nextBeta);
    }
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId || gesture.button !== event.button) return;
    this.releasePointer();
    if (gesture.button === 2 && !gesture.dragged && this.events.canNavigate()) {
      this.events.onRightClick(event);
    }
  };

  private readonly pointerCancel = (event: PointerEvent): void => {
    if (this.gesture?.id === event.pointerId) {
      this.releasePointer();
      this.events.onInteractionCancelled();
    } else if (event.type === 'pointercancel' && !this.gesture) {
      this.events.onInteractionCancelled();
    }
  };

  private releasePointer(): void {
    const id = this.gesture?.id;
    this.gesture = null;
    if (id !== undefined && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
  }

  private orbit() {
    const delta = this.camera.position.subtract(this.target);
    const radius = Math.max(0.001, delta.length());
    return {
      radius,
      alpha: Math.atan2(delta.x, delta.z),
      beta: Math.acos(Math.max(-1, Math.min(1, delta.y / radius))),
    };
  }

  private placeOnOrbit(radius: number, alpha: number, beta: number): void {
    this.camera.position.set(
      this.target.x + radius * Math.sin(beta) * Math.sin(alpha),
      this.target.y + radius * Math.cos(beta),
      this.target.z + radius * Math.sin(beta) * Math.cos(alpha),
    );
    this.camera.setTarget(this.target);
  }

  private readonly wheel = (event: WheelEvent): void => {
    if (!this.events.canNavigate()) return;
    event.preventDefault();
    event.stopPropagation();
    const { radius, alpha, beta } = this.orbit();
    const zoom = (event.deltaY > 0 ? 1 : -1) * Math.max(0.5, radius * 0.1);
    this.placeOnOrbit(Math.max(0.5, radius + zoom), alpha, beta);
  };

  private readonly altDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Alt' || this.alt) return;
    event.preventDefault();
    this.alt = true;
    this.events.onAltChange(true);
  };

  private readonly altUp = (event: KeyboardEvent): void => {
    if (event.key === 'Alt') this.clearAlt();
  };

  private clearAlt(): void {
    if (!this.alt) return;
    this.alt = false;
    this.events.onAltChange(false);
  }

  private readonly resetInput = (): void => {
    this.releasePointer();
    this.keys.clear();
    this.events.onInteractionCancelled();
    this.clearAlt();
  };
}
