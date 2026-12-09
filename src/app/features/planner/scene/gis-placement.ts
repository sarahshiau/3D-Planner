import type { AbstractMesh, Scene, Vector3 } from '@babylonjs/core';
import type { GoalMode } from '../editing/editor-events';
import type { GisProjectSettings } from '../project/gis-project-settings';
import { refreshMeshWorldBounds } from './gis-scene-geometry';
import type { GisStageModels } from './gis-stage-models';

export type GisPlacementMode =
  | 'antenna'
  | 'terminal'
  | 'obstacle'
  | 'landscape'
  | 'observeZone'
  | 'customZone'
  | 'ris';
export type GisPlacementSurface = 'ground' | 'building';

interface ArmedTool {
  mode: GisPlacementMode;
  itemId: string | null;
}

interface Placement extends ArmedTool {
  point: Vector3;
  placedOn: GisPlacementSurface;
}

interface PlacementActions {
  terminal(shot: Placement): void;
  importedAntenna(shot: Placement): void;
  das(shot: Placement): void;
  landscape(shot: Placement, itemId: string): void;
  antennaMarker(shot: Placement): void;
  risMarker(shot: Placement): void;
  antenna(shot: Placement): void;
  ris(shot: Placement, isCurrent: () => boolean): Promise<void>;
  obstacle(shot: Placement, itemId: string): void;
  region(shot: Placement, type: 'customZone' | 'observeZone'): void;
}

export class GisPlacement {
  private armed: ArmedTool | null = null;
  private shot: Placement | null = null;

  constructor(
    private readonly settings: GisProjectSettings,
    private readonly actions: PlacementActions,
  ) {}

  get isArmed(): boolean {
    return this.armed !== null;
  }

  isToolActive(itemId: string): boolean {
    return this.armed?.itemId === itemId;
  }

  cancel(): void {
    this.armed = null;
    this.invalidateLoad();
  }

  invalidateLoad(): void {
    this.shot = null;
  }

  cancelIfNetworkDisallowsTool(): void {
    const id = this.armed?.itemId;
    if (id && !this.settings.allowsPlacement(id)) this.cancel();
  }

  chooseShape(itemId: string, goalMode: GoalMode, canUseRis: boolean): void {
    if (this.isToolActive(itemId)) {
      this.cancel();
      return;
    }
    this.invalidateLoad();
    if (this.settings.placementRestriction(itemId ?? '', 'shape', goalMode, canUseRis)) {
      this.cancel();
      console.warn('[RIS][License] placement blocked by enable_ris=0');
      return;
    }
    const key = (itemId || '').toLowerCase();
    if (key === 'das_antenna') this.armed = { mode: 'antenna', itemId: key };
    else if (key === 'antenna_1' || key === 'antenna_placeable') this.armed = { mode: 'antenna', itemId };
    else if (key === 'ris_panel' || key === 'ris_placeable') this.armed = { mode: 'ris', itemId };
    else if (key.includes('phone') || key.includes('terminal')) this.armed = { mode: 'terminal', itemId };
    else if (key.includes('observe') || key.includes('observation'))
      this.armed = { mode: 'observeZone', itemId };
    else if (key.includes('zone') || key.includes('partition')) this.armed = { mode: 'customZone', itemId };
    else if (key.includes('tree') || key.includes('landscape')) this.armed = { mode: 'landscape', itemId };
    else this.armed = { mode: 'obstacle', itemId };
  }

