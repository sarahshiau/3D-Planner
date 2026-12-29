import { sourceText, type UiText } from '../../../utils/ui-text';
import { Matrix, type AbstractMesh, type Scene, type TransformNode } from '@babylonjs/core';
import type { FieldDomainState, SuggestedInstallPick } from '../../../models/field-domain.model';
import { isAccessPointRow, readProjectStations } from '../../../models/existing-bs-defaults.helper';
import {
  coverageThresholdLabel,
  type DistributionMode,
  type ResultHeatmapData,
} from '../result/result-heatmap-data';
import {
  risDisplayAngles,
  findFieldStationInResult,
  type ObjectInfoItemVm,
} from '../result/result-sidebar-cards';
import { readRelativeMeters, stationGpsLocations } from '../../../utils/api-coordinate.util';
import {
  fieldToScenePosition,
  sceneToFieldPosition,
  type SceneCoord3D,
} from '../../../utils/field-coordinate.util';
import type { GpsAnchor } from '../../../utils/gps-coordinate.util';
import {
  getProtocolHeatmapUe,
  type ComputeEngineMode,
  type ResultProtocolKey,
} from '../../../utils/result-payload.util';
import { sampleHeatmapValueAtUv, sampleHeatmapValueAtWorld } from './gis-heatmap-cursor';
import type { GisHeatmapPresentation } from './gis-heatmap-presentation';

type HeatmapTooltipPatch = {
  visible: boolean;
  screenX?: number;
  screenY?: number;
  tooltipKind?: 'heatmap' | 'bs' | 'antenna' | 'ue' | 'ris';
  radioCoordinates?: ObjectInfoItemVm[];
  ueContentKind?: 'quality' | 'coverage' | 'strength' | 'rate' | null;
  positionX?: number;
  positionY?: number;
  positionZ?: number;
  value?: number;
  unit?: string;
  valueLabel?: string;
  coverageStatus?: string;
  connectionTarget?: string;
  objectName?: string;
  txPower?: number | null;
  txPowerUnit?: string;
  signalQuality?: number | null;
  latency?: number | null;
  risName?: string;
  profileName?: string;
  insHorizontal?: number | null;
  insVertical?: number | null;
};

export type HeatmapTooltipState = Required<HeatmapTooltipPatch>;

export function initialHeatmapTooltip(): HeatmapTooltipState {
  return {
    visible: false,
    screenX: 0,
    screenY: 0,
    tooltipKind: 'heatmap',
    radioCoordinates: [],
    ueContentKind: null,
    positionX: 0,
    positionY: 0,
    positionZ: 0,
    value: 0,
    unit: 'dB',
    valueLabel: '訊號強度',
    coverageStatus: '',
    connectionTarget: '',
    objectName: '',
    txPower: null,
    txPowerUnit: 'dBm',
    signalQuality: null,
    latency: null,
    risName: '',
    profileName: '',
    insHorizontal: null,
    insVertical: null,
  };
}

interface TransmitPowerInput {
  position?: unknown;
  txPower?: unknown;
  params?: { txPower?: unknown };
}
interface HeatmapHoverState {
  engine: ComputeEngineMode;
  active: boolean;
  mode: DistributionMode;
  protocol: ResultProtocolKey;
  coordInputMode: 'relative' | 'gps';
  coverageThreshold: string;
  displayedSlice: number;
  result: unknown;
  input?: {
    ueList?: { position?: unknown }[];
    bsList?: { defaultBs?: TransmitPowerInput[] };
    apList?: { defaultAp?: TransmitPowerInput[] };
  };
  field: FieldDomainState;
  origin: Pick<SceneCoord3D, 'x' | 'z'>;
  gpsAnchor: GpsAnchor | null;
  selection: ResultHeatmapData;
}

export function isGisHeatmapPlaneMesh(mesh: AbstractMesh | null | undefined): boolean {
  return !!mesh && (mesh.name.includes('plotly_heatmap_plane') || mesh.metadata?.type === 'heatmap');
}

