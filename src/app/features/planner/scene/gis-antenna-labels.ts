import { isWifiExistingBsProtocol } from 'src/app/models/existing-bs-defaults.helper';
import { sourceText, type UiText } from '../../../utils/ui-text';
import { Matrix, Vector3, Viewport, type Mesh, type Scene, type TransformNode } from '@babylonjs/core';
import type { ExistingBsFieldRow } from '../../../models/field-domain.model';
import type { GisObstacleScene } from './gis-obstacle-scene';
import { getGisAntennaLabelAnchor } from './gis-scene-geometry';
import type { GisSceneObjects } from './gis-scene-objects';

interface AntennaLabel {
  id: number;
  ownerUniqueId: number;
  antennaNo: number;
  title: string;
  positionText: string;
  worldOffsetY: number;
  anchorWorldX: number;
  anchorWorldY: number;
  anchorWorldZ: number;
  anchorScreenX: number | null;
  anchorScreenY: number | null;
  screenX: number | null;
  screenY: number | null;
  cardOffsetPxX: number;
  cardOffsetPxY: number;
  stemHeightPx: number | null;
  isHovered: boolean;
  visible: boolean;
}

function hide(label: AntennaLabel): void {
  label.visible = false;
  label.anchorScreenX = label.anchorScreenY = null;
  label.screenX = label.screenY = label.stemHeightPx = null;
}

function displayMeters(value: number): string {
  return (Number.isFinite(value) ? Math.round(value * 100) / 100 : 0).toFixed(2);
}

export class GisAntennaLabels {
  readonly labels: AntennaLabel[] = [];
  private sequence = 1;

  constructor(
    private readonly objects: GisSceneObjects,
    private readonly obstacles: GisObstacleScene,
    private readonly localize: UiText = sourceText,
  ) {}

  register(owner: Mesh, title = '基站'): void {
    if (!owner || this.labels.some((label) => label.ownerUniqueId === owner.uniqueId)) return;
    const sequence = this.sequence++;
    this.labels.push({
      id: sequence,
      ownerUniqueId: owner.uniqueId,
      antennaNo: sequence,
      title: title ?? '基站',
      positionText: '',
      worldOffsetY: 0,
      anchorWorldX: 0,
      anchorWorldY: 0,
      anchorWorldZ: 0,
      anchorScreenX: null,
      anchorScreenY: null,
      screenX: null,
      screenY: null,
      cardOffsetPxX: 0,
      cardOffsetPxY: 0,
      stemHeightPx: null,
      isHovered: false,
      visible: false,
    });
  }

  hover(ownerId: number | null): void {
    for (const label of this.labels) label.visible = label.isHovered = label.ownerUniqueId === ownerId;
  }

  hoverPicked(owner: TransformNode | null): void {
    const antenna = owner?.metadata?.type === 'antenna' || owner?.name.toLowerCase().startsWith('antenna');
    this.hover(antenna ? (owner?.uniqueId ?? null) : null);
  }

  clear(): void {
    this.labels.length = 0;
  }

  update(scene: Scene | null, rows: readonly ExistingBsFieldRow[]): void {
    if (!scene?.activeCamera) return;
    const engine = scene.getEngine();
    const width = engine.getRenderWidth(true);
    const height = engine.getRenderHeight(true);
    const viewport = new Viewport(0, 0, width, height);
    for (const label of this.labels) {
      const owner = label.isHovered ? scene.getMeshByUniqueId(label.ownerUniqueId) : null;
      if (!owner || owner.isDisposed() || !owner.isEnabled()) {
        label.isHovered = false;
        hide(label);
        continue;
      }

      const rowId =
        String(owner.metadata?.fieldRowId ?? '').trim() ||
        this.objects.getByTarget(owner)?.rowId ||
        this.objects.getByOwnerId(owner.uniqueId)?.rowId;
      const row = rowId ? rows.find((item) => item.id === rowId) : undefined;
      if (row && Number.isFinite(Number(row.seq)))
        label.title = this.localize(isWifiExistingBsProtocol(row.protocol) ? 'AP {{id}}' : '基站{{id}}', {
          id: row.seq,
        });
      const position = owner.getAbsolutePosition();
      const field = this.obstacles.sceneWorldToFloorLocalRow(position.x, position.z);
      label.positionText = this.localize('X {{x}}  Y {{y}}  Z {{z}} 公尺', {
        x: displayMeters(field.x),
        y: displayMeters(field.y),
        z: displayMeters(position.y),
      });

      const anchor = getGisAntennaLabelAnchor(owner);
      const world = new Vector3(anchor.x, anchor.y + label.worldOffsetY, anchor.z);
      label.anchorWorldX = world.x;
      label.anchorWorldY = world.y;
      label.anchorWorldZ = world.z;
      const point = Vector3.Project(world, Matrix.Identity(), scene.getTransformMatrix(), viewport);
      if (
        !Number.isFinite(point.z) ||
        point.z < 0 ||
        !(point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height)
      ) {
        hide(label);
        continue;
      }
      label.anchorScreenX = point.x;
      label.anchorScreenY = point.y;
      label.screenX = point.x + label.cardOffsetPxX;
      label.screenY = point.y + label.cardOffsetPxY;
      label.stemHeightPx = Math.max(0, label.screenY - point.y);
      label.visible = true;
    }
  }
}
