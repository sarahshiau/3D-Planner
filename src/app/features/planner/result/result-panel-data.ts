import { installTitle, stationInstalls } from './station-installs';
import { computed, type Signal } from '@angular/core';
import { sourceText, type UiText } from '../../../utils/ui-text';
import {
  asFiniteNumber,
  buildBsObjectRowVm,
  buildRisObjectRowVm,
  buildTerminalObjectRowVm,
  findFieldStationInResult,
  pickNumericId,
  safeText,
  type BsObjectRowVm,
  type ObjectInfoItemVm,
  type RisObjectRowVm,
  type TerminalObjectRowVm,
} from 'src/app/features/planner/result/result-sidebar-cards';
import { readStatsChartSource } from 'src/app/features/planner/result/result-sidebar-charts';
import { resolveResultPathlossModel, type ResultPathlossModel } from './result-sidebar-catalog';
import type { ResultApiResponse, ResultMvpData } from 'src/app/services/result-data.service';
import type { RisApi } from 'src/app/models/ris.model';
import { ResultPanelVm } from './result-panel.model';
import { buildResultPanelVm } from './result-panel.builder';
import { risDisplayAngles } from './result-sidebar-cards';
import { readRisInstallationAngles } from '../../../utils/api-coordinate.util';
import type { FieldDomainState } from '../../../models/field-domain.model';
import type { RisProfileDto } from '../../../services/ris.service';
import { readPanelResult, readSettingInput } from './result-panel-input';
import { risProfileCacheKey } from './result-sidebar-catalog';
import type { ResultPanelSelection } from './result-panel-input';
import type {
  ObservationAreaCountsVm,
  SubfieldAnalysisSliceVm,
  SubfieldAnalysisVm,
} from 'src/app/features/planner/result/subfield-analysis.vm';
import { buildSubfieldAnalysisVms } from 'src/app/features/planner/result/subfield-analysis.builder';
import { getProtocolHeatmapUe, type ResultProtocolKey } from 'src/app/utils/result-payload.util';
import {
  fieldSizeFromGpsBounds,
  formatSiteCoordinate,
  stationGpsLocations,
} from 'src/app/utils/api-coordinate.util';
import { isAccessPointRow, readProjectStations } from 'src/app/models/existing-bs-defaults.helper';
import { gpsAnchorFromSettings } from 'src/app/utils/gps-coordinate.util';
import {
  buildRayCfrChartOption,
  buildRayChannelChartVm,
  buildRayCirChartOption,
  buildRayPathRows,
  type RayChartTheme,
  type RayPathRowVm,
} from 'src/app/features/planner/result/ray-tracing-analysis.util';
import {
  buildObservationAreaCounts,
  finalizeSubfieldAnalysisVm,
  formatObservationAreaCountsLine,
  observationBadgeModifierClass,
  observationCardModifierClass,
  observationCardStatusLabel,
  observationPerCardEmptyHint,
  resolveObservationAreaSectionHint,
} from 'src/app/features/planner/result/observation-area-status.helper';

type BsRowType = 'default' | 'candidate';

type AnalysisInfoItem = {
  label: string;
  value: string;
};

type AnalysisCardVm = {
  title: string;
  accent: boolean;
  items: AnalysisInfoItem[];
};

type SubfieldObservationCardVm = {
  title: string;
  status: SubfieldAnalysisVm['status'];
  statusLabel: string;
  cardClass: string;
  badgeClass: string;
  /** Phase 4-4: subtle line when card has no metrics (not an error). */
  emptyHint: string | null;
  items: AnalysisInfoItem[];
};

type BsAnalysisCardVm = {
  title: string;
  accent: boolean;
  items: { label: string; value: string }[];
};

type BsTptRowVm = {
  siteLabel: string;
  bsName?: string | null;
  name?: string | null;
  ueCount: number;
  totalDl: string;
  totalUl: string;
  avgDl: string;
  avgUl: string;
};

type BsObjectSummaryVm = {
  title: string;
  items: ObjectInfoItemVm[];
};

type RisObjectSummaryVm = {
  title: string;
  items: ObjectInfoItemVm[];
};

type TerminalObjectSummaryVm = {
  title: string;
  items: ObjectInfoItemVm[];
};

type SettingInfoItemVm = {
  label: string;
  value: string;
  multiline?: boolean;
};

type SettingSummaryVm = {
  title: string;
  items: SettingInfoItemVm[];
};

type SettingPathLossEntryVm = {
  protocolLabel: string;
  modelName: string;
  distanceTerm: string;
  floorTerm: string;
};

type SettingPathLossSectionVm = {
  title: string;
  entries: SettingPathLossEntryVm[];
};

type SettingBsApVm = {
  title: string;
  items: SettingInfoItemVm[];
};

type SettingPlanningGoalVm = {
  title: string;
  status: 'passed' | 'failed' | 'unknown';
  statusText: string;
  condition: string;
  result: string;
};

interface ResultPanelReferences {
  preview: Signal<ResultMvpData | null>;
  fieldDomainState: Signal<FieldDomainState>;
  pathLossModelList: Signal<ResultPathlossModel[]>;
  risProfileByKey: Signal<Record<string, RisProfileDto>>;
  getRisModelForId(id: number): RisApi | null;
}

export class ResultPanelData {
  constructor(
    private readonly source: ResultPanelReferences,
    private readonly selection: () => ResultPanelSelection,
    private readonly readResult: () => ResultApiResponse | null,
    private readonly localize: UiText = sourceText,
  ) {}

  readonly rayPathRows = computed<RayPathRowVm[]>(() => buildRayPathRows(this.selection().rayTracingOutput));

  readonly isSimulationModeEffective = computed(() => {
    const fromExecutionMode = this.selection().executionMode === 'simulation';
    const fromResultInput = (this.readResult() as any)?.input?.isSimulation === true;
    return fromExecutionMode || fromResultInput;
  });

  get sortedBsAnalysisRows() {
    return this.sortBsTptRows(this.bsTptList());
  }

  readonly objectRawResult = computed<Record<string, any> | null>(() => this.readResult());

  readonly objectInput = computed<any>(() => {
    const raw = this.objectRawResult();
    return raw?.input ?? null;
  });

  private readonly panelResult = computed(() => readPanelResult(this.readResult(), this.selection()));
  private readonly protocolOutput = computed(() => this.panelResult().protocolOutput);

  private readonly stations = computed(() => readProjectStations(this.objectInput()));
  readonly objectInputDefaultBs = computed(() => this.stations().defaultBs);

  readonly objectInputDefaultAp = computed<any[]>(() => {
    return this.selection().network === '5G' ? [] : this.stations().defaultAp;
  });

  readonly objectInputBsByProtocol = computed<any[]>(() => {
    return this.selection().protocol === 'Wi-Fi' ? this.objectInputDefaultAp() : this.objectInputDefaultBs();
  });

  readonly objectChosenDefaultBs = computed<any[]>(() => {
    const out = this.protocolOutput();
    if (this.selection().protocol === 'Wi-Fi') {
      return out?.chosenApList?.defaultAp ?? out?.chosenBsList?.defaultBs ?? [];
    }
    return out?.chosenBsList?.defaultBs ?? [];
  });

  readonly objectChosenCandidateBs = computed<any[]>(() => {
    const out = this.protocolOutput();
    if (this.selection().protocol === 'Wi-Fi') {
      return (
        out?.chosenApList?.plannedAp ?? out?.chosenApList?.candidateAp ?? out?.chosenBsList?.candidateBs ?? []
      );
    }
    const rows = this.source.fieldDomainState()?.candidateBs ?? [];
    return stationInstalls(out?.chosenBsList).map((install) => {
      const { station, stationId, antennas, kind } = install;
      const candidateId = antennas[0]?.candidateId ?? station.candidateId;
      const candidate = rows.find((row) => (row.candidateId ?? row.seq) === candidateId);
      return {
        ...station,
        id: stationId,
        seq: stationId,
        rowId: candidate?.id ?? (candidateId == null ? undefined : 'candidate-' + candidateId),
        installKind: kind,
        antenna: antennas,
        title: installTitle(install, this.localize),
      };
    });
  });

  readonly objectInputDefaultRis = computed<any[]>(() => {
    return this.objectInput()?.risList?.defaultRis ?? [];
  });

  readonly objectChosenDefaultRis = computed<any[]>(() => {
    return this.protocolOutput()?.chosenRisList?.defaultRis ?? [];
  });