function isRadioMesh(mesh: AbstractMesh): boolean {
  const type = mesh.metadata?.type;
  return type === 'antenna' || type === 'antenna_placeable';
}

function isResultObject(mesh: AbstractMesh): boolean {
  if (!mesh.isPickable || !mesh.isEnabled() || isGisHeatmapPlaneMesh(mesh)) return false;
  const type = mesh.metadata?.type;
  const suggested =
    (type === 'antenna_placeable' || type === 'ris_placeable') && mesh.metadata?.suggestedInstall === true;
  return type === 'antenna' || type === 'terminal' || type === 'building' || type === 'obstacle' || suggested;
}

const neighboringPixels = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;

export class GisHeatmapHover {
  private tooltip = initialHeatmapTooltip();

  constructor(
    private readonly presentation: GisHeatmapPresentation,
    private readonly read: () => HeatmapHoverState,
    private readonly resolveOwner: (mesh: AbstractMesh) => TransformNode | null,
    private readonly notify: (state: HeatmapTooltipState) => void,
    private readonly localize: UiText = sourceText,
  ) {}

  private publish(patch: HeatmapTooltipPatch): void {
    const values = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    this.tooltip = { ...this.tooltip, ...values };
    this.notify(this.tooltip);
  }

  hide(): void {
    this.publish({ visible: false });
  }

  reset(): void {
    this.presentation.untrackPointer();
    this.presentation.clearHover();
    this.hide();
  }

  private historyWorld(state: HeatmapHoverState, raw: unknown): SceneCoord3D {
    return fieldToScenePosition(
      readRelativeMeters(raw, state.gpsAnchor) ?? { x: 0, y: 0, z: 0 },
      state.origin,
    );
  }

  private heatmapTooltipCoordsFromWorld(
    state: HeatmapHoverState,
    worldX: number,
    worldZ: number,
    heightY: number,
  ): { positionX: number; positionY: number; positionZ: number } {
    const local = sceneToFieldPosition({ x: worldX, y: heightY, z: worldZ }, state.origin);
    return {
      positionX: Math.round(local.x * 100) / 100,
      positionZ: Math.round(local.y * 100) / 100,
      positionY: Math.round(heightY * 100) / 100,
    };
  }

  private intersectHeatmapPlaneXZ(state: HeatmapHoverState, scene: Scene): { x: number; z: number } | null {
    const meta = this.presentation.hoverMeta;
    const camera = scene.activeCamera;
    if (!meta || !camera) return null;

    const ray = scene.createPickingRay(scene.pointerX, scene.pointerY, Matrix.Identity(), camera);

    const sliceY = meta.sliceY ?? state.displayedSlice;
    const dy = ray.direction.y;
    if (Math.abs(dy) < 1e-8) return null;

    const t = (sliceY - ray.origin.y) / dy;
    if (!Number.isFinite(t) || t < 0) return null;

    const x = ray.origin.x + ray.direction.x * t;
    const z = ray.origin.z + ray.direction.z * t;

    if (x < meta.min.x || x > meta.max.x || z < meta.min.z || z > meta.max.z) {
      return null;
    }

    return { x, z };
  }

  private buildHeatmapTooltipScreenPos(
    state: HeatmapHoverState,
    clientX: number,
    clientY: number,
  ): { x: number; y: number } {
    const offset = 12;
    const reserve = state.coordInputMode === 'gps' ? 420 : 260;
    return {
      x: Math.min(clientX + offset, Math.max(8, window.innerWidth - reserve)),
      y: Math.min(clientY + offset, window.innerHeight - 160),
    };
  }

  private intersectHeatmapPlaneUv(scene: Scene): { u: number; v: number; x: number; z: number } | null {
    const pick = scene.pick(scene.pointerX, scene.pointerY, (mesh) => isGisHeatmapPlaneMesh(mesh));
    if (!pick?.hit || !pick.pickedPoint) return null;
    const uv = pick.getTextureCoordinates?.();
    if (!uv) return null;
    return { u: uv.x, v: uv.y, x: pick.pickedPoint.x, z: pick.pickedPoint.z };
  }

