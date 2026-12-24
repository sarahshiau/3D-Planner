import { sourceText, type UiText } from '../../../utils/ui-text';
import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AbstractMesh,
} from '@babylonjs/core';
import type { FieldDomainState, SuggestedInstallPick } from '../../../models/field-domain.model';
import type { ResultHeatmapData } from '../result/result-heatmap-data';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';
import { readRisInstallationAngles } from '../../../utils/api-coordinate.util';
import type { ResultProtocolKey } from '../../../utils/result-payload.util';
import { readCandidatePoolRows } from '../project/gis-project-history';
import { stationInstallPoints } from '../result/station-installs';
import { readGisResultPoint } from '../result/gis-result-point';
import { PLACEABLE_MARKER_STEM_HEIGHT_M, PLACEABLE_MARKER_BASE_RADIUS_M } from './gis-radio-scene-placement';
import type { GisSceneObjects, RegistryCategory } from './gis-scene-objects';
import type { GisSceneRuntime } from './gis-scene-runtime';

interface SuggestedInstallSelection {
  planning: boolean;
  output: ReturnType<ResultHeatmapData['getActiveProtocolOutput']>;
  protocol: ResultProtocolKey;
  field: FieldDomainState;
  gpsAnchor: GpsAnchor | null;
  showBs: boolean;
  showRis: boolean;
}

function stationAntennas(stations: { txPower?: number; antenna?: { candidateId?: number }[] }[]) {
  return stations.flatMap((station) =>
    Array.isArray(station?.antenna)
      ? station.antenna.map((antenna) => ({ ...antenna, txPower: station.txPower }))
      : [],
  );
}

export class GisSuggestedInstalls {
  private picks: SuggestedInstallPick[] = [];

  constructor(
    private readonly runtime: GisSceneRuntime,
    private readonly objects: GisSceneObjects,
    private readonly publish: (picks: SuggestedInstallPick[]) => void,
    private readonly localize: UiText = sourceText,
  ) {}

  private readonly suggestedMarkerMaterialBaseline = new Map<
    StandardMaterial,
    { diffuse: Color3; emissive: Color3 }
  >();

  private suggestedBeaconNodes: TransformNode[] = [];

  private suggestedBeaconRings: { ring: Mesh; mat: StandardMaterial; phase: number }[] = [];

  private stopSuggestedBeaconAnimation: (() => void) | null = null;

  show(selection: SuggestedInstallSelection): void {
    this.clear();
    if (!selection.planning || !this.runtime.scene) return;
    const out = selection.output;
    const isWifi = selection.protocol === 'Wi-Fi';
    const bs = isWifi ? (out?.chosenApList ?? out?.chosenBsList) : out?.chosenBsList;
    const chosenBs = !isWifi
      ? stationInstallPoints(bs, this.localize)
      : Array.isArray(bs?.plannedAp)
        ? stationAntennas(bs.plannedAp)
        : readCandidatePoolRows(bs?.candidateAp ?? bs?.candidateBs);
    const chosenRis = readCandidatePoolRows(
      out?.chosenRisList?.plannedRis ?? out?.chosenRisList?.candidateRis,
    );
    const picks: SuggestedInstallPick[] = [];

    for (const category of ['candidateBs', 'candidateRis'] as const) {
      const rows = category === 'candidateBs' ? selection.field.candidateBs : selection.field.candidateRis;
      const chosen = category === 'candidateBs' ? chosenBs : chosenRis;
      const used = new Set<string>();
      const entries = [...this.objects.values()].filter(
        (entry) => entry.category === category && entry.ownerNode,
      );
      for (const [index, item] of chosen.entries()) {
        const point = readGisResultPoint(item, selection.gpsAnchor, '', index);
        const row = rows.find(
          (candidate) =>
            !used.has(candidate.id) &&
            (item?.candidateId != null
              ? item.candidateId === (candidate.candidateId ?? candidate.seq)
              : item?.fieldRowId === candidate.id ||
                (point &&
                  Math.hypot(candidate.x - point.x, candidate.y - point.y, candidate.z - (point.z ?? 0)) <
                    0.1)),
        );
        const entry = row && entries.find((candidate) => candidate.rowId === row.id);
        if (!entry) continue;
        used.add(row.id);
        const power = Number(item?.txPower ?? item?.params?.txPower);
        const pick: SuggestedInstallPick = {
          kind: category === 'candidateRis' ? 'ris' : item.kind === 'das' ? 'das' : 'bs',
          fieldRowId: row.id,
          seq: item.stationId ?? item.id ?? index + 1,
          candidateId: item.candidateId,
          antennaId: item.antennaId,
          title: item.title,
          txPowerDbm: category === 'candidateBs' && Number.isFinite(power) ? power : null,
          ...(category === 'candidateRis'
            ? {
                risName: String(item?.risName ?? item?.modelId ?? item?.risId ?? item?.risID ?? ''),
                profileName: String(item?.profileName ?? item?.profileId ?? item?.profileID ?? ''),
                ...readRisInstallationAngles(item),
              }
            : {}),
        };
        picks.push(pick);
        this.decorateSuggestedMarker(entry.ownerNode, pick);
      }
      for (const entry of entries) {
        if (!used.has(entry.rowId)) this.dimUnselectedPlaceable(entry.ownerNode);
      }
    }

    this.picks = picks;
    this.publish(picks);
    this.ensureSuggestedBeaconAnimation();
    this.setVisible('bs', selection.showBs !== false);
    this.setVisible('ris', selection.showRis !== false);
  }

