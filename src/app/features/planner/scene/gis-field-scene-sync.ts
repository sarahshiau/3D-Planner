import { AbstractMesh, type Scene, type TransformNode } from '@babylonjs/core';
import { Subscription } from 'rxjs';
import type { FieldDomainState, ObserveFieldRow } from '../../../models/field-domain.model';
import type { FieldDomainStoreService } from '../../../services/field-domain-store.service';
import type { SceneCoord3D } from '../../../utils/field-coordinate.util';
import { applyFieldScenePose } from './field-scene-pose';
import type { GisObstacleScene } from './gis-obstacle-scene';
import { applyGisObservationPosition } from './gis-observation-sync';
import type { GisSceneObjects } from './gis-scene-objects';
import { applyGisZoneGeometry } from './gis-zone-sync';

interface Projection {
  scene: Scene;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
  activeOwner: TransformNode | null;
  beforeRemove(owner: TransformNode, root: TransformNode | null): void;
}

export class GisFieldSceneSync {
  private subscription: Subscription | null = null;
  private readProjection: (() => Projection | null) | null = null;
  private paused = false;
  private projecting = false;
  private writing = false;

  constructor(
    private readonly field: FieldDomainStoreService,
    private readonly objects: GisSceneObjects,
    private readonly obstacles: GisObstacleScene,
  ) {}

  connect(context: () => Projection | null, transforming = () => false): void {
    if (this.subscription) return;
    this.readProjection = context;
    const connection = (this.subscription = new Subscription());
    connection.add(
      this.field.state$.subscribe((state) => {
        if (transforming()) return;
        const projection = context();
        if (projection) this.project(state, projection);
      }),
    );
  }

  projectCurrent(): void {
    const projection = this.readProjection?.();
    if (projection) this.project(this.field.snapshot, projection);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  registerMapBuildings(): void {
    const wasPaused = this.paused;
    this.paused = true;
    try {
      this.obstacles.registerMapBuildings();
    } finally {
      this.paused = wasPaused;
    }
  }

  write(action: () => void): void {
    if (this.paused || this.projecting || this.writing) return;
    this.writing = true;
    try {
      action();
    } finally {
      this.writing = false;
    }
  }

  project(state: FieldDomainState, projection: Projection): void {
    if (this.paused || this.projecting || this.writing) return;
    this.projecting = true;
    try {
      const { scene, origin, activeOwner } = projection;
      const isDragging = (node: TransformNode) =>
        activeOwner !== null &&
        (node === activeOwner || this.objects.resolveOwner(scene, node) === activeOwner);
      this.objects.reconcile(scene, state, projection.beforeRemove);
      for (const row of state.obstacles) this.obstacles.project(row, activeOwner);
      for (const row of state.zones) {
        const target = this.objects.findFieldTarget(scene, row);
        if (target instanceof AbstractMesh && !isDragging(target)) applyGisZoneGeometry(target, row, origin);
      }
      const observes =
        (state as FieldDomainState & { observePoints?: ObserveFieldRow[] }).observePoints ?? state.observes;
      for (const row of observes) {
        const target = this.objects.findFieldTarget(scene, row);
        if (target && !isDragging(target)) applyGisObservationPosition(target, row, origin);
      }
      for (const rows of [
        state.existingBs,
        state.intelligentPanels,
        state.candidateBs,
        state.candidateRis,
        state.ueList,
      ]) {
        for (const row of rows) {
          const target = this.objects.findFieldTarget(scene, row);
          if (target && !isDragging(target)) applyFieldScenePose(target, row, origin);
        }
      }
    } finally {
      this.projecting = false;
    }
  }

  close(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.readProjection = null;
  }
}