  chooseModel(shape: unknown, goalMode: GoalMode, canUseRis: boolean): boolean {
    this.invalidateLoad();
    const model = shape as Partial<
      Record<'id' | 'type' | 'key' | 'name' | 'value' | 'modelId' | 'modelKey' | 'kind' | 'code', unknown>
    > | null;
    const itemId = String(
      typeof shape === 'string'
        ? shape
        : (model?.id ??
            model?.type ??
            model?.key ??
            model?.name ??
            model?.value ??
            model?.modelId ??
            model?.modelKey ??
            model?.kind ??
            model?.code ??
            ''),
    ).trim();
    const restriction = this.settings.placementRestriction(itemId, 'model', goalMode, canUseRis);
    if (restriction) {
      if (restriction !== 'simulation') this.cancel();
      console.warn('[GIS placement] model blocked', { itemId, restriction });
      return false;
    }
    if (this.isToolActive(itemId)) {
      this.cancel();
      return false;
    }

    const key = itemId.toLowerCase();
    if (itemId.startsWith('das_antenna')) this.armed = { mode: 'antenna', itemId: 'das_antenna' };
    else if (itemId.startsWith('antenna')) this.armed = { mode: 'antenna', itemId };
    else if (itemId.startsWith('terminal') || itemId.startsWith('phone'))
      this.armed = { mode: 'terminal', itemId };
    else if (itemId === 'tree' || itemId.startsWith('landscape')) this.armed = { mode: 'landscape', itemId };
    else if (itemId.startsWith('ris')) this.armed = { mode: 'ris', itemId };
    else if (key === 'box' || key === 'cylinder') this.armed = { mode: 'obstacle', itemId };
    else {
      if (this.armed) this.armed = { mode: this.armed.mode, itemId: null };
      console.warn('[GIS placement] unknown model', { itemId });
      return false;
    }
    return true;
  }

  private capture(scene: Scene, floor: AbstractMesh | null, tool: ArmedTool): Placement | null {
    const pick = scene.pick(scene.pointerX, scene.pointerY, (mesh) => {
      const type = mesh.metadata?.type;
      return type === 'ground' || type === 'building' || type === 'obstacle';
    });
    if (!pick?.hit || !pick.pickedPoint) return null;
    const point = pick.pickedPoint.clone();
    refreshMeshWorldBounds(floor);
    const bounds = floor?.getBoundingInfo().boundingBox;
    if (bounds) {
      point.x = Math.min(Math.max(point.x, bounds.minimumWorld.x), bounds.maximumWorld.x);
      point.z = Math.min(Math.max(point.z, bounds.minimumWorld.z), bounds.maximumWorld.z);
    }
    const placedOn = pick.pickedMesh?.metadata?.type === 'building' ? 'building' : 'ground';
    return { ...tool, point, placedOn };
  }

  async place(
    scene: Scene,
    floor: AbstractMesh | null,
    models: GisStageModels | null,
    stillEditing: () => boolean,
  ): Promise<void> {
    if (!this.armed) return;
    const shot = this.capture(scene, floor, this.armed);
    if (!shot || (shot.itemId && !this.settings.allowsPlacement(shot.itemId))) return;
    this.armed = null;
    this.shot = shot;
    const isCurrent = () => this.shot === shot;
    const runWhenLoaded = async (
      model: Parameters<GisStageModels['ensure']>[0],
      spawn: (shot: Placement) => void,
    ) => {
      await models?.ensure(model);
      if (isCurrent() && stillEditing()) spawn(shot);
    };
    const actions = this.actions;
    try {
      switch (shot.mode) {
        case 'terminal':
          await runWhenLoaded('terminal', actions.terminal);
          break;
        case 'antenna':
          switch (shot.itemId) {
            case 'antenna_placeable':
              actions.antennaMarker(shot);
              break;
            case 'antenna_1':
              actions.antenna(shot);
              break;
            case 'das_antenna':
              await runWhenLoaded('das', actions.das);
              break;
            default:
              await runWhenLoaded('antenna', actions.importedAntenna);
          }
          break;
        case 'ris':
          if (shot.itemId === 'ris_placeable') actions.risMarker(shot);
          else await actions.ris(shot, isCurrent);
          break;
        case 'landscape':
          await runWhenLoaded('tree', (point) => actions.landscape(point, shot.itemId ?? 'tree'));
          break;
        case 'obstacle':
          actions.obstacle(shot, shot.itemId ?? 'box');
          break;
        case 'observeZone':
        case 'customZone':
          actions.region(shot, shot.mode);
          break;
      }
    } finally {
      if (isCurrent()) this.invalidateLoad();
    }
  }
}