  readonly objectChosenCandidateRis = computed<any[]>(() => {
    const chosen = this.protocolOutput()?.chosenRisList;
    return chosen?.plannedRis ?? chosen?.candidateRis ?? [];
  });

  readonly objectInputCandidateRis = computed<any[]>(() => {
    return this.objectInput()?.risList?.candidateRis ?? [];
  });

  readonly objectExistingTerminalRawRows = computed<any[]>(() => {
    const input = this.objectInput();
    const ueList = Array.isArray(input?.ueList) ? input.ueList : [];
    if (ueList.length) {
      return ueList.map((ue: any, index: number) => ({
        id: pickNumericId(ue, index),
        title: this.localize('終端 {{id}}', { id: pickNumericId(ue, index) }),
        coordinate: ue?.position,
        signalQuality: null,
        signalStrength: null,
      }));
    }

    const parsed = this.parsePipeCoordinateText(input?.ueCoordinate);
    if (!parsed.length) return [];

    return parsed.map((p) => ({
      id: p.id,
      title: this.localize('終端 {{id}}', { id: p.id }),
      coordinate: p.coordinate,
      signalQuality: null,
      signalStrength: null,
    }));
  });

  readonly objectSuggestTerminalRawRows = computed<any[]>(() => {
    return [];
  });

  private resolveRisLibId(row: any): number | null {
    return asFiniteNumber(row?.modelId ?? row?.libRisId ?? row?.risId ?? row?.risID);
  }

  get resultOutput() {
    return this.panelResult().output;
  }

  private get fieldAnalysisApiSource(): any {
    const out = this.resultOutput;
    if (!out?.fieldStatistics && !out?.subfieldStatistics) return null;
    return out;
  }

  private get bsAnalysisApiSource(): any {
    return this.resultOutput ?? null;
  }

  private get ueAnalysisApiSource(): any {
    return this.resultOutput ?? null;
  }

  private formatPct(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return `${value.toFixed(2)}%`;
  }