  clear(): void {
    for (const [mat, colors] of this.suggestedMarkerMaterialBaseline) {
      mat.diffuseColor = colors.diffuse;
      mat.emissiveColor = colors.emissive;
    }
    this.suggestedMarkerMaterialBaseline.clear();

    for (const node of this.suggestedBeaconNodes) {
      try {
        node.dispose(false, true);
      } catch {}
    }
    this.suggestedBeaconNodes = [];
    this.suggestedBeaconRings = [];
    this.suggestedBeaconLabels = [];
    this.stopSuggestedBeaconAnimation?.();
    this.stopSuggestedBeaconAnimation = null;

    for (const entry of this.objects.values()) {
      if (entry.category !== 'candidateBs' && entry.category !== 'candidateRis') continue;
      if (!entry.ownerNode) continue;
      this.stampSuggestedInstallMeta(entry.ownerNode, null);
      entry.ownerNode.setEnabled?.(true);
      for (const mesh of entry.ownerNode.getChildMeshes?.(false) ?? []) {
        if ((mesh.metadata as any)?.suggestDimmed) {
          mesh.visibility = 1;
          mesh.metadata = { ...(mesh.metadata ?? {}), suggestDimmed: false };
        }
      }
    }
    this.picks = [];
    this.publish(this.picks);
  }

  setVisible(kind: 'bs' | 'ris', visible: boolean): void {
    const category: RegistryCategory = kind === 'bs' ? 'candidateBs' : 'candidateRis';
    const selected = new Set(
      this.picks
        .filter((pick) => (pick.kind === 'ris' ? 'ris' : 'bs') === kind)
        .map((pick) => pick.fieldRowId),
    );
    for (const entry of this.objects.values()) {
      if (entry.category !== category || !selected.has(entry.rowId)) continue;
      entry.ownerNode?.setEnabled?.(visible);
    }
  }

  private dimUnselectedPlaceable(owner: TransformNode | AbstractMesh): void {
    for (const mesh of owner.getChildMeshes?.(false) ?? []) {
      mesh.visibility = 0.3;
      mesh.metadata = { ...(mesh.metadata ?? {}), suggestDimmed: true };
    }
  }