  private pickRadioAtEdge(scene: Scene, radios: AbstractMesh[]): AbstractMesh | null {
    if (!radios.length || !scene.activeCamera) return null;
    // At map scale a thin pole can cover part of a pixel without intersecting its center ray.
    const world = Matrix.Identity();
    for (const [dx, dy] of neighboringPixels) {
      const x = scene.pointerX + dx;
      const y = scene.pointerY + dy;
      const ray = scene.createPickingRay(x, y, world, scene.activeCamera);
      const nearRadio = radios.some((mesh) => {
        if (!isResultObject(mesh)) return false;
        const box = mesh.getBoundingInfo().boundingBox;
        return ray.intersectsBoxMinMax(box.minimumWorld, box.maximumWorld);
      });
      if (!nearRadio) continue;
      const mesh = scene.pick(x, y, isResultObject)?.pickedMesh;
      if (mesh && isRadioMesh(mesh)) return mesh;
    }
    return null;
  }

  private pickSceneObjectForHeatmapTooltip(
    scene: Scene,
    radios: AbstractMesh[],
  ):
    | {
        kind: 'bs' | 'antenna' | 'ue' | 'ris';
        owner: TransformNode | AbstractMesh;
        pickedMesh: AbstractMesh;
      }
    | 'obstacle'
    | null {
    const pickedMesh =
      scene.pick(scene.pointerX, scene.pointerY, isResultObject)?.pickedMesh ??
      this.pickRadioAtEdge(scene, radios);
    if (!pickedMesh) return null;
    if (pickedMesh.metadata?.type === 'obstacle' || pickedMesh.metadata?.type === 'building')
      return 'obstacle';

    const owner = this.resolveOwner(pickedMesh);
    if (!owner) return null;

    const meta = (pickedMesh as any)?.metadata ?? {};
    const type = meta.type;
    if (type === 'terminal') {
      return { kind: 'ue', owner, pickedMesh };
    }
    if (type === 'ris_placeable') {
      return { kind: 'ris', owner, pickedMesh };
    }
    if (type === 'antenna' || type === 'antenna_placeable') {
      const isChildAntenna =
        type === 'antenna' &&
        owner !== pickedMesh &&
        meta.role !== 'pole' &&
        (owner as any)?.metadata?.type === 'antenna';
      return { kind: isChildAntenna ? 'antenna' : 'bs', owner, pickedMesh };
    }
    return null;
  }