  private formatDb(value: number | null | undefined, unit: string): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return `${Number(value).toFixed(2)} ${unit}`;
  }

  private formatMbps(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return `${Number(value).toFixed(2)} Mbps`;
  }

  private formatMeters(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return this.localize('{{value}} 公尺', { value: Number(value).toFixed(2) });
  }

  private formatLatencyMs(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    return `${Number(value).toFixed(2)} ms`;
  }

  private enrichRisRowForDisplay(row: any): any {
    const risId = this.resolveRisLibId(row);
    const profileId = asFiniteNumber(row?.profileId ?? row?.profileID);
    const model = risId != null ? this.source.getRisModelForId(risId) : null;
    const profileKey = risId != null && profileId != null ? risProfileCacheKey(risId, profileId) : null;
    const profile = profileKey ? this.source.risProfileByKey()[profileKey] : null;

    return {
      ...(row ?? {}),
      ...(row?.angle?.phiDeg != null && readRisInstallationAngles(row)),
      ...(model ? { ris: model } : {}),
      ...(profile ? { profile } : {}),
    };
  }

  private resolveRisProfileSpec(row: any): any | null {
    if (row?.profile && typeof row.profile === 'object') return row.profile;
    const risId = asFiniteNumber(row?.modelId ?? row?.libRisId ?? row?.risId ?? row?.risID ?? row?.id);
    const profileId = asFiniteNumber(row?.profileId ?? row?.profileID);
    if (risId === null || profileId === null) return null;
    return this.source.risProfileByKey()[risProfileCacheKey(risId, profileId)] ?? null;
  }

  private buildUePerformanceItems(
    row: any,
    protocol: ResultProtocolKey,
    includeFloorLabel = true,
  ): AnalysisInfoItem[] {
    const quality =
      protocol === 'Wi-Fi' ? (row?.averageSnr ?? row?.averageSinr) : (row?.averageSinr ?? row?.averageSnr);
    const strength =
      protocol === 'Wi-Fi' ? (row?.averageRssi ?? row?.averageRsrp) : (row?.averageRsrp ?? row?.averageRssi);

    const items: AnalysisInfoItem[] = [];
    if (includeFloorLabel) {
      items.push({
        label: '樓層',
        value: safeText(row?.floorName ?? row?.floorId),
      });
    }
    items.push(
      {
        label: '行動終端覆蓋率',
        value: this.formatPct(asFiniteNumber(row?.coverage)),
      },
      {
        label: '行動終端平均訊號品質',
        value: this.formatDb(asFiniteNumber(quality), 'dB'),
      },
      {
        label: '行動終端平均訊號強度',
        value: this.formatDb(asFiniteNumber(strength), 'dBm'),
      },
      {
        label: '行動終端平均延遲',
        value: this.formatLatencyMs(asFiniteNumber(row?.avgLatency)),
      },
    );
    return items;
  }

  private readonly planningResult = computed<ResultPanelVm>(() => {
    const { planningSnapshot, analysisSubfields } = this.selection();
    const { output, evaluationFunc } = this.panelResult();
    return buildResultPanelVm(
      {
        evaluationFunc,
        output,
        snapshot: this.objectInput()?.algorithm?.enabled && evaluationFunc ? null : planningSnapshot,
        observations: this.source.fieldDomainState()?.observes ?? [],
        subfields: analysisSubfields,
      },
      this.localize,
    );
  });

  get resultPanelVm(): ResultPanelVm {
    return this.planningResult();
  }

  readonly settingInput = computed(() => readSettingInput(this.readResult()));

  private parseZValueText(value: unknown): string {
    if (value === null || value === undefined) return '—';

    // number
    if (typeof value === 'number') {
      return Number.isFinite(value) ? this.localize('{{value}} 公尺', { value }) : '—';
    }

    // array (v2: map.height[*].sliceHeight: number[])
    if (Array.isArray(value)) {
      const first = value.map((v) => asFiniteNumber(v)).find((n) => n !== null);
      return first === undefined || first === null ? '—' : this.localize('{{value}} 公尺', { value: first });
    }

    // string (legacy or v2 may still stringify)
    if (typeof value === 'string') {
      const normalized = value.trim();
      if (!normalized) return '—';

      try {
        const parsed = JSON.parse(normalized);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const first = asFiniteNumber(parsed[0]);
          return first === null ? '—' : this.localize('{{value}} 公尺', { value: first });
        }
        if (typeof parsed === 'number' && Number.isFinite(parsed)) {
          return this.localize('{{value}} 公尺', { value: parsed });
        }
      } catch {
        // ignore parse error, fallback below
      }

      const cleaned = normalized.replace(/^\[/, '').replace(/\]$/, '').trim();
      const first = cleaned
        .split(',')
        .map((v) => v.trim())
        .find(Boolean);
      const num = asFiniteNumber(first);
      return num === null ? '—' : this.localize('{{value}} 公尺', { value: num });
    }

    return '—';
  }

  private formatResolutionText(resolution: unknown): string {
    const r = asFiniteNumber(resolution);
    if (r === null) return '—';
    return this.localize('{{length}} x {{width}} (公尺)', { length: r, width: r });
  }

  private formatSignedTerm(value: unknown): string {
    const n = asFiniteNumber(value);
    if (n === null) return '—';
    return n >= 0 ? `${n}` : `(${n})`;
  }

  private formatPathLossTerms(
    model:
      | {
          distancePowerLoss?: unknown;
          floorPenetrationLoss?: unknown;
          fieldLoss?: unknown;
        }
      | null
      | undefined,
  ): { distanceTerm: string; floorTerm: string } {
    const dpl = asFiniteNumber(model?.distancePowerLoss);
    const fl = asFiniteNumber(model?.floorPenetrationLoss ?? model?.fieldLoss);
    return {
      distanceTerm: dpl === null ? 'N' : this.formatSignedTerm(dpl),
      floorTerm: fl === null ? 'Lf' : this.formatSignedTerm(fl),
    };
  }

  private formatSliceHeightDisplay(input: any, map: any): string {
    const floors = Array.isArray(map?.floorInfo) ? map.floorInfo : [];
    const heightRows = Array.isArray(map?.height) ? map.height : [];

    if (floors.length > 0) {
      const lines: string[] = [];
      for (const floor of floors) {
        const floorObj = floor as Record<string, unknown>;
        const floorId = asFiniteNumber(floorObj['floorId']) ?? 1;
        const floorHeight = asFiniteNumber(floorObj['floorHeight']);
        const floorName = String(floorObj['floorName'] ?? '').trim();
        const floorLabel =
          floorHeight !== null
            ? this.localize('樓層{{id}}{{name}} ({{height}} 公尺)', {
                id: floorId,
                name: floorName ? ` (${floorName})` : '',
                height: floorHeight,
              })
            : this.localize('樓層{{id}}{{name}}', { id: floorId, name: floorName ? ` (${floorName})` : '' });

        const heightRow = heightRows.find((row: any) => Number(row?.floorId) === floorId) ?? heightRows[0];
        const slices = Array.isArray(heightRow?.sliceHeight) ? heightRow.sliceHeight : [];

        if (slices.length === 0) {
          lines.push(floorLabel);
          continue;
        }

        for (const slice of slices) {
          const sliceNum = asFiniteNumber(slice);
          lines.push(
            sliceNum === null
              ? floorLabel
              : this.localize('{{floor}}\n{{height}} 公尺', { floor: floorLabel, height: sliceNum }),
          );
        }
      }

      if (lines.length > 0) {
        return lines.join('\n');
      }
    }

    return this.parseZValueText(input?.zValue ?? heightRows?.[0]?.sliceHeight ?? null);
  }

  private formatWifiBandText(input: any): string {
    const direct = input?.wifiBand ?? input?.field?.wifiBand;
    if (direct != null && String(direct).trim()) {
      return String(direct).trim();
    }

    const ap = input?.apList?.defaultAp?.[0];
    const freq = asFiniteNumber(ap?.params?.frequency);
    if (freq !== null) {
      if (freq >= 5000) return '5GHz';
      if (freq >= 2400 && freq < 3000) return '2.4GHz';
    }

    const wifiProtocol = ap?.params?.wifiProtocol;
    if (wifiProtocol != null && String(wifiProtocol).trim()) {
      return String(wifiProtocol).trim();
    }

    return '—';
  }

  private resolveSettingDuplex(input: any): { isTdd?: boolean; isFdd?: boolean } | null {
    if (input?.algorithm?.bs?.setting?.duplex) return input.algorithm.bs.setting.duplex;
    const defaultBs = input?.bsList?.defaultBs;
    if (Array.isArray(defaultBs)) {
      for (const bs of defaultBs) {
        const duplex = bs?.params?.duplex;
        if (duplex && (duplex.isTdd != null || duplex.isFdd != null)) {
          return duplex;
        }
      }
    }
    return input?.bsSetting?.duplex ?? null;
  }

  private formatDuplexText(input: any): string {
    const duplex = this.resolveSettingDuplex(input);
    if (duplex?.isTdd) return 'TDD';
    if (duplex?.isFdd) return 'FDD';
    const legacy = String(input?.duplex ?? '').trim();
    if (!legacy) return '—';
    return legacy.toUpperCase();
  }

  private protocolFlags(protocolText: string): { has5g: boolean; hasWifi: boolean } {
    const normalized = String(protocolText ?? '').toLowerCase();
    const hasWifi = normalized.includes('wi-fi') || normalized.includes('wifi');
    const has5g = normalized.includes('5g') || (!hasWifi && normalized.length > 0);
    return { has5g, hasWifi };
  }

  readonly settingSummaryVm = computed<SettingSummaryVm>(() => {
    const input = this.settingInput();
    const map = input?.map && typeof input?.map === 'object' ? (input.map as any) : null;

    // v2: map.length / map.width / map.resolution / map.height[*].sliceHeight
    // legacy: input.width / input.height / input.resolution / input.zValue
    const boundsSize = fieldSizeFromGpsBounds(map?.gpsBounds ?? input?.gpsBounds);
    const preview = input ? null : this.source.preview?.()?.meta;
    const previewSize = preview?.siteSizeM;
    const lengthM =
      asFiniteNumber(map?.length) ??
      asFiniteNumber(input?.width) ??
      boundsSize?.length ??
      previewSize?.length;
    const widthM =
      asFiniteNumber(map?.width) ?? asFiniteNumber(input?.height) ?? boundsSize?.width ?? previewSize?.width;
    const meters = (value: number | undefined) =>
      value == null ? '—' : this.localize('{{value}} 公尺', { value: Number(value.toFixed(2)) });

    const maxConnections =
      asFiniteNumber(input?.algorithm?.bs?.setting?.maxConnections) ??
      asFiniteNumber(input?.maxConnectionNum) ??
      asFiniteNumber(input?.algorithm?.maxConnectionNum) ??
      asFiniteNumber(input?.algorithm?.maxUePerTx) ??
      asFiniteNumber(input?.maxUePerTx);

    const resolution = asFiniteNumber(input?.resolution) ?? asFiniteNumber(map?.resolution) ?? null;

    return {
      title: '場域設定資訊',
      items: [
        { label: '專案名稱', value: safeText(input?.taskName ?? preview?.projectName) },
        { label: '建立時間', value: safeText(input?.createTime ?? preview?.createdAt) },
        {
          label: '場域尺寸',
          value: this.localize('長 {{length}} × 寬 {{width}}', {
            length: meters(lengthM),
            width: meters(widthM),
          }),
        },
        {
          label: '切面高度',
          value: this.formatSliceHeightDisplay(input, map),
          multiline: true,
        },
        {
          label: '每個發射源服務行動終端數量上限',
          value: this.formatCount(maxConnections, this.localize('台')),
        },
        {
          label: '熱點圖網格大小',
          value: this.formatResolutionText(resolution),
        },
      ],
    };
  });

  readonly settingPathLossSectionVm = computed<SettingPathLossSectionVm>(() => {
    const input = this.settingInput();
    const defaultPathLossModel = input?.field?.defaultPathLossModel;
    const legacyModelId = asFiniteNumber(input?.pathLossModelId);

    const resolveEntry = (protocolLabel: string, key: '5g' | 'wifi'): SettingPathLossEntryVm | null => {
      const modelId =
        key === '5g'
          ? (asFiniteNumber(defaultPathLossModel?.[key]) ?? legacyModelId)
          : asFiniteNumber(defaultPathLossModel?.[key]);
      if (modelId === null || modelId <= 0) return null;

      const ref = resolveResultPathlossModel(this.source.pathLossModelList(), modelId);
      const terms = this.formatPathLossTerms(ref);
      return {
        protocolLabel,
        modelName: ref?.name ? String(ref.name) : this.localize('模型 ID：{{id}}', { id: modelId }),
        distanceTerm: terms.distanceTerm,
        floorTerm: terms.floorTerm,
      };
    };

    const entries = [resolveEntry('5G', '5g'), resolveEntry('Wi-Fi', 'wifi')].filter(
      (entry): entry is SettingPathLossEntryVm => entry != null,
    );

    return {
      title: '場域內無線訊號衰減模型',
      entries,
    };
  });

  readonly settingBsApVm = computed<SettingBsApVm>(() => {
    const preview = this.source.preview?.();
    if (preview?.meta.previewOnly) {
      const { networkType, existingCount, installableCount } = preview.bsSubmission;
      return {
        title: '5G 基站資訊（本機預覽）',
        items: [
          { label: '網路種類', value: networkType.replace('WiFi', 'Wi-Fi') },
          {
            label: '5G 基站',
            value:
              existingCount === 1
                ? this.localize('共1台')
                : this.localize('共{{count}}台', { count: existingCount }),
          },
          {
            label: '候選基站',
            value:
              installableCount === 1
                ? this.localize('共1處')
                : this.localize('共{{count}}處', { count: installableCount }),
          },
        ],
      };
    }
    const input = this.settingInput();
    const map = input?.map && typeof input.map === 'object' ? input.map : null;
    const protocolText =
      this.selection().network === '5G' ? '5G' : safeText(map?.protocol ?? input?.mapProtocol);
    const { has5g, hasWifi } =
      this.selection().network === '5G' ? { has5g: true, hasWifi: false } : this.protocolFlags(protocolText);

    const bsCount = this.objectInputDefaultBs().length;
    const apCount = this.objectInputDefaultAp().length;

    const lteBand = input?.lteBand ?? input?.bsList?.defaultBs?.[0]?.params?.band ?? null;

    const planning = !this.isSimulationModeEffective();
    const candidateCount =
      input?.bsList?.candidateBs?.position?.length ??
      this.source.fieldDomainState()?.candidateBs?.length ??
      (Array.isArray(input?.bsList?.candidateBs) ? input.bsList.candidateBs.length : 0);
    const existingCount =
      this.source
        .fieldDomainState()
        ?.existingBs?.filter((row) => this.selection().network !== '5G' || !isAccessPointRow(row)).length ||
      bsCount;
    const items: SettingInfoItemVm[] = [{ label: '網路種類', value: protocolText }];

    if (has5g) {
      items.push({
        label: planning && !hasWifi ? '頻段' : '5G頻段',
        value: safeText(lteBand),
      });
      items.push({
        label: planning && !hasWifi ? '雙工方式' : '5G雙工方式',
        value: this.formatDuplexText(input),
      });
    }
    if (hasWifi) {
      items.push({ label: 'Wi-Fi頻段', value: this.formatWifiBandText(input) });
    }

    if (planning) {
      items.push(
        { label: '可安裝無線基站位置', value: this.localize('共{{count}}處', { count: candidateCount }) },
        { label: '既有基站', value: this.localize('共{{count}}台', { count: existingCount }) },
        { label: '發射功率範圍', value: this.resolveTxPowerRangeText(input) },
      );
      if (hasWifi) {
        items.push({ label: 'AP', value: this.localize('共{{count}}台', { count: apCount }) });
      }
    } else {
      if (has5g) items.push({ label: '基站', value: this.localize('共{{count}}台', { count: bsCount }) });
      if (hasWifi)
        items.push({ label: '無線基地台（AP）', value: this.localize('共{{count}}台', { count: apCount }) });
    }

    return {
      title: hasWifi ? (has5g ? '基站與無線基地台資訊' : 'AP 資訊') : '基站資訊',
      items,
    };
  });

  readonly settingPlanningGoals = computed<SettingPlanningGoalVm[]>(() => {
    if (this.isSimulationModeEffective()) return [];
    return this.resultPanelVm.groups.flatMap((group) =>
      group.cards.map((card) => ({
        title: group.title,
        status: card.status,
        statusText: card.statusText,
        condition: card.targetText,
        result: card.resultText,
      })),
    );
  });

  private resolveTxPowerRangeText(input: any): string {
    const setting = input?.algorithm?.bs?.setting;
    if (Array.isArray(setting?.txPowerRange)) {
      const [min, max] = setting.txPowerRange;
      return this.formatRange(min, max, setting.powerUnit === 'watt' ? 'W' : 'dBm');
    }
    const legacyRange = input?.bsSetting?.txPowerRange;
    if (Array.isArray(legacyRange)) return this.formatRange(legacyRange[0], legacyRange[1], 'dBm');
    if (input?.powerMinRange != null || input?.powerMaxRange != null) {
      return this.formatRange(input.powerMinRange, input.powerMaxRange, 'dBm');
    }
    // A current result may omit the range. An editor draft can belong to another run.
    if (input?.algorithm?.enabled != null) return '—';
    const snapshot = this.selection().planningSnapshot;
    const radio = snapshot?.duplexMode === 'FDD' ? snapshot?.fddConfig : snapshot?.tddConfig;
    return this.formatRange(radio?.txPowerMin, radio?.txPowerMax, radio?.txPowerUnit === 'mW' ? 'mW' : 'dBm');
  }

  buildRayChannelChartOptions(theme: RayChartTheme): {
    cir: Record<string, unknown> | null;
    cfr: Record<string, unknown> | null;
  } {
    const rt = this.selection().rayTracingOutput;
    const channel =
      rt?.['channel'] && typeof rt['channel'] === 'object'
        ? (rt['channel'] as Record<string, unknown>)
        : null;

    const cirVm = buildRayChannelChartVm(
      channel?.['cir'],
      this.localize('時域延遲響應 (CIR)'),
      'Delay (ns)',
      'Power (dB)',
    );
    const cfrVm = buildRayChannelChartVm(
      channel?.['cfr'],
      this.localize('頻域頻率響應 (CFR)'),
      'Frequency (MHz)',
      'Magnitude (dB)',
    );

    return {
      cir: cirVm ? buildRayCirChartOption(cirVm, theme) : null,
      cfr: cfrVm ? buildRayCfrChartOption(cfrVm, theme) : null,
    };
  }

  formatRayDelayNs(delayNs: number): string {
    if (!Number.isFinite(delayNs)) return '—';
    if (delayNs >= 1000) return `${(delayNs / 1000).toFixed(2)} μs`;
    return `${delayNs.toFixed(2)} ns`;
  }

  private upperText(value: unknown): string {
    if (typeof value === 'string') return value.toUpperCase();
    return safeText(value);
  }

  private formatCount(value: unknown, unit: string): string {
    const count = asFiniteNumber(value);
    return count !== null ? `${count} ${unit}` : '—';
  }

  private formatRange(min: unknown, max: unknown, unit: string): string {
    const minVal = asFiniteNumber(min);
    const maxVal = asFiniteNumber(max);
    if (minVal === null || maxVal === null) return '—';
    return `${minVal}～${maxVal} ${unit}`;
  }

  private parsePipeCoordinateText(text: unknown): Array<{
    id: number;
    coordinate: [number, number, number] | null;
  }> {
    if (text === null || text === undefined) return [];
    const s = String(text).trim();
    if (!s) return [];
    const parts = s
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    const out: Array<{ id: number; coordinate: [number, number, number] | null }> = [];
    let segmentIndex = 0;
    for (const part of parts) {
      segmentIndex++;
      const m = part.match(/^\[\s*([^\]]*?)\s*\]$/);
      if (!m) continue;
      const nums = m[1]
        .split(',')
        .map((x) => asFiniteNumber(x.trim()))
        .filter((n): n is number => n !== null);
      if (nums.length >= 3) {
        out.push({
          id: segmentIndex,
          coordinate: [nums[0], nums[1], nums[2]],
        });
      } else {
        out.push({ id: segmentIndex, coordinate: null });
      }
    }
    return out;
  }

  private findInputDefaultRisByRisId(id: number): any {
    if (id == null || !Number.isFinite(id)) return null;
    return (
      this.objectInputDefaultRis().find((ris: any) => {
        const r1 = asFiniteNumber(ris?.risID ?? ris?.risId);
        const r2 = asFiniteNumber(ris?.id);
        const r3 = asFiniteNumber(ris?.ID);
        return r1 === id || r2 === id || r3 === id;
      }) ?? null
    );
  }

  private findInputCandidateRisByRisId(id: number): any {
    if (id == null || !Number.isFinite(id)) return null;
    return (
      this.objectInputCandidateRis().find((ris: any) => {
        const r1 = asFiniteNumber(ris?.risID ?? ris?.risId);
        const r2 = asFiniteNumber(ris?.id);
        const r3 = asFiniteNumber(ris?.ID);
        return r1 === id || r2 === id || r3 === id;
      }) ?? null
    );
  }

  private mergeRisDisplaySource(primary: any, fallback: any): any {
    const a = primary && typeof primary === 'object' ? primary : {};
    const b = fallback && typeof fallback === 'object' ? fallback : {};
    const merged: any = { ...b, ...a };
    for (const key of ['profile', 'params', 'ris', 'meta', 'detail', 'spec'] as const) {
      const pb = b[key];
      const pa = a[key];
      if (
        pb &&
        pa &&
        typeof pb === 'object' &&
        typeof pa === 'object' &&
        !Array.isArray(pb) &&
        !Array.isArray(pa)
      ) {
        merged[key] = { ...pb, ...pa };
      } else if (pa) {
        merged[key] = pa;
      } else if (pb) {
        merged[key] = pb;
      }
    }
    return merged;
  }

  private formatRisLocation(row: any): string {
    return formatSiteCoordinate(
      row,
      'relative',
      gpsAnchorFromSettings(this.selection()),
      true,
      this.localize,
    );
  }

  private resolveRisId(row: any): number | null {
    if (!row || typeof row !== 'object') return null;
    for (const key of ['risId', 'risID', 'id', 'ID'] as const) {
      const n = asFiniteNumber(row[key]);
      if (n !== null) return Math.trunc(n);
    }
    return null;
  }

  private buildBsObjectRowVm(row: any, type: BsRowType): BsObjectRowVm | null {
    if (!row || (this.selection().network === '5G' && isAccessPointRow(row))) return null;
    const saved = type === 'default' ? findFieldStationInResult(row, this.stations()) : null;
    const locations = stationGpsLocations(
      saved ?? row,
      gpsAnchorFromSettings(this.selection()),
      this.localize,
    );
    return buildBsObjectRowVm(row, type, {
      protocol: this.selection().protocol,
      input: this.objectInput(),
      inputRows: this.objectInputBsByProtocol(),
      location: () => locations.station,
      antennaLocations: locations.antennas,
      antennaIds: locations.antennaIds,
      localize: this.localize,
    });
  }

  private buildRisObjectRowVm(
    row: any,
    type: RisObjectRowVm['type'],
    rowIndex?: number,
  ): RisObjectRowVm | null {
    if (!row) return null;
    return buildRisObjectRowVm(
      row,
      type,
      rowIndex,
      this.formatRisLocation(row),
      this.resolveRisProfileSpec(row),
    );
  }

  readonly bsSummaryVm = computed<BsObjectSummaryVm>(() => {
    const input = this.objectInput();

    return {
      title: '基站資訊-規劃模式',
      items: [
        { label: '網路種類', value: safeText(input?.mapProtocol) },
        { label: '頻段', value: safeText(input?.lteBand) },
        { label: '雙工方式', value: this.upperText(input?.duplex) },
        { label: '可安裝無線基站位置', value: this.formatCount(input?.availableNewBsNumber, '處') },
        { label: '既有基站', value: this.formatCount(this.objectInputDefaultBs().length, '台') },
        { label: '發射功率範圍', value: this.resolveTxPowerRangeText(input) },
      ],
    };
  });

  readonly existingBsObjectRows = computed<BsObjectRowVm[]>(() => {
    const preview = this.source.preview?.();
    if (preview?.meta.previewOnly) {
      return preview.existingComponents.bs.map((row) => ({
        id: row.seq ?? 0,
        rowId: row.id,
        type: 'default' as const,
        title: this.localize('基站 {{id}}', { id: row.seq ?? '—' }),
        items: [{ label: '基站位置', value: row.locations?.station ?? '—' }],
      }));
    }
    if (this.isSimulationModeEffective() && this.objectInput()) {
      return this.objectInputBsByProtocol()
        .map((row) => this.buildBsObjectRowVm(row, 'default'))
        .filter((row): row is BsObjectRowVm => !!row)
        .sort((a, b) => a.id - b.id);
    }

    const storeRows = this.source.fieldDomainState()?.existingBs ?? [];
    return storeRows
      .filter((row) => isAccessPointRow(row) === (this.selection().protocol === 'Wi-Fi'))
      .map((row) => this.buildBsObjectRowVm(row, 'default'))
      .filter((row): row is BsObjectRowVm => !!row)
      .sort((a, b) => a.id - b.id);
  });

  readonly suggestBsObjectRows = computed<BsObjectRowVm[]>(() => {
    if (this.isSimulationModeEffective()) return [];

    const chosen = this.objectChosenCandidateBs();
    if (chosen.length) {
      return chosen
        .map((row) => this.buildBsObjectRowVm(row, 'candidate'))
        .filter((row): row is BsObjectRowVm => !!row)
        .sort((a, b) => a.id - b.id);
    }

    const picks = this.selection().suggestedInstalls.filter(
      (pick) => pick.kind === 'bs' || (pick.kind === 'das' && this.selection().protocol === '5G'),
    );
    if (!picks.length) return [];
    const pickById = new Map(picks.map((pick) => [pick.fieldRowId, pick]));
    const storeRows = this.source.fieldDomainState()?.candidateBs ?? [];
    return storeRows
      .filter((row) => pickById.has(row.id))
      .map((row) => {
        const pick = pickById.get(row.id)!;
        const isAddition = pick.kind === 'das';
        const antenna = pick.antennaId == null ? [] : [{ id: pick.antennaId, position: row }];
        return this.buildBsObjectRowVm(
          {
            ...row,
            seq: pick.seq,
            rowId: row.id,
            installKind: pick.kind,
            antenna,
            title:
              isAddition && pick.antennaId != null
                ? this.localize('基站 {{id}} 加裝天線 {{antenna}}', { id: pick.seq, antenna: pick.antennaId })
                : (pick.title ?? this.localize('建議基站 {{id}}', { id: pick.seq })),
            txPower: pick.txPowerDbm,
          },
          'candidate',
        );
      })
      .filter((row): row is BsObjectRowVm => !!row)
      .sort((a, b) => a.id - b.id);
  });

  readonly risSummaryVm = computed<RisObjectSummaryVm>(() => {
    const input = this.objectInput();
    const output = this.protocolOutput();

    const availableNewRisNumber =
      input?.risList?.candidateRis?.length ?? asFiniteNumber(input?.availableNewRisNumber) ?? 0;
    const totals = output?.energyCost;

    const defaultRisCount = this.objectInputDefaultRis().length;
    const suggestRisCount = this.objectChosenCandidateRis().length;

    return {
      title: 'RIS 資訊-規劃模式',
      items: [
        { label: '網路種類', value: safeText(input?.map?.protocol ?? input?.mapProtocol) },
        { label: '可安裝 RIS 位置', value: this.formatCount(availableNewRisNumber, '處') },
        { label: '既有 RIS', value: this.formatCount(defaultRisCount, '面') },
        { label: '建議 RIS', value: this.formatCount(suggestRisCount, '面') },
        {
          label: totals ? '部署總成本' : 'RIS 總成本',
          value: this.localize('{{value}} 元', {
            value: safeText(totals?.fieldCost ?? output?.fieldCost, '0'),
          }),
        },
        {
          label: totals ? '部署總功耗' : 'RIS 總功耗',
          value: `${safeText(totals?.fieldEnergy ?? output?.fieldEnergy, '0')} W`,
        },
      ],
    };
  });

  readonly existingRisObjectRows = computed<RisObjectRowVm[]>(() => {
    if (this.isSimulationModeEffective()) {
      const inputRows = this.objectInputDefaultRis();
      if (!inputRows.length) return [];

      return inputRows
        .map((row: any, idx: number) =>
          this.buildRisObjectRowVm(this.enrichRisRowForDisplay(row), 'default', idx),
        )
        .filter((row): row is RisObjectRowVm => row != null);
    }

    const input = this.objectInputDefaultRis();
    const chosen = this.objectChosenDefaultRis();
    if (!chosen.length) {
      const storeRows = this.source.fieldDomainState()?.intelligentPanels ?? [];
      const source = storeRows.length ? storeRows : input;
      return source
        .map((row: any, idx: number) =>
          this.buildRisObjectRowVm(this.enrichRisRowForDisplay(row), 'default', idx),
        )
        .filter((row): row is RisObjectRowVm => row != null);
    }
    if (!input.length) return [];

    const built = chosen
      .map((row: any, idx: number) => {
        const rid = this.resolveRisId(row);
        const fb = (rid != null ? this.findInputDefaultRisByRisId(rid) : null) ?? input[idx] ?? null;
        // Attach RIS catalog model data under 'ris' key so risSpecObjects finds it
        // as a fallback without polluting top-level (avoids risName overriding title)
        const libRisId = this.resolveRisLibId(row) ?? this.resolveRisLibId(fb);
        const model = libRisId != null ? this.source.getRisModelForId(libRisId) : null;
        const fbWithModel = model ? { ...(fb ?? {}), ris: { ...model, ...(fb?.ris ?? {}) } } : fb;
        const merged = this.mergeRisDisplaySource(row, fbWithModel);
        return this.buildRisObjectRowVm(this.enrichRisRowForDisplay(merged), 'default', idx);
      })
      .filter((row): row is RisObjectRowVm => row != null)
      .sort((a, b) => a.id - b.id);

    const seen = new Set<number>();
    return built.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  });

  readonly suggestRisObjectRows = computed<RisObjectRowVm[]>(() => {
    const chosen = this.objectChosenCandidateRis();
    if (!chosen.length) {
      const picks = this.selection().suggestedInstalls.filter((pick) => pick.kind === 'ris');
      if (!picks.length) return [];
      const rowsById = new Map(
        (this.source.fieldDomainState()?.candidateRis ?? []).map((row) => [row.id, row]),
      );
      const angle = (v: number | null) => (v != null ? `${v}°` : '—');
      return picks
        .map((pick): RisObjectRowVm | null => {
          const row = rowsById.get(pick.fieldRowId);
          if (!row) return null;
          const { phi, theta } = risDisplayAngles(pick);
          return {
            id: pick.seq,
            listIndex: pick.seq - 1,
            rawPosition: null,
            rowId: row.id,
            title: this.localize('建議 RIS {{id}}', { id: pick.seq }),
            type: 'candidate',
            items: [
              { label: 'RIS 位置', value: this.formatRisLocation(row) },
              { label: '所選RIS', value: pick.risName ?? '—' },
              { label: '建議配置', value: pick.profileName ?? '—' },
              { label: '方位角（正東為 0°，逆時針）', value: angle(phi) },
              { label: '天頂角（正上方為 0°，水平為 90°）', value: angle(theta) },
            ],
          };
        })
        .filter((row): row is RisObjectRowVm => row != null);
    }
    const input = this.objectInputCandidateRis();

    const built = chosen
      .map((row: any, idx: number) => {
        const rid = this.resolveRisId(row);
        const fb = (rid != null ? this.findInputCandidateRisByRisId(rid) : null) ?? input[idx] ?? null;
        const libRisId = this.resolveRisLibId(row) ?? this.resolveRisLibId(fb);
        const model = libRisId != null ? this.source.getRisModelForId(libRisId) : null;
        const fbWithModel = model ? { ...(fb ?? {}), ris: { ...model, ...(fb?.ris ?? {}) } } : fb;
        const merged = this.mergeRisDisplaySource(row, fbWithModel);
        return this.buildRisObjectRowVm(this.enrichRisRowForDisplay(merged), 'candidate', idx);
      })
      .filter((row): row is RisObjectRowVm => row != null)
      .sort((a, b) => a.id - b.id);

    const seen = new Set<number>();
    return built.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
  });

  readonly terminalSummaryVm = computed<TerminalObjectSummaryVm>(() => {
    const out = this.resultOutput;
    return {
      title: '終端資訊',
      items: [
        { label: '網路種類', value: safeText(this.objectInput()?.mapProtocol) },
        { label: '平均訊號品質', value: this.formatDb(out?.ueAverageSinr, 'dB') },
        { label: '平均訊號強度', value: this.formatDb(out?.ueAverageRsrp, 'dBm') },
      ],
    };
  });

  readonly existingTerminalObjectRows = computed<TerminalObjectRowVm[]>(() => {
    return this.objectExistingTerminalRawRows()
      .map((row: any) => buildTerminalObjectRowVm(row, 'default', undefined, this.localize))
      .filter((row): row is TerminalObjectRowVm => !!row)
      .sort((a, b) => a.id - b.id);
  });

  readonly suggestTerminalObjectRows = computed<TerminalObjectRowVm[]>(() => {
    return this.objectSuggestTerminalRawRows()
      .map((row: any) => buildTerminalObjectRowVm(row, 'candidate', undefined, this.localize))
      .filter((row): row is TerminalObjectRowVm => !!row)
      .sort((a, b) => a.id - b.id);
  });

  readonly hasFieldAnalysisData = computed<boolean>(() => {
    const fs = this.resultOutput?.fieldStatistics;
    if (!fs) return false;
    if (fs.avg != null) return true;
    return Array.isArray(fs.data) && fs.data.length > 0;
  });

  private buildFieldAnalysisFiveItems(args: {
    c: number | null;
    cSs: number | null;
    cSq: number | null;
    signalQualityAvg: number | null | undefined;
    signalStrengthAvg: number | null | undefined;
  }): AnalysisInfoItem[] {
    return [
      { label: 'RSRP ≥ -120 dBm 覆蓋率', value: this.formatPct(args.c) },
      { label: 'RSRP ≥ -90 dBm 覆蓋率', value: this.formatPct(args.cSs) },
      { label: 'SINR ≥ 15 dB 覆蓋率', value: this.formatPct(args.cSq) },
      { label: '平均訊號品質', value: this.formatDb(args.signalQualityAvg, 'dB') },
      { label: '平均訊號強度', value: this.formatDb(args.signalStrengthAvg, 'dBm') },
    ];
  }

  readonly fieldSummaryCards = computed<AnalysisCardVm[]>(() => {
    const src = this.fieldAnalysisApiSource;
    if (!src?.fieldStatistics) return [];

    const avg = src.fieldStatistics.avg;
    const data = src.fieldStatistics.data ?? [];
    const d0 = data[0];
    if (!avg && !d0) return [];

    const c = this.normalizePct(avg?.coverage ?? d0?.coverage);
    const cSs = this.normalizePct(
      avg?.coverageSignalStrength ?? d0?.coverageSignalStrength ?? avg?.coverageHigh ?? d0?.coverageHigh,
    );
    const cSq = this.normalizePct(
      avg?.coverageSignalQuality ?? d0?.coverageSignalQuality ?? avg?.coverageQuality ?? d0?.coverageQuality,
    );
    const sq = avg?.signalQualityAvg ?? d0?.signalQualityAvg ?? avg?.avgSinrDb ?? d0?.avgSinrDb;
    const rsrp =
      avg?.signalStrengthAvg ??
      d0?.signalStrengthAvg ??
      avg?.rsrpAvg ??
      d0?.rsrpAvg ??
      avg?.avgRsrpDbm ??
      d0?.avgRsrpDbm;

    return [
      {
        title: this.localize('場域平均（全格點）'),
        accent: false,
        items: this.buildFieldAnalysisFiveItems({
          c,
          cSs,
          cSq,
          signalQualityAvg: sq,
          signalStrengthAvg: rsrp,
        }),
      },
    ];
  });

  readonly fieldDetailCards = computed<AnalysisCardVm[]>(() => {
    const out = this.resultOutput;
    if (!out) return [];

    let subfields: any[] | undefined = out.fieldStatistics?.data;
    if (!Array.isArray(subfields) || subfields.length === 0) {
      subfields = out.subfieldStatistics;
    }
    if (!Array.isArray(subfields) || subfields.length === 0) return [];

    return subfields.map((sf: any) => {
      const zVal = sf.zValue;
      const title =
        zVal != null && zVal !== ''
          ? this.localize('切面高度 {{height}} 公尺', { height: zVal })
          : sf.ID != null && String(sf.ID).trim() !== ''
            ? this.localize('切面 {{id}}', { id: sf.ID })
            : '—';

      const c = this.normalizePct(sf.coverage);
      const cSs = this.normalizePct(sf.coverageSignalStrength ?? sf.coverageHigh);
      const cSq = this.normalizePct(sf.coverageSignalQuality ?? sf.coverageQuality);
      const sq = sf.signalQualityAvg;
      const rsrp = sf.signalStrengthAvg ?? sf.rsrpAvg;

      return {
        title,
        accent: true,
        items: this.buildFieldAnalysisFiveItems({
          c,
          cSs,
          cSq,
          signalQualityAvg: sq,
          signalStrengthAvg: rsrp,
        }),
      };
    });
  });

  private normalizePct(v: number | null | undefined): number | null {
    if (v == null || !Number.isFinite(v)) return null;
    return v;
  }

  private isForbiddenBsAnalysisCardTitle(text: string): boolean {
    const t = text.trim();
    if (!t) return true;
    const block = new Set([
      '既有',
      '建議規劃',
      '建議',
      '候選',
      'default',
      'candidate',
      'planned',
      'existing',
    ]);
    const lower = t.toLowerCase();
    return block.has(t) || block.has(lower);
  }

  readonly bsTptList = computed((): BsTptRowVm[] => {
    const out = this.bsAnalysisApiSource;
    if (!out) return [];

    const wifi = this.selection().network !== '5G' && this.selection().protocol === 'Wi-Fi';
    const raw =
      out.bsPerformanceList ??
      (Array.isArray(out.bsAnalysis) ? out.bsAnalysis : null) ??
      (Array.isArray(out.bsPerformance) ? out.bsPerformance : null);
    if (Array.isArray(raw) && raw.length > 0) {
      const visible = this.selection().network === '5G' ? raw.filter((row) => !isAccessPointRow(row)) : raw;
      return visible.map((b: any, i: number) => {
        const pick = (v: unknown) => (v != null && String(v).trim() !== '' ? String(v).trim() : '');
        let siteLabel =
          pick(b.siteLabel) || pick(b.bsName) || pick(b.name) || this.localize('基站 {{id}}', { id: i + 1 });
        if (this.isForbiddenBsAnalysisCardTitle(siteLabel)) {
          siteLabel = this.localize('基站 {{id}}', { id: i + 1 });
        }
        if (wifi) {
          const id = asFiniteNumber(b.apId ?? b.apID ?? b.id ?? b.ID ?? b.bsId);
          if (id != null || !pick(b.siteLabel) || /^基站|^既有基地/.test(siteLabel)) {
            siteLabel = this.localize('AP {{id}}', { id: id ?? i + 1 });
          }
        }
        return {
          siteLabel,
          bsName: b.bsName ?? null,
          name: b.name ?? null,
          ueCount: asFiniteNumber(b.servedUe) ?? b.ueCount ?? 0,
          totalDl: b.dlTotalRateMbps != null ? `${b.dlTotalRateMbps} Mbps` : (b.totalDl ?? '—'),
          totalUl: b.ulTotalRateMbps != null ? `${b.ulTotalRateMbps} Mbps` : (b.totalUl ?? '—'),
          avgDl: b.dlAvgRateMbps != null ? `${b.dlAvgRateMbps} Mbps` : (b.avgDl ?? '—'),
          avgUl: b.ulAvgRateMbps != null ? `${b.ulAvgRateMbps} Mbps` : (b.avgUl ?? '—'),
        };
      });
    }

    const chosenBs =
      wifi && Array.isArray(out.chosenApList?.defaultAp)
        ? out.chosenApList.defaultAp
        : Array.isArray(out.chosenBsList?.defaultBs)
          ? out.chosenBsList.defaultBs
          : [];
    if (!chosenBs.length) return [];

    const perBsUe =
      wifi && Array.isArray(out.ueConnection?.ueConnectionPerAp)
        ? out.ueConnection.ueConnectionPerAp
        : Array.isArray(out.ueCon?.perBsUeConnection)
          ? out.ueCon.perBsUeConnection
          : [];
    const dlPerBs =
      wifi && Array.isArray(out.ueThroughput?.perAp?.dl)
        ? out.ueThroughput.perAp.dl
        : Array.isArray(out.ueTpt?.dlTptIndividualBs)
          ? out.ueTpt.dlTptIndividualBs
          : [];
    const ulPerBs =
      wifi && Array.isArray(out.ueThroughput?.perAp?.ul)
        ? out.ueThroughput.perAp.ul
        : Array.isArray(out.ueTpt?.ulTptIndividualBs)
          ? out.ueTpt.ulTptIndividualBs
          : [];

    const mappedRows: BsTptRowVm[] = chosenBs.map((bs: any, index: number) => {
      const id = asFiniteNumber(bs?.apId ?? bs?.apID ?? bs?.ID ?? bs?.id ?? bs?.bsID ?? bs?.bsId);
      const siteLabel = wifi
        ? this.localize('AP {{id}}', { id: id ?? index + 1 })
        : id != null
          ? this.localize('既有基地{{id}}', { id: Math.trunc(id) })
          : this.localize('基站 {{id}}', { id: index + 1 });

      const ueCount = asFiniteNumber(perBsUe[index]) ?? 0;
      const dlNum = asFiniteNumber(dlPerBs[index]);
      const ulNum = asFiniteNumber(ulPerBs[index]);

      const totalDl = dlNum != null ? `${dlNum} Mbps` : '—';
      const totalUl = ulNum != null ? `${ulNum} Mbps` : '—';
      const avgDl = ueCount > 0 && dlNum != null ? `${(dlNum / ueCount).toFixed(2)} Mbps` : '-';
      const avgUl = ueCount > 0 && ulNum != null ? `${(ulNum / ueCount).toFixed(2)} Mbps` : '-';

      return {
        siteLabel,
        bsName: bs?.bsName ?? bs?.name ?? null,
        name: bs?.name ?? bs?.bsName ?? null,
        ueCount,
        totalDl,
        totalUl,
        avgDl,
        avgUl,
      };
    });

    return this.selection().network === '5G'
      ? mappedRows.filter((_, index) => !isAccessPointRow(chosenBs[index]))
      : mappedRows;
  });

  private sortBsTptRows(rows: BsTptRowVm[]): BsTptRowVm[] {
    return [...rows].sort((a, b) => {
      const getId = (label: string) => {
        const match = String(label).match(/(\d+)/);
        return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
      };
      return getId(a.siteLabel) - getId(b.siteLabel);
    });
  }

  private parseMbpsNumeric(text: string | null | undefined): number {
    if (text == null || text === '' || text === '—') return 0;
    const m = String(text).match(/(-?[\d.]+(?:e[+-]?\d+)?)/i);
    return m ? Number(m[1]) || 0 : 0;
  }

  private buildBsAnalysisFiveItems(args: {
    ue: string;
    totalDl: string;
    totalUl: string;
    avgDl: string;
    avgUl: string;
  }): { label: string; value: string }[] {
    return [
      { label: '服務行動終端數量', value: args.ue },
      { label: '服務行動終端總下行傳輸速率', value: args.totalDl },
      { label: '服務行動終端總上行傳輸速率', value: args.totalUl },
      { label: '服務行動終端平均下行傳輸速率', value: args.avgDl },
      { label: '服務行動終端平均上行傳輸速率', value: args.avgUl },
    ];
  }

  readonly bsSummaryCards = computed<BsAnalysisCardVm[]>(() => {
    const list = this.bsTptList();
    if (!list.length) return [];

    let sumUe = 0;
    let sumDl = 0;
    let sumUl = 0;
    let hasDlData = false;
    let hasUlData = false;

    for (const r of list) {
      sumUe += Number(r.ueCount) || 0;
      if (r.totalDl && r.totalDl !== '—' && r.totalDl !== '-') {
        sumDl += this.parseMbpsNumeric(r.totalDl);
        hasDlData = true;
      }
      if (r.totalUl && r.totalUl !== '—' && r.totalUl !== '-') {
        sumUl += this.parseMbpsNumeric(r.totalUl);
        hasUlData = true;
      }
    }

    const totalDlText = hasDlData ? `${sumDl.toFixed(2)} Mbps` : '—';
    const totalUlText = hasUlData ? `${sumUl.toFixed(2)} Mbps` : '—';
    const avgDl = sumUe > 0 && hasDlData ? `${(sumDl / sumUe).toFixed(2)} Mbps` : '-';
    const avgUl = sumUe > 0 && hasUlData ? `${(sumUl / sumUe).toFixed(2)} Mbps` : '-';

    return [
      {
        title: this.localize('場域總和'),
        accent: false,
        items: this.buildBsAnalysisFiveItems({
          ue: String(Math.trunc(sumUe)),
          totalDl: totalDlText,
          totalUl: totalUlText,
          avgDl,
          avgUl,
        }),
      },
    ];
  });

  readonly bsDetailCards = computed<BsAnalysisCardVm[]>(() => {
    const list = this.sortBsTptRows(this.bsTptList());
    return list.map((row, i) => {
      const pick = (v: unknown) => (v != null && String(v).trim() !== '' ? String(v).trim() : '');
      let title =
        pick(row.siteLabel) ||
        pick(row.bsName) ||
        pick(row.name) ||
        this.localize('基站 {{id}}', { id: i + 1 });
      if (this.isForbiddenBsAnalysisCardTitle(title)) {
        title = this.localize('基站 {{id}}', { id: i + 1 });
      }
      return {
        title,
        accent: true,
        items: this.buildBsAnalysisFiveItems({
          ue: String(row.ueCount),
          totalDl: row.totalDl ?? '—',
          totalUl: row.totalUl ?? '—',
          avgDl: row.avgDl ?? '—',
          avgUl: row.avgUl ?? '—',
        }),
      };
    });
  });

  readonly hasBsAnalysisData = computed<boolean>(() => {
    return this.bsSummaryCards().length > 0 || this.bsDetailCards().length > 0;
  });

  private getHeatmapUeData(): Record<string, unknown> | null {
    const raw = this.objectRawResult();
    if (!raw) return null;
    return getProtocolHeatmapUe(raw, this.selection().protocol);
  }

  private readHeatmapUeArrayMetric(
    ueData: Record<string, unknown> | null,
    key: 'sinr' | 'rsrp' | 'latency',
    index: number,
  ): number | null {
    if (!ueData || index < 0) return null;
    const arr = ueData[key];
    if (!Array.isArray(arr) || index >= arr.length) return null;
    const v = arr[index];
    if (v == null || !Number.isFinite(Number(v))) return null;
    const num = Number(v);
    if (key === 'sinr' && Math.abs(num + 1.889) < 0.01) return null;
    if (key === 'rsrp' && Math.abs(num + 140) < 0.01) return null;
    return num;
  }

  private buildUeDetailItems(index: number, protocol: ResultProtocolKey): AnalysisInfoItem[] {
    const ueData = this.getHeatmapUeData();
    const quality = this.readHeatmapUeArrayMetric(ueData, 'sinr', index);
    const strength = this.readHeatmapUeArrayMetric(ueData, 'rsrp', index);
    const latencyMs = this.readHeatmapUeArrayMetric(ueData, 'latency', index);

    const qualityLabel = protocol === 'Wi-Fi' ? '訊號品質(SNR)' : '訊號品質(SINR)';
    const strengthLabel = protocol === 'Wi-Fi' ? '訊號強度(RSSI)' : '訊號強度(RSRP)';

    return [
      {
        label: qualityLabel,
        value: quality != null ? this.formatDb(quality, 'dB') : '—',
      },
      {
        label: strengthLabel,
        value: strength != null ? this.formatDb(strength, 'dBm') : '—',
      },
      {
        label: '延遲',
        value: latencyMs != null ? this.formatLatencyMs(latencyMs) : '—',
      },
    ];
  }

  readonly ueDetailCards = computed<AnalysisCardVm[]>(() => {
    const ueList = this.objectInput()?.ueList ?? [];
    if (!Array.isArray(ueList) || ueList.length === 0) return [];

    const protocol = this.selection().protocol;
    const ueData = this.getHeatmapUeData();
    if (!ueData) return [];

    return ueList.map((ue: any, index: number) => {
      const id = ue?.id ?? ue?.ID ?? index + 1;
      return {
        title: this.localize('終端 {{id}}', { id }),
        accent: false,
        items: this.buildUeDetailItems(index, protocol),
      };
    });
  });

  readonly ueAnalysisCards = computed<AnalysisCardVm[]>(() => {
    const out = this.resultOutput;
    const protocol = this.selection().protocol;
    const rows = out?.uePerformanceAnalysis;
    if (!Array.isArray(rows) || rows.length === 0) return [];

    const cards: AnalysisCardVm[] = [];
    const totalRow =
      rows.find((row: any) => Number(row?.floorId) === -1 || String(row?.floorName) === 'Total') ?? null;
    // 樓層分析先暫停顯示，目前終端分析只保留場域平均。
    // const floorRows = rows.filter(
    //   (row: any) =>
    //     Number(row?.floorId) !== -1 && String(row?.floorName) !== 'Total'
    // );

    if (totalRow) {
      cards.push({
        title: this.localize('場域平均'),
        accent: true,
        items: this.buildUePerformanceItems(totalRow, protocol, false),
      });
    }

    // for (const row of floorRows) {
    //   cards.push({
    //     title: safeText(row?.floorName ?? `樓層 ${row?.floorId}`),
    //     accent: false,
    //     items: this.buildUePerformanceItems(row, protocol, true),
    //   });
    // }

    return [...cards, ...this.ueDetailCards()];
  });

  readonly hasUeAnalysisData = computed<boolean>(() => {
    return this.ueAnalysisCards().length > 0;
  });

  hasUe(): boolean {
    const input = this.objectInput();
    if (Array.isArray(input?.ueList) && input.ueList.length > 0) return true;
    const coords = this.parsePipeCoordinateText(input?.ueCoordinate);
    return Array.isArray(coords) && coords.length > 0;
  }

  ueCoverageValue(): string {
    const out = this.ueAnalysisApiSource;
    if (!out) return '—';
    const v = asFiniteNumber(out.ueCoverage);
    return v != null ? this.formatPct(v) : '—';
  }

  ueAverageSinrValue(): string {
    const out = this.ueAnalysisApiSource;
    if (!out) return '—';
    const protocol = this.selection().protocol;
    const v =
      protocol === 'Wi-Fi'
        ? asFiniteNumber(out.ueAverageSnr ?? out.ueAverageSinr)
        : asFiniteNumber(out.ueAverageSinr ?? out.ueAverageSnr);
    return v != null ? this.formatDb(v, 'dB') : '—';
  }

  ueAverageRsrpValue(): string {
    const out = this.ueAnalysisApiSource;
    if (!out) return '—';
    const protocol = this.selection().protocol;
    const v =
      protocol === 'Wi-Fi'
        ? asFiniteNumber(out.ueAverageRssi ?? out.ueAverageRsrp)
        : asFiniteNumber(out.ueAverageRsrp ?? out.ueAverageRssi);
    return v != null ? this.formatDb(v, 'dBm') : '—';
  }

  readonly observeHasSubfields = computed<boolean>(() => {
    return (this.selection().analysisSubfields?.length ?? 0) > 0;
  });

  readonly subfieldAnalysisVms = computed<SubfieldAnalysisVm[]>(() => {
    const raw = buildSubfieldAnalysisVms(
      this.selection().analysisSubfields,
      this.panelResult().observationOutput,
    );
    return raw.map((vm) => finalizeSubfieldAnalysisVm(vm));
  });

  readonly observationAreaCounts = computed<ObservationAreaCountsVm>(() =>
    buildObservationAreaCounts(this.subfieldAnalysisVms()),
  );

  readonly observationAreaSummaryLine = computed<string>(() =>
    formatObservationAreaCountsLine(this.observationAreaCounts(), this.localize),
  );

  readonly observationAreaSectionHint = computed<string | null>(() =>
    resolveObservationAreaSectionHint(this.observationAreaCounts()),
  );

  private buildSubfieldObservationItems(
    vm: SubfieldAnalysisVm,
    slice?: SubfieldAnalysisSliceVm,
  ): AnalysisInfoItem[] {
    const source = slice ?? vm;
    return [
      { label: '地圖切面(高度)', value: this.formatMeters(slice?.zValue ?? null) },
      { label: 'ID', value: String(vm.subfieldID) },
      { label: '以 RSRP ≥ -120 dBm 計算場域覆蓋率', value: this.formatPct(source.coverage ?? null) },
      {
        label: '以 RSRP ≥ -90 dBm 計算場域覆蓋率',
        value: this.formatPct(source.coverageSignalStrength ?? null),
      },
      {
        label: '以 SINR ≥ 15 dB 計算場域覆蓋率',
        value: this.formatPct(source.coverageSignalQuality ?? null),
      },
      { label: '平均訊號品質', value: this.formatDb(source.avgSinr, 'dB') },
      { label: '平均訊號強度', value: this.formatDb(source.avgRsrp, 'dBm') },
      { label: '平均下行傳輸速率', value: this.formatMbps(source.avgDlThroughput) },
      { label: '平均上行傳輸速率', value: this.formatMbps(source.avgUlThroughput) },
    ];
  }

  private subfieldSliceTitle(vm: SubfieldAnalysisVm, slice: SubfieldAnalysisSliceVm): string {
    const z = slice.zValue;
    if (z == null || !Number.isFinite(z)) return vm.title;
    return this.localize('{{name}} · {{height}} 公尺', { name: vm.title, height: Number(z).toFixed(2) });
  }

  readonly subfieldObservationCards = computed<SubfieldObservationCardVm[]>(() => {
    return this.subfieldAnalysisVms().flatMap((vm) => {
      const slices = vm.slices ?? [];
      if (slices.length > 0) {
        return slices.map((slice) => ({
          title: this.subfieldSliceTitle(vm, slice),
          status: vm.status,
          statusLabel: observationCardStatusLabel(vm.status),
          cardClass: observationCardModifierClass(vm.status),
          badgeClass: observationBadgeModifierClass(vm.status),
          emptyHint: observationPerCardEmptyHint(vm.status),
          items: this.buildSubfieldObservationItems(vm, slice),
        }));
      }

      return [
        {
          title: vm.title,
          status: vm.status,
          statusLabel: observationCardStatusLabel(vm.status),
          cardClass: observationCardModifierClass(vm.status),
          badgeClass: observationBadgeModifierClass(vm.status),
          emptyHint: observationPerCardEmptyHint(vm.status),
          items: this.buildSubfieldObservationItems(vm),
        },
      ];
    });
  });

  getActiveStatsSource() {
    return readStatsChartSource(this.resultOutput);
  }
}