  private decorateSuggestedMarker(owner: TransformNode | AbstractMesh, pick: SuggestedInstallPick): void {
    const scene = this.runtime.scene;
    if (!scene) return;

    const isBs = pick.kind !== 'ris';
    const color = isBs ? Color3.FromHexString('#FFB020') : Color3.FromHexString('#E040FB');
    const tag = `${isBs ? 'bs' : 'ris'}_${pick.seq}_${pick.fieldRowId}`;

    this.forEachPlaceableMaterial(owner, (mat) => {
      if (!this.suggestedMarkerMaterialBaseline.has(mat)) {
        this.suggestedMarkerMaterialBaseline.set(mat, {
          diffuse: mat.diffuseColor.clone(),
          emissive: mat.emissiveColor.clone(),
        });
      }
      mat.diffuseColor = color.clone();
      mat.emissiveColor = color.scale(0.7);
    });
    this.stampSuggestedInstallMeta(owner, pick);

    const root = new TransformNode(`suggest_beacon_${tag}`, scene);
    root.parent = owner;

    const beamMat = new StandardMaterial(`suggest_beam_mat_${tag}`, scene);
    beamMat.diffuseColor = Color3.Black();
    beamMat.specularColor = Color3.Black();
    beamMat.emissiveColor = color;
    beamMat.alpha = 0.32;
    beamMat.disableLighting = true;
    beamMat.backFaceCulling = false;

    const beamHeight = 6;
    const beam = MeshBuilder.CreateCylinder(
      `suggest_beam_${tag}`,
      { height: beamHeight, diameterTop: 0.08, diameterBottom: 0.45, tessellation: 24 },
      scene,
    );
    beam.parent = root;
    beam.position.y = beamHeight / 2;
    beam.material = beamMat;
    beam.isPickable = false;

    const ringMat = new StandardMaterial(`suggest_ring_mat_${tag}`, scene);
    ringMat.diffuseColor = Color3.Black();
    ringMat.specularColor = Color3.Black();
    ringMat.emissiveColor = color;
    ringMat.disableLighting = true;
    ringMat.alpha = 0.9;

    const pinBaseDiameter = PLACEABLE_MARKER_BASE_RADIUS_M * 2;
    const ring = MeshBuilder.CreateTorus(
      `suggest_ring_${tag}`,
      { diameter: pinBaseDiameter * 1.15, thickness: 0.018, tessellation: 48 },
      scene,
    );
    ring.parent = root;
    ring.position.y = 0.03;
    ring.material = ringMat;
    ring.isPickable = false;

    const label = this.createSuggestedLabel(
      tag,
      pick.title ?? this.localize(isBs ? '建議基站 {{id}}' : '建議 RIS {{id}}', { id: pick.seq }),
      isBs ? '#FFB020' : '#E040FB',
      isBs ? '#1a1200' : '#ffffff',
    );
    label.parent = root;
    const labelBaseY = PLACEABLE_MARKER_STEM_HEIGHT_M + 0.6;
    label.position.y = labelBaseY + this.SUGGEST_LABEL_HEIGHT_M / 2;

    this.suggestedBeaconNodes.push(root);
    this.suggestedBeaconRings.push({ ring, mat: ringMat, phase: Math.random() * Math.PI * 2 });
    this.suggestedBeaconLabels.push({ plane: label, baseY: labelBaseY });
  }

  private readonly SUGGEST_LABEL_HEIGHT_M = 0.28;

  private readonly SUGGEST_LABEL_PX = 18;

  private suggestedBeaconLabels: { plane: Mesh; baseY: number }[] = [];

  private updateSuggestedLabelScale(): void {
    const camera = this.runtime.scene?.activeCamera;
    if (!camera || !this.runtime.engine) return;
    const fov = (camera as any).fov ?? 0.8;
    const renderH = Math.max(1, this.runtime.engine.getRenderHeight());
    for (const item of this.suggestedBeaconLabels) {
      const plane = item.plane;
      if (plane.isDisposed() || !plane.isEnabled()) continue;
      const parentScale = (plane.parent as TransformNode | null)?.absoluteScaling?.y || 1;
      const dist = Vector3.Distance(camera.globalPosition, plane.getAbsolutePosition());
      const worldPerPx = (2 * dist * Math.tan(fov / 2)) / renderH;
      const worldH = this.SUGGEST_LABEL_PX * worldPerPx;
      const s = worldH / (this.SUGGEST_LABEL_HEIGHT_M * parentScale);
      plane.scaling.set(s, s, s);
      plane.position.y = item.baseY + (this.SUGGEST_LABEL_HEIGHT_M * s) / 2;
    }
  }