  private resolveUeIndexFromSceneOwner(
    state: HeatmapHoverState,
    owner: TransformNode | AbstractMesh,
  ): number {
    const fieldRowId = (owner as any)?.metadata?.fieldRowId;
    const input = state.input;
    const ueList = Array.isArray(input?.ueList) ? input.ueList : [];
    if (!ueList.length) return -1;

    if (fieldRowId) {
      const storeRow = state.field.ueList?.find((r) => r.id === fieldRowId);
      const apiId = storeRow ? Number((storeRow as any)?.seq ?? (storeRow as any)?.apiId) : NaN;
      if (Number.isFinite(apiId)) {
        const idx = ueList.findIndex((u: any) => Number(u?.id ?? u?.ID) === apiId);
        if (idx >= 0) return idx;
      }
    }

    const pos = owner.getAbsolutePosition?.() ?? (owner as any).position;
    if (!pos) return -1;
    let bestIdx = -1;
    let bestDist = Infinity;
    ueList.forEach((ue: any, idx: number) => {
      const world = this.historyWorld(state, ue?.position);
      const dx = world.x - pos.x;
      const dz = world.z - pos.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    return bestDist <= 2 ? bestIdx : -1;
  }

  private readHeatmapUeMetric(
    ueData: Record<string, unknown> | null,
    key: 'sinr' | 'rsrp' | 'snr' | 'rssi' | 'latency',
    index: number,
  ): number | null {
    if (!ueData || index < 0) return null;
    const arr = ueData[key];
    if (!Array.isArray(arr) || index >= arr.length) return null;
    const v = arr[index];
    if (v == null || !Number.isFinite(Number(v))) return null;
    const num = Number(v);
    if ((key === 'sinr' || key === 'snr') && Math.abs(num + 1.889) < 0.01) return null;
    if ((key === 'rsrp' || key === 'rssi') && Math.abs(num + 140) < 0.01) return null;
    return num;
  }

  private readUeSignalQuality(
    state: HeatmapHoverState,
    ueData: Record<string, unknown> | null,
    index: number,
  ): number | null {
    const isWifi = state.protocol === 'Wi-Fi';
    return isWifi
      ? (this.readHeatmapUeMetric(ueData, 'snr', index) ?? this.readHeatmapUeMetric(ueData, 'sinr', index))
      : (this.readHeatmapUeMetric(ueData, 'sinr', index) ?? this.readHeatmapUeMetric(ueData, 'snr', index));
  }

  private readUeSignalStrength(
    state: HeatmapHoverState,
    ueData: Record<string, unknown> | null,
    index: number,
  ): number | null {
    const isWifi = state.protocol === 'Wi-Fi';
    return isWifi
      ? (this.readHeatmapUeMetric(ueData, 'rssi', index) ?? this.readHeatmapUeMetric(ueData, 'rsrp', index))
      : (this.readHeatmapUeMetric(ueData, 'rsrp', index) ?? this.readHeatmapUeMetric(ueData, 'rssi', index));
  }

  private resolveUeConnectionLabel(state: HeatmapHoverState, ueIdx: number): string {
    const isWifi = state.protocol === 'Wi-Fi';
    const out = state.selection.getActiveProtocolOutput(state.result);
    let arr: unknown = null;

    const ueConnection = out?.ueConnection && typeof out.ueConnection === 'object' ? out.ueConnection : null;
    if (ueConnection) {
      arr = isWifi
        ? (ueConnection.connectedApPerUe ?? ueConnection.connectedBsPerUe)
        : (ueConnection.connectedBsPerUe ?? ueConnection.connectedApPerUe);
    }
    if (!Array.isArray(arr) && out?.ueCon && typeof out.ueCon === 'object') {
      arr = out.ueCon.connectedBsPerUe;
    }
    if (!Array.isArray(arr)) {
      const ueData = this.getActiveProtocolHeatmapUe(state);
      arr = isWifi
        ? (ueData?.['connectedAp'] ?? ueData?.['connectedBs'])
        : (ueData?.['connectedBs'] ?? ueData?.['connectedAp']);
    }

    if (!Array.isArray(arr) || ueIdx < 0 || ueIdx >= arr.length) {
      return '未連線';
    }
    const raw = arr[ueIdx];
    if (raw == null || !Number.isFinite(Number(raw))) {
      return '未連線';
    }
    const id = Number(raw);
    return isWifi ? `AP ${id}` : this.localize('基站 {{id}}', { id });
  }

  private resolveUeThroughputMbps(
    state: HeatmapHoverState,
    ueIdx: number,
    direction: 'dl' | 'ul',
  ): number | null {
    if (ueIdx < 0) return null;
    const out = state.selection.getActiveProtocolOutput(state.result);
    const perUe =
      out?.ueThroughput?.perUe && typeof out.ueThroughput.perUe === 'object' ? out.ueThroughput.perUe : null;
    const arr = perUe?.[direction];
    if (!Array.isArray(arr) || ueIdx >= arr.length) return null;
    const v = arr[ueIdx];
    if (v == null || !Number.isFinite(Number(v))) return null;
    return Number(v);
  }

  private resolveBsTxPowerFromOwner(
    state: HeatmapHoverState,
    owner: TransformNode | AbstractMesh,
  ): number | null {
    const suggested = Number((owner as any)?.metadata?.suggestedTxPower);
    if (Number.isFinite(suggested)) return suggested;

    const fieldRowId = (owner as any)?.metadata?.fieldRowId;
    if (fieldRowId) {
      const row =
        state.field.existingBs?.find((r) => r.id === fieldRowId) ??
        state.field.candidateBs?.find((r) => r.id === fieldRowId);
      if (row) {
        const p =
          (row as any)?.txPower ?? (row as any)?.radioConfig?.txPower ?? (row as any)?.params?.txPower;
        const n = Number(p);
        if (Number.isFinite(n)) return n;
      }
    }

    const pos = owner.getAbsolutePosition?.() ?? (owner as any).position;
    const input = state.input;
    if (!pos || !input) return null;

    const lists = [
      ...(Array.isArray(input?.bsList?.defaultBs) ? input.bsList.defaultBs : []),
      ...(Array.isArray(input?.apList?.defaultAp) ? input.apList.defaultAp : []),
    ];
    let best: number | null = null;
    let bestDist = Infinity;
    for (const bs of lists) {
      const world = this.historyWorld(state, bs?.position);
      const dx = world.x - pos.x;
      const dz = world.z - pos.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < bestDist) {
        bestDist = d;
        const p = Number(bs?.params?.txPower ?? bs?.txPower);
        best = Number.isFinite(p) ? p : null;
      }
    }
    return bestDist <= 2 ? best : null;
  }

  private buildObjectHeatmapTooltip(
    state: HeatmapHoverState,
    hit: {
      kind: 'bs' | 'antenna' | 'ue' | 'ris';
      owner: TransformNode | AbstractMesh;
      pickedMesh: AbstractMesh;
    },
    screen: { x: number; y: number },
  ): void {
    const abs =
      hit.owner.getAbsolutePosition?.() ??
      hit.pickedMesh.getAbsolutePosition?.() ??
      (hit.owner as any).position;
    const coords = this.heatmapTooltipCoordsFromWorld(state, abs?.x ?? 0, abs?.z ?? 0, abs?.y ?? 0);

    if (hit.kind === 'ue') {
      const ueIdx = this.resolveUeIndexFromSceneOwner(state, hit.owner);
      const ueData = this.getActiveProtocolHeatmapUe(state);
      const isWifi = state.protocol === 'Wi-Fi';
      const mode = state.mode;
      const latencyMs = this.readHeatmapUeMetric(ueData, 'latency', ueIdx);

      let ueContentKind: 'quality' | 'coverage' | 'strength' | 'rate' = 'quality';
      let valueLabel = isWifi ? '訊號品質(SNR)' : '訊號品質(SINR)';
      let unit = 'dB';
      let metric: number | null = this.readUeSignalQuality(state, ueData, ueIdx);
      let connectionTarget = '';

      if (mode === 'coverage') {
        ueContentKind = 'coverage';
        valueLabel = '連線對象';
        unit = '';
        metric = null;
        connectionTarget = this.resolveUeConnectionLabel(state, ueIdx);
      } else if (mode === 'rsrp') {
        ueContentKind = 'strength';
        valueLabel = isWifi ? '訊號強度(RSSI)' : '訊號強度(RSRP)';
        unit = 'dBm';
        metric = this.readUeSignalStrength(state, ueData, ueIdx);
      } else if (mode === 'ul_rate') {
        ueContentKind = 'rate';
        valueLabel = '上行傳輸速率';
        unit = 'Mbps';
        metric = this.resolveUeThroughputMbps(state, ueIdx, 'ul');
      } else if (mode === 'dl_rate') {
        ueContentKind = 'rate';
        valueLabel = '下行傳輸速率';
        unit = 'Mbps';
        metric = this.resolveUeThroughputMbps(state, ueIdx, 'dl');
      } else {
        // sinr（訊號品質）— 維持現有顯示
        ueContentKind = 'quality';
        valueLabel = isWifi ? '訊號品質(SNR)' : '訊號品質(SINR)';
        unit = 'dB';
        metric = this.readUeSignalQuality(state, ueData, ueIdx);
      }

      this.publish({
        visible: true,
        screenX: screen.x,
        screenY: screen.y,
        tooltipKind: 'ue',
        ueContentKind,
        objectName: this.localize('終端 {{id}}', { id: ueIdx >= 0 ? ueIdx + 1 : '' }).trim(),
        ...coords,
        signalQuality: metric,
        latency: latencyMs,
        unit,
        valueLabel,
        value: metric ?? 0,
        connectionTarget,
        txPower: null,
      });
      return;
    }

    const suggestedPick = (hit.owner as any)?.metadata?.suggestedPick as SuggestedInstallPick | null;
    if (hit.kind === 'ris') {
      const { phi, theta } = risDisplayAngles(suggestedPick);
      this.publish({
        visible: true,
        screenX: screen.x,
        screenY: screen.y,
        tooltipKind: 'ris',
        ueContentKind: null,
        objectName: this.localize('建議 RIS 安裝位置 {{id}}', { id: suggestedPick?.seq ?? '' }).trim(),
        ...coords,
        risName: suggestedPick?.risName ?? '—',
        profileName: suggestedPick?.profileName ?? '—',
        insHorizontal: phi,
        insVertical: theta,
        txPower: null,
        unit: '',
        valueLabel: '',
        value: 0,
        connectionTarget: '',
        signalQuality: null,
        latency: null,
      });
      return;
    }

    const txPower = this.resolveBsTxPowerFromOwner(state, hit.owner);
    const suggested = (hit.owner as any)?.metadata?.suggestedInstall === true;
    const row = state.field.existingBs.find((station) => station.id === hit.owner.metadata?.fieldRowId);
    const accessPoint = row ? isAccessPointRow(row) : state.protocol === 'Wi-Fi';
    const saved = row && findFieldStationInResult(row, readProjectStations(state.input));
    const scenePosition = { x: coords.positionX, y: coords.positionZ, z: coords.positionY };
    const locations = stationGpsLocations(saved ?? row ?? scenePosition, state.gpsAnchor);
    // One antenna model represents all antenna entries mounted on this station.
    const radioCoordinates =
      suggestedPick?.kind === 'das'
        ? [
            {
              label: this.localize('天線 {{id}} 位置', { id: suggestedPick.antennaId }),
              value: stationGpsLocations(scenePosition, state.gpsAnchor).station,
            },
          ]
        : !accessPoint && hit.kind === 'antenna' && locations.antennas.length
          ? locations.antennas.map((value, i) => ({
              label: this.localize('天線 {{id}} 位置', { id: locations.antennaIds[i] }),
              value,
            }))
          : [
              {
                label: this.localize(
                  accessPoint ? 'AP 位置' : hit.kind === 'antenna' ? '天線位置' : '基站位置',
                ),
                value: locations.station,
              },
            ];
    this.publish({
      visible: true,
      screenX: screen.x,
      screenY: screen.y,
      tooltipKind: hit.kind,
      radioCoordinates,
      ueContentKind: null,
      objectName: suggested
        ? (suggestedPick?.title ??
          this.localize('建議基站安裝位置 {{id}}', { id: suggestedPick?.seq ?? '' }).trim())
        : this.localize(accessPoint ? 'AP' : hit.kind === 'antenna' ? '天線' : '基站'),
      ...coords,
      txPower,
      txPowerUnit: 'dBm',
      unit: '',
      valueLabel: '',
      value: 0,
      connectionTarget: '',
      signalQuality: null,
      latency: null,
    });
  }

  track(scene: Scene): void {
    const radios = scene.meshes.filter(isRadioMesh);
    this.presentation.trackPointer(
      scene,
      (pointerInfo) => {
        const state = this.read();
        const meta = this.presentation.hoverMeta;
        const zmat = this.presentation.hoverZ;
        if (!state.active) {
          this.hide();
          return;
        }

        const ev = pointerInfo.event as PointerEvent;
        const screen = this.buildHeatmapTooltipScreenPos(state, ev.clientX, ev.clientY);

        const objectHit = this.pickSceneObjectForHeatmapTooltip(scene, radios);
        if (objectHit === 'obstacle') {
          this.hide();
          return;
        }
        // Ray coverage describes the slice under the pointer. UE associations belong to path loss.
        const rayCoverage = state.engine === 'rayTracing' && state.mode === 'coverage';
        if (objectHit && !(rayCoverage && objectHit.kind === 'ue')) {
          this.buildObjectHeatmapTooltip(state, objectHit, screen);
          return;
        }

        if (!meta || !zmat) {
          this.hide();
          return;
        }
        const planeUv = this.intersectHeatmapPlaneUv(scene);
        const world = planeUv ?? this.intersectHeatmapPlaneXZ(state, scene);
        if (!world) {
          this.hide();
          return;
        }

        const sampleMethod = state.mode === 'coverage' ? 'nearest' : 'bilinear';
        const sample = planeUv
          ? sampleHeatmapValueAtUv(meta, zmat, planeUv.u, planeUv.v, sampleMethod)
          : sampleHeatmapValueAtWorld(meta, zmat, world.x, world.z, sampleMethod);
        if (!sample) {
          this.hide();
          return;
        }

        const { value } = sample;

        let valueLabel = this.getTooltipValueLabelByMode(state, state.mode);
        let coverageStatus = '';
        let connectionTarget = '';
        if (state.mode === 'coverage' && this.presentation.coverageUsesBsId) {
          const bsId = Math.round(value);
          valueLabel = '';
          connectionTarget =
            bsId >= 1
              ? this.localize(state.protocol === 'Wi-Fi' ? 'AP {{id}}' : '基站 {{id}}', { id: bsId })
              : this.localize('未連線');
        } else if (state.mode === 'coverage') {
          const threshold = coverageThresholdLabel(state.coverageThreshold, state.engine, state.protocol);
          coverageStatus = this.localize(value === 1 ? '已覆蓋 ({{value}})' : '未覆蓋 ({{value}})', {
            value: threshold,
          });
        }

        this.publish({
          visible: true,
          screenX: screen.x,
          screenY: screen.y,
          tooltipKind: 'heatmap',
          ueContentKind: null,
          ...this.heatmapTooltipCoordsFromWorld(state, world.x, world.z, meta.sliceY ?? state.displayedSlice),
          value,
          unit: this.presentation.hoverUnit,
          valueLabel,
          coverageStatus,
          connectionTarget,
          objectName: '',
          txPower: null,
          signalQuality: null,
          latency: null,
        });
      },
      () => this.hide(),
    );
  }

  private getTooltipValueLabelByMode(state: HeatmapHoverState, mode: string): string {
    if (mode === 'sinr') {
      if (state.engine === 'rayTracing') return '訊號品質(SINR)';
      return state.protocol === 'Wi-Fi' ? '訊號品質(SNR)' : '訊號品質(SINR)';
    }
    if (mode === 'coverage') return '覆蓋狀態';
    if (mode === 'ul_rate' || mode === 'dl_rate') return '傳輸速率';
    if (mode === 'rsrp') {
      if (state.engine === 'rayTracing') return '訊號強度(RSS)';
      return state.protocol === 'Wi-Fi' ? '訊號強度(RSSI)' : '訊號強度(RSRP)';
    }
    return '訊號強度';
  }

  private getActiveProtocolHeatmapUe(state: HeatmapHoverState): Record<string, unknown> | null {
    const result = state.result;
    if (!result) return null;
    return getProtocolHeatmapUe(result, state.protocol);
  }
}
