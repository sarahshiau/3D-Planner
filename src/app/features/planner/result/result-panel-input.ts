import type { CoordInputMode } from '../../../components/coord-input/coord-input.component';
import type { SubfieldRow, SuggestedInstallPick } from '../../../models/field-domain.model';
import type { ResultApiResponse } from '../../../services/result-data.service';
import {
  normalizeProjectNetworkType,
  type ProjectNetworkType,
} from '../../../utils/default-path-loss-model.util';
import {
  pickProtocolBlock,
  resolveResultOutputKey,
  type ResultProtocolKey,
} from '../../../utils/result-payload.util';

interface PlanningSnapshot extends Readonly<Record<string, unknown>> {
  duplexMode?: unknown;
  fddConfig?: { txPowerMin?: unknown; txPowerMax?: unknown; txPowerUnit?: unknown };
  tddConfig?: { txPowerMin?: unknown; txPowerMax?: unknown; txPowerUnit?: unknown };
}

export interface ResultPanelSelection {
  protocol: ResultProtocolKey;
  network: ProjectNetworkType | null;
  executionMode: 'planning' | 'simulation' | null;
  analysisSubfields: SubfieldRow[];
  planningSnapshot: PlanningSnapshot | null;
  suggestedInstalls: SuggestedInstallPick[];
  coordInputMode: CoordInputMode;
  gpsOriginLat: number | null;
  gpsOriginLon: number | null;
  gpsOriginAlt: number;
  rayTracingOutput: Record<string, unknown> | null;
}

export function readSettingInput(result: ResultApiResponse | null) {
  const raw = result as Record<string, any> | null;
  if (!raw) return null;

  const input = raw.input;
  const sessionId = raw.sessionId ?? raw.sessionid ?? input?.sessionId ?? input?.sessionid ?? null;
  return {
    ...(input ?? {}),
    taskName: raw.taskName ?? input?.taskName ?? input?.task_name ?? null,
    createTime: raw.createTime ?? input?.createTime ?? input?.createdAt ?? null,
    sessionId,
    sessionid: sessionId,
  };
}

// These response blocks still contain backend fields from both the current and historical formats.
function resultRecord(value: unknown): Record<string, any> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : null;
}

export function readPanelResult(
  result: unknown,
  selection: Pick<ResultPanelSelection, 'protocol' | 'network'>,
) {
  const raw = resultRecord(result);
  const input = resultRecord(raw?.['input']);
  const output = resultRecord(raw?.['output']);
  const pathLoss = resultRecord(output?.['pathLoss']);
  const { protocol } = selection;
  const requested =
    raw?.[resolveResultOutputKey(protocol)] ??
    pickProtocolBlock(pathLoss, protocol) ??
    pickProtocolBlock(output, protocol);
  const protocolOutput = resultRecord(requested);
  const configuredNetwork = input?.['map']?.['protocol'] ?? input?.['mapProtocol'];
  const network =
    selection.network ?? (configuredNetwork == null ? null : normalizeProjectNetworkType(configuredNetwork));
  const allowLegacy =
    network !== '5G+WiFi' &&
    (network !== 'WiFi' || protocol === 'Wi-Fi') &&
    (network !== '5G' || protocol === '5G');
  const protocolBlocks =
    pathLoss !== null ||
    raw?.['5GOutput'] != null ||
    raw?.['WiFiOutput'] != null ||
    pickProtocolBlock(output, '5G') != null ||
    pickProtocolBlock(output, 'Wi-Fi') != null;
  const selectedOutput = protocolOutput ?? (!protocolBlocks && allowLegacy ? output : null);
  const legacyOutput = allowLegacy && (!protocolBlocks || protocolOutput !== null) ? output : null;
  const legacyRoot = allowLegacy && (!protocolBlocks || protocolOutput !== null) ? raw : null;
  const subfields =
    selectedOutput?.['subfieldStatisticsAnalysis'] ??
    legacyOutput?.['subfieldStatisticsAnalysis'] ??
    legacyRoot?.['subfieldStatisticsAnalysis'] ??
    selectedOutput?.['subfieldStatistics'] ??
    legacyOutput?.['subfieldStatistics'] ??
    legacyRoot?.['subfieldStatistics'];
  const observationOutput =
    raw === null ? null : { subfieldStatisticsAnalysis: Array.isArray(subfields) ? subfields : [] };
  return {
    evaluationFunc: resultRecord(input?.['algorithm'])?.['evaluationFunc'] ?? input?.['evaluationFunc'],
    protocolOutput,
    output: selectedOutput,
    observationOutput,
  };
}