  private createSuggestedLabel(tag: string, text: string, bg: string, fg: string): Mesh {
    const scene = this.runtime.scene!;
    const w = 1024;
    const h = 320;
    const tex = new DynamicTexture(`suggest_label_tex_${tag}`, { width: w, height: h }, scene, true);
    tex.hasAlpha = true;
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, w, h);
    const r = 90;
    ctx.beginPath();
    ctx.moveTo(r, 8);
    ctx.lineTo(w - r, 8);
    ctx.arcTo(w - 8, 8, w - 8, r, r - 8);
    ctx.lineTo(w - 8, h - r);
    ctx.arcTo(w - 8, h - 8, w - r, h - 8, r - 8);
    ctx.lineTo(r, h - 8);
    ctx.arcTo(8, h - 8, 8, h - r, r - 8);
    ctx.lineTo(8, r);
    ctx.arcTo(8, 8, r, 8, r - 8);
    ctx.closePath();
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.stroke();
    ctx.font = 'bold 190px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxTextW = w - 120;
    const measured = ctx.measureText(text).width;
    if (measured > maxTextW) {
      const size = Math.floor(190 * (maxTextW / measured));
      ctx.font = `bold ${size}px "Noto Sans TC", "Microsoft JhengHei", sans-serif`;
    }
    ctx.lineWidth = 10;
    ctx.strokeStyle = fg === '#ffffff' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.35)';
    ctx.strokeText(text, w / 2, h / 2 + 8);
    ctx.fillStyle = fg;
    ctx.fillText(text, w / 2, h / 2 + 8);
    tex.update();

    const mat = new StandardMaterial(`suggest_label_mat_${tag}`, scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveTexture = tex;
    mat.opacityTexture = tex;
    mat.disableLighting = true;
    mat.backFaceCulling = false;

    const labelH = this.SUGGEST_LABEL_HEIGHT_M;
    const plane = MeshBuilder.CreatePlane(
      `suggest_label_${tag}`,
      { width: labelH * (w / h), height: labelH },
      scene,
    );
    plane.material = mat;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.isPickable = false;
    plane.renderingGroupId = 2;
    return plane;
  }

  private ensureSuggestedBeaconAnimation(): void {
    if (!this.runtime.scene || this.stopSuggestedBeaconAnimation || !this.suggestedBeaconRings.length) return;
    this.stopSuggestedBeaconAnimation = this.runtime.observeBeforeRender(() => {
      const t = performance.now() / 1000;
      for (const item of this.suggestedBeaconRings) {
        const p = (((t * 0.8 + item.phase) % 1) + 1) % 1;
        const s = 1 + p * 0.15;
        item.ring.scaling.set(s, 1, s);
        item.mat.alpha = 0.95 * (1 - p);
      }
      this.updateSuggestedLabelScale();
    });
  }

  private forEachPlaceableMaterial(
    owner: TransformNode | AbstractMesh,
    visit: (mat: StandardMaterial) => void,
  ): void {
    const meshes: AbstractMesh[] = [];
    if ((owner as AbstractMesh).material) meshes.push(owner as AbstractMesh);
    for (const child of owner.getChildMeshes?.(true) ?? []) meshes.push(child);
    for (const mesh of meshes) {
      if (mesh.material instanceof StandardMaterial) visit(mesh.material);
    }
  }

  private stampSuggestedInstallMeta(
    owner: TransformNode | AbstractMesh,
    pick: SuggestedInstallPick | null,
  ): void {
    const patch = {
      suggestedInstall: !!pick,
      suggestedTxPower: pick?.txPowerDbm ?? null,
      suggestedPick: pick ?? null,
    };
    owner.metadata = { ...(owner.metadata ?? {}), ...patch };
    for (const mesh of owner.getChildMeshes?.(false) ?? []) {
      mesh.metadata = { ...(mesh.metadata ?? {}), ...patch };
    }
  }
}
