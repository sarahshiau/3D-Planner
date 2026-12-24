/**
 * BS Legacy Serializer
 *
 * Converts scene/store base station data to legacy payload format.
 * Keeps serialization logic centralized; output matches backend API expectations.
 */

import { CandidateBsFieldRow, ExistingBsFieldRow } from '../models/field-domain.model';
import { AntennaApiDto } from '../models/antenna/antenna.api.dto';
import {
  DEFAULT_PROTOCOL,
  DEFAULT_DISPLAY_COLOR,
  DEFAULT_INSTALLATION,
  DEFAULT_WIFI_PROTOCOL,
  DEFAULT_WIFI_DISPLAY_COLOR,
  DEFAULT_WIFI_FREQUENCY,
  DEFAULT_FRAME_RATIO,
  DEFAULT_UL_MCS_TABLE,
  DEFAULT_DL_MCS_TABLE,
  isWifiExistingBsProtocol,
  resolveFiveGRadioDefaults,
} from '../models/existing-bs-defaults.helper';
import { buildApParamsFromExistingBsRow, parseGuardIntervalNs } from '../models/existing-bs-settings.helper';
import { normalizeFiveGFieldBand } from '../utils/radio-band-options.util';

/** 候選點安裝方式：自訂 Customized、吸頂 Ceiling、壁掛 Hanging。 */
const STORE_TASK_INSTALLATION = 'Customized';

function storeTaskInstallationValue(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (raw === 'Ceiling' || raw === 'Hanging' || raw === 'Customized') return raw;
  const lower = raw.toLowerCase();
  if (lower === 'ceiling' || raw === '吸頂') return 'Ceiling';
  if (lower === 'wall' || lower === 'hanging' || raw === '壁掛') return 'Hanging';
  return STORE_TASK_INSTALLATION;
}

function resolveAntennaCarrierFrequency(row: ExistingBsFieldRow, fallback = 4850): number {
  return Number(
    row?.antennaRuntime?.selectedFrequency ??
      row?.centerFrequency ??
      fallback
  );
}

/** Normalized BS row for serialization (position + antenna from store) */
export interface BsSourceRow {
  id: string | number;
  x: number;
  y: number;
  z: number;
  antenna?: AntennaApiDto | null;
}

/**
 * Serialize BS positions to legacy defaultBs format.
 * Format: "[x,y,z]|[x,y,z]|..."
 */
export function serializeBsPositionsToLegacy(rows: BsSourceRow[]): string {
  // [BS_POLLUTION] Log E: serializer input
    if (!Array.isArray(rows) || rows.length === 0) return '';
  const result = rows
    .map((r) => {
      const x = Number(r?.x ?? 0);
      const y = Number(r?.y ?? 0);
      const z = Number(r?.z ?? 10);
      return `[${x},${y},${z}]`;
    })
    .join('|');
  // [BS_POLLUTION] Log E: serializer output
    return result;
}

/**
 * Serialize BS antenna info to legacy defaultBsAnt format.
 * When antenna is bound: "[antennaID,0,0,0]|[antennaID,0,0,0]|..."
 * When no antenna: fallback to position format "[x,y,z]|..." to match defaultBs
 */
export function serializeBsAntennaToLegacy(rows: BsSourceRow[]): string {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  return rows
    .map((r) => {
      const ant = r?.antenna;
      if (ant || (r as any)?.antennaId != null) {
        return `[${resolveRowAntennaApiId(r as any)},0,0,0]`;
      }
      const x = Number(r?.x ?? 0);
      const y = Number(r?.y ?? 0);
      const z = Number(r?.z ?? 10);
      return `[${x},${y},${z}]`;
    })
    .join('|');
}

/** Legacy antenna object in bsList.defaultBs[].antenna[] */
export interface LegacyAntennaItem {
  ID: number;
  position: { coordinate: number[]; installation: string };
  gain: number;
  ulFrequency: number;
  dlFrequency: number;
  angle: { theta: number; phi: number; fixed: boolean };
}

/** Legacy bsList.defaultBs row */
export interface LegacyBsListRow {
  ID: number;
  position: number[];
  antenna: LegacyAntennaItem[];
  color?: string[];
  protocol?: string;
  params?: Record<string, unknown>;
}

/**
 * Map AntennaApiDto + BS position to legacy antenna item
 */
function mapAntennaToLegacy(antenna: AntennaApiDto, position: [number, number, number]): LegacyAntennaItem {
  const af = antenna?.availableFrequencies?.[0];
  const port = af?.ports?.[0];
  const freqMHz = af?.frequency ?? 4850;
  return {
    ID: normalizeLegacyAntennaId(antenna?.antennaID),
    position: { coordinate: [...position], installation: 'Customized' },
    gain: Number(port?.portGain ?? 0),
    ulFrequency: Number(freqMHz),
    dlFrequency: Number(freqMHz),
    angle: { theta: 0, phi: 0, fixed: false },
  };
}

/** Default params shell for bsList.defaultBs row (from template) */
const DEFAULT_BS_PARAMS = {
  txPower: 24,
  powerUnit: 'dbm',
  noiseFigure: 0,
  band: 'n79',
  duplex: {
    isTdd: true,
    isFdd: false,
    tddParam: {
      dl: { frameRatio: 70, frequency: 4850, bandwidth: '100', scs: '30', mcsTable: '256QAM-table', mimo: 1 },
      ul: { frameRatio: 30, frequency: 4850, bandwidth: '100', scs: '30', mcsTable: '64QAM-table', mimo: 1 },
    },
    fddParam: {},
  },
};

const HSL_COLORS = ['hsl(100,98%,68%)', 'hsl(100,98%,48%)', 'hsl(200,73%,54%)', 'hsl(200,73%,34%)'];

/**
 * Build bsList.defaultBs from scene/store existingBs.
 * Each row gets position from store, antenna from row.antenna (AntennaApiDto).
 */
export function buildBsListDefaultBs(
  rows: BsSourceRow[],
  fallbackTemplate?: LegacyBsListRow[]
): LegacyBsListRow[] {
  if (!Array.isArray(rows) || rows.length === 0) {
    return fallbackTemplate ?? [];
  }

  return rows.map((row, index) => {
    const pos: [number, number, number] = [
      Number(row?.x ?? 0),
      Number(row?.y ?? 0),
      Number(row?.z ?? 10),
    ];
    const id = Number.isFinite(Number(row?.id)) ? Number(row.id) : index + 1;
    const antenna = row?.antenna;

    const legacyAntennas: LegacyAntennaItem[] = antenna
      ? [mapAntennaToLegacy(antenna, pos)]
      : [
          {
            ID: 1,
            position: { coordinate: [...pos], installation: 'Customized' },
            gain: 0,
            ulFrequency: 4850,
            dlFrequency: 4850,
            angle: { theta: 0, phi: 0, fixed: false },
          },
        ];

    const fallback = fallbackTemplate?.[index];
    return {
      ID: id,
      position: pos,
      antenna: legacyAntennas,
      color: fallback?.color ?? [HSL_COLORS[index % 2], HSL_COLORS[(index % 2) + 2]],
      protocol: fallback?.protocol ?? '5G',
      params: fallback?.params ?? DEFAULT_BS_PARAMS,
    };
  });
}

/**
 * Convert ExistingBsFieldRow[] to BsSourceRow[]
 */
export function toBsSourceRows(rows: ExistingBsFieldRow[]): BsSourceRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    id: r.id,
    x: r.x,
    y: r.y,
    z: r.z,
    antenna: r.antenna ?? null,
  }));
}

/* ================== Full Builder (from ExistingBsFieldRow, no template) ================== */

/** Parse numeric ID from row.id suffix (e.g. 'bs_1' -> 1), fallback index+1 */
function parseRowId(row: ExistingBsFieldRow, index: number): number {
  const raw = String(row?.id ?? '');
  const match = raw.match(/(\d+)$/);
  return match ? parseInt(match[1], 10) : index + 1;
}

/** Ensure bandwidth/scs as string for legacy payload */
function asLegacyString(v: unknown, fallback: string): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return fallback;
}

/** Backend expects legacy antenna ID to be 1-based. Never emit 0. */
function normalizeLegacyAntennaId(value: unknown, fallback = 1): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Resolve antenna catalog id from row.antennaId (UI) or row.antenna.antennaID (bound DTO). */
function resolveRowAntennaApiId(
  row:
    | {
        antennaId?: number | null;
        antenna?: { antennaID?: unknown; antennaId?: unknown } | null;
      }
    | null
    | undefined,
  fallback = 1
): number {
  const fromRow = row?.antennaId;
  const fromAntenna = row?.antenna?.antennaID ?? row?.antenna?.antennaId;
  return normalizeLegacyAntennaId(fromRow ?? fromAntenna, fallback);
}

/**
 * Build legacy antenna[0] from ExistingBsFieldRow.
 */
export function buildLegacyBsAntennaFromRow(row: ExistingBsFieldRow): LegacyAntennaItem {
  const pos: [number, number, number] = [
    Number(row?.x ?? 0),
    Number(row?.y ?? 0),
    Number(row?.z ?? 10),
  ];
  const antennaId = resolveRowAntennaApiId(row);
  const installation = row?.placementConfig?.installation ?? DEFAULT_INSTALLATION;
  const gain = Number(row?.antennaRuntime?.selectedPortGain ?? 0);
  const freq = Number(row?.antennaRuntime?.selectedFrequency ?? 4850);
  const angle = row?.placementConfig?.angle ?? { theta: 0, phi: 0, fixed: false };
  return {
    ID: antennaId,
    position: { coordinate: [...pos], installation },
    gain,
    ulFrequency: freq,
    dlFrequency: freq,
    angle: { ...angle },
  };
}

/**
 * Build full legacy bsList.defaultBs item from ExistingBsFieldRow.
 */
export function buildLegacyDefaultBsItemFromRow(
  row: ExistingBsFieldRow,
  index: number
): LegacyBsListRow {
  const pos: [number, number, number] = [
    Number(row?.x ?? 0),
    Number(row?.y ?? 0),
    Number(row?.z ?? 10),
  ];
  const id = parseRowId(row, index);
  const color = Array.isArray(row?.displayConfig?.color) && row.displayConfig.color.length > 0
    ? [...row.displayConfig.color]
    : [...DEFAULT_DISPLAY_COLOR];
  const protocol = row?.protocol ?? DEFAULT_PROTOCOL;

  const rc = row?.radioConfig;
  const duplex = rc?.duplex;
  const tddParam = duplex?.tddParam;
  const dl = tddParam?.dl;
  const ul = tddParam?.ul;
  const legacyFrameRatio = Number(dl?.frameRatio ?? tddParam?.frameRatio ?? DEFAULT_FRAME_RATIO);
  const params = {
    txPower: Number(rc?.txPower ?? 24),
    powerUnit: String(rc?.powerUnit ?? 'dbm'),
    noiseFigure: Number(rc?.noiseFigure ?? 0),
    band: String(rc?.band ?? '').trim() || 'n79',
    duplex: {
      isTdd: duplex?.isTdd ?? true,
      isFdd: duplex?.isFdd ?? false,
      tddParam: {
        frameRatio: legacyFrameRatio,
        dl: {
          frequency: Number(dl?.frequency ?? 4850),
          bandwidth: asLegacyString(dl?.bandwidth, '100'),
          scs: asLegacyString(dl?.scs, '30'),
          mcsTable: String(dl?.mcsTable ?? '256QAM-table'),
          mimo: Number(dl?.mimo ?? 1),
        },
        ul: {
          frequency: Number(ul?.frequency ?? 4850),
          bandwidth: asLegacyString(ul?.bandwidth, '100'),
          scs: asLegacyString(ul?.scs, '30'),
          mcsTable: String(ul?.mcsTable ?? '64QAM-table'),
          mimo: Number(ul?.mimo ?? 1),
        },
      },
      fddParam: duplex?.fddParam ?? {},
    },
  };

  const antenna = [buildLegacyBsAntennaFromRow(row)];

  return {
    ID: id,
    position: pos,
    antenna,
    color,
    protocol,
    params,
  };
}

/**
 * Build bsList.defaultBs fully from ExistingBsFieldRow[].
 * No template; each item is dynamically built from row.
 */
/** storeTask 範例：`bsList.candidateBs` / `apList.candidateAp` 空結構 */
export const EMPTY_STORE_TASK_CANDIDATE_BS = {
  position: [] as unknown[],
  antenna: { id: [] as number[], frequency: [] as number[] },
};

export const EMPTY_STORE_TASK_CANDIDATE_AP = {
  position: [] as unknown[],
  antenna: { id: [] as number[], frequency: [] as number[] },
};

function parseStoreTaskNumericField(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** TaskInputMultiProtocol `tddParam.dl` 預設 */
const STORE_TASK_TDD_DL_DEFAULTS = {
  frequency: 4850,
  bandwidth: 10,
  scs: 15,
  mcsTable: '256QAM-table',
  mimo: 1,
} as const;

/** TaskInputMultiProtocol `tddParam.ul` 預設 */
const STORE_TASK_TDD_UL_DEFAULTS = {
  frequency: 4850,
  bandwidth: 10,
  scs: 15,
  mcsTable: '64QAM-table',
  mimo: 1,
} as const;

const STORE_TASK_TDD_FRAME_RATIO_DEFAULT = 70;

/**
 * storeTask `tddParam.dl` / `ul`：DuplexParam（含 frameRatio、frequency、bandwidth、scs、mcsTable、mimo）。
 */
function normalizeStoreTaskDuplexParamSide(
  side: unknown,
  defaults: typeof STORE_TASK_TDD_DL_DEFAULTS | typeof STORE_TASK_TDD_UL_DEFAULTS,
  frameRatio: number
): Record<string, unknown> {
  const raw = side && typeof side === 'object' ? (side as Record<string, unknown>) : {};
  return {
    frameRatio: parseStoreTaskNumericField(raw['frameRatio'], frameRatio),
    frequency: parseStoreTaskNumericField(raw['frequency'], defaults.frequency),
    bandwidth: parseStoreTaskNumericField(raw['bandwidth'], defaults.bandwidth),
    scs: parseStoreTaskNumericField(raw['scs'], defaults.scs),
    mcsTable: String(raw['mcsTable'] ?? defaults.mcsTable),
    mimo: parseStoreTaskNumericField(raw['mimo'], defaults.mimo),
  };
}

/** storeTask `tddParam`：僅 dl、ul（frameRatio 在 DuplexParam 內，不可放 tddParam 頂層）。 */
function normalizeStoreTaskTddParam(tddParam: unknown): Record<string, unknown> {
  const source =
    tddParam && typeof tddParam === 'object' ? (tddParam as Record<string, unknown>) : {};
  const dlRaw =
    source['dl'] && typeof source['dl'] === 'object'
      ? (source['dl'] as Record<string, unknown>)
      : null;
  const ulRaw =
    source['ul'] && typeof source['ul'] === 'object'
      ? (source['ul'] as Record<string, unknown>)
      : null;

  const frameRatio = parseStoreTaskNumericField(
    dlRaw?.['frameRatio'] ?? source['frameRatio'],
    100 - parseStoreTaskNumericField(ulRaw?.['frameRatio'], 100 - STORE_TASK_TDD_FRAME_RATIO_DEFAULT)
  );
  // Some legacy templates copied the downlink share onto both sides.
  const uplink = Number(ulRaw?.['frameRatio']) === frameRatio
    ? { ...ulRaw, frameRatio: 100 - frameRatio }
    : ulRaw;

  return {
    dl: normalizeStoreTaskDuplexParamSide(dlRaw, STORE_TASK_TDD_DL_DEFAULTS, frameRatio),
    ul: normalizeStoreTaskDuplexParamSide(uplink, STORE_TASK_TDD_UL_DEFAULTS, 100 - frameRatio),
  };
}

function normalizeStoreTaskFddParam(fddParam: unknown): Record<string, unknown> {
  const source =
    fddParam && typeof fddParam === 'object' ? (fddParam as Record<string, unknown>) : {};
  const dlRaw =
    source['dl'] && typeof source['dl'] === 'object'
      ? (source['dl'] as Record<string, unknown>)
      : null;
  const ulRaw =
    source['ul'] && typeof source['ul'] === 'object'
      ? (source['ul'] as Record<string, unknown>)
      : null;
  const frameRatio = parseStoreTaskNumericField(
    source['frameRatio'] ?? dlRaw?.['frameRatio'] ?? ulRaw?.['frameRatio'],
    STORE_TASK_TDD_FRAME_RATIO_DEFAULT
  );
  const result: Record<string, unknown> = {};
  result['dl'] = normalizeStoreTaskDuplexParamSide(dlRaw, STORE_TASK_TDD_DL_DEFAULTS, frameRatio);
  result['ul'] = normalizeStoreTaskDuplexParamSide(ulRaw, STORE_TASK_TDD_UL_DEFAULTS, frameRatio);
  return result;
}

/**
 * storeTask `BsParams`：僅 noiseFigure、band、duplex（txPower / powerUnit 在 defaultBs 外層）。
 */
export function normalizeStoreTaskBsParams(params: unknown): Record<string, unknown> {
  const source = params && typeof params === 'object' ? (params as Record<string, unknown>) : {};
  const duplexSrc =
    source['duplex'] && typeof source['duplex'] === 'object'
      ? (source['duplex'] as Record<string, unknown>)
      : {};

  const isTdd = duplexSrc['isTdd'] !== false;
  const isFdd = !!duplexSrc['isFdd'];

  const duplex: Record<string, unknown> = { isTdd, isFdd };

  if (isTdd) {
    duplex['tddParam'] = normalizeStoreTaskTddParam(duplexSrc['tddParam']);
  }

  if (isFdd) {
    const normalizedFdd = normalizeStoreTaskFddParam(duplexSrc['fddParam']);
    if (Object.keys(normalizedFdd).length > 0) {
      duplex['fddParam'] = normalizedFdd;
    }
  }

  const band = String(source['band'] ?? '').trim();

  return {
    noiseFigure: Number(source['noiseFigure'] ?? 0),
    band: band || 'n79',
    duplex,
  };
}

function sanitizeStoreTaskBsParams(raw: unknown): Record<string, unknown> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const { txPower: _txPower, powerUnit: _powerUnit, ...rest } = source;
  return normalizeStoreTaskBsParams(rest);
}

/** storeTask `bsList.defaultBs[]` 單筆：僅 yaml 定義欄位。 */
function pickStrictStoreTaskDefaultBsItem(item: Record<string, unknown>): Record<string, unknown> {
  return {
    id: item['id'],
    floorId: item['floorId'],
    protocol: item['protocol'],
    color: item['color'],
    position: item['position'],
    txPower: item['txPower'],
    powerUnit: item['powerUnit'],
    params: item['params'],
    antenna: item['antenna'],
  };
}

/** yaml `AntennaInBs`（小寫 id + floorId） */
export function buildStoreTaskAntennaInBsFromRow(
  row: ExistingBsFieldRow,
  antennaIndex = 0
): Record<string, unknown> {
  const pos: [number, number, number] = [
    Number(row?.x ?? 0),
    Number(row?.y ?? 0),
    Number(row?.z ?? 10),
  ];
  const angle = row?.placementConfig?.angle ?? { theta: 0, phi: 0, fixed: false };
  const gain = Number(row?.antennaRuntime?.selectedPortGain ?? 0);
  const freq = resolveAntennaCarrierFrequency(row, 4850);
  const fdd = row.radioConfig?.duplex.isFdd
    ? row.radioConfig.duplex.fddParam as import('../models/field-domain.model').ExistingBsDuplexFddParam : null;
  return {
    id: resolveRowAntennaApiId(row, antennaIndex + 1),
    floorId: 1,
    position: { coordinate: [...pos], installation: row.placementConfig?.installation ?? STORE_TASK_INSTALLATION },
    gain,
    ulFrequency: Number(fdd?.ul?.frequency ?? freq),
    dlFrequency: Number(fdd?.dl?.frequency ?? freq),
    angle: { theta: Number(angle.theta ?? 0), phi: Number(angle.phi ?? 0), fixed: !!angle.fixed },
  };
}

/** yaml `AntennaInBs`：僅 id、floorId、position、gain、ulFrequency、dlFrequency、angle。 */
export function normalizeStoreTaskAntennaInBs(item: unknown, index: number): Record<string, unknown> {
  const raw = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const parsedId = Number(raw['id'] ?? raw['ID']);
  const floorId = Number(raw['floorId'] ?? 1);
  const posRaw =
    raw['position'] && typeof raw['position'] === 'object'
      ? (raw['position'] as Record<string, unknown>)
      : {};
  const coordinate = Array.isArray(posRaw['coordinate']) ? posRaw['coordinate'] : [0, 0, 0];
  const angleRaw =
    raw['angle'] && typeof raw['angle'] === 'object'
      ? (raw['angle'] as Record<string, unknown>)
      : {};

  return {
    id: Number.isFinite(parsedId) && parsedId > 0 ? parsedId : index + 1,
    ...(raw['modelId'] != null ? { modelId: Number(raw['modelId']) } : {}),
    floorId: Number.isFinite(floorId) ? floorId : 1,
    position: posRaw['xM'] != null || posRaw['latitude'] != null ? posRaw : {
      coordinate: [
        Number(coordinate[0] ?? 0),
        Number(coordinate[1] ?? 0),
        Number(coordinate[2] ?? 0),
      ],
      installation: posRaw['installation'] ?? raw['installation'] ?? STORE_TASK_INSTALLATION,
    },
    ...(raw['installation'] != null && { installation: raw['installation'] }),
    gain: Number(raw['gain'] ?? 0),
    ulFrequency: Number(raw['ulFrequency'] ?? 0),
    dlFrequency: Number(raw['dlFrequency'] ?? 0),
    angle: {
      theta: Number(angleRaw['thetaDeg'] ?? angleRaw['theta'] ?? 0),
      phi: Number(angleRaw['phiDeg'] ?? angleRaw['phi'] ?? 0),
      fixed: !!angleRaw['fixed'],
    },
  };
}

function normalizeStoreTaskBsProtocol(raw: unknown): string {
  const value = String(raw ?? '5G').trim();
  if (value === 'LTE' || value === '4G') return 'LTE';
  return '5G';
}

/** 由 ExistingBsFieldRow 組裝 yaml 嚴格 `bsList.defaultBs[]` 項目。 */
export function buildStoreTaskDefaultBsItemFromRow(
  row: ExistingBsFieldRow,
  index: number,
  options?: { fiveGBand?: string | null }
): Record<string, unknown> {
  const pos: [number, number, number] = [
    Number(row?.x ?? 0),
    Number(row?.y ?? 0),
    Number(row?.z ?? 0),
  ];
  const color =
    Array.isArray(row?.displayConfig?.color) && row.displayConfig.color.length > 0
      ? [...row.displayConfig.color]
      : [...DEFAULT_DISPLAY_COLOR];
  const rc = row?.radioConfig;
  const duplexSrc = rc?.duplex;
  const tdd = duplexSrc?.tddParam;
  const dl = tdd?.dl;
  const ul = tdd?.ul;

  const fieldBand = options?.fiveGBand != null && String(options.fiveGBand).trim() !== ''
    ? normalizeFiveGFieldBand(options.fiveGBand)
    : null;
  const defaults = resolveFiveGRadioDefaults(
    String(rc?.band ?? '').trim() || fieldBand || 'n78'
  );

  const frequency = Number(
    row?.centerFrequency ?? dl?.frequency ?? ul?.frequency ?? defaults.frequency
  );
  const bandwidth = Number(row?.bandwidth ?? dl?.bandwidth ?? ul?.bandwidth ?? defaults.bandwidth);
  const scs = Number(
    row?.subcarrierSpacing ?? dl?.scs ?? ul?.scs ?? defaults.subcarrierSpacing
  );
  const dlLayers = Number(row?.dlLayers ?? dl?.mimo ?? defaults.dlLayers);
  const ulLayers = Number(row?.ulLayers ?? ul?.mimo ?? defaults.ulLayers);
  const dlModulation = String(row?.dlModulation ?? dl?.mcsTable ?? defaults.dlModulation);
  const ulModulation = String(row?.ulModulation ?? ul?.mcsTable ?? defaults.ulModulation);
  const frameRatio = Number(dl?.frameRatio ?? tdd?.frameRatio ?? DEFAULT_FRAME_RATIO);
  const band =
    String(rc?.band ?? '').trim() ||
    fieldBand ||
    defaults.band;
  const noiseFigure = Number(row?.noiseFigure ?? rc?.noiseFigure ?? 0);
  const isTdd = duplexSrc?.isTdd !== false;
  const isFdd = !!duplexSrc?.isFdd;

  const duplex: Record<string, unknown> = {
    isTdd,
    isFdd,
  };
  if (isTdd) {
    duplex['tddParam'] = {
      frameRatio,
      dl: {
        frameRatio,
        frequency,
        bandwidth,
        scs,
        mcsTable: dlModulation || DEFAULT_DL_MCS_TABLE,
        mimo: dlLayers,
      },
      ul: {
        frameRatio: Number(ul?.frameRatio ?? (100 - frameRatio)),
        frequency: Number(ul?.frequency ?? frequency),
        bandwidth: Number(ul?.bandwidth ?? bandwidth),
        scs: Number(ul?.scs ?? scs),
        mcsTable: ulModulation || DEFAULT_UL_MCS_TABLE,
        mimo: ulLayers,
      },
    };
  }
  if (isFdd) {
    duplex['fddParam'] = duplexSrc?.fddParam ?? {
      dl: {
        frameRatio,
        frequency,
        bandwidth,
        scs,
        mcsTable: dlModulation || DEFAULT_DL_MCS_TABLE,
        mimo: dlLayers,
      },
      ul: {
        frameRatio,
        frequency,
        bandwidth,
        scs,
        mcsTable: ulModulation || DEFAULT_UL_MCS_TABLE,
        mimo: ulLayers,
      },
    };
  }

  // The catalog's selected frequency describes the antenna pattern. Each
  // antenna in a cellular station transmits on that station's active carriers.
  const antennas = row.restoredAntennas ?? [buildStoreTaskAntennaInBsFromRow(row)];
  const fdd = isFdd
    ? duplexSrc?.fddParam as import('../models/field-domain.model').ExistingBsDuplexFddParam | undefined
    : undefined;
  return pickStrictStoreTaskDefaultBsItem({
    id: parseRowId(row, index),
    floorId: 1,
    protocol: normalizeStoreTaskBsProtocol(row?.protocol ?? DEFAULT_PROTOCOL),
    color,
    position: pos,
    txPower: Number(row?.txPower ?? rc?.txPower ?? 0),
    powerUnit: String(rc?.powerUnit ?? row?.txPowerUnit ?? 'dbm').toLowerCase(),
    params: normalizeStoreTaskBsParams({
      noiseFigure,
      band,
      duplex,
    }),
    antenna: antennas.map(antenna => ({
      ...antenna,
      dlFrequency: Number(fdd?.dl?.frequency ?? frequency),
      ulFrequency: Number(fdd?.ul?.frequency ?? ul?.frequency ?? frequency),
    })),
  });
}

function sanitizeStoreTaskApParams(raw: unknown): Record<string, unknown> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const {
    txPower: _txPower,
    powerUnit: _powerUnit,
    frequency: _frequency,
    isAutoChannel,
    ...rest
  } = source;
  if (isAutoChannel === true) rest['channel'] = 'Auto-channel';
  else if (rest['channel'] != null) rest['channel'] = String(rest['channel']);
  if (rest['guardInterval'] != null) {
    rest['guardInterval'] = parseGuardIntervalNs(rest['guardInterval']);
  }
  return rest;
}

/** yaml `apList.defaultAp[]` 項目（Wi-Fi AP） */
export function buildStoreTaskDefaultApItemFromRow(
  row: ExistingBsFieldRow,
  index: number,
  options?: { wifiBand?: string | null }
): Record<string, unknown> {
  if (row.restoredAp) return { ...row.restoredAp, id: parseRowId(row, index) };
  const pos: [number, number, number] = [
    Number(row?.x ?? 0),
    Number(row?.y ?? 0),
    Number(row?.z ?? 0),
  ];
  const color =
    Array.isArray(row?.displayConfig?.color) && row.displayConfig.color.length > 0
      ? [...row.displayConfig.color]
      : [...DEFAULT_WIFI_DISPLAY_COLOR];
  const freq = Number(row?.antennaRuntime?.selectedFrequency ?? DEFAULT_WIFI_FREQUENCY);
  const wifiRow: ExistingBsFieldRow = {
    ...row,
    placementConfig: {
      installation: STORE_TASK_INSTALLATION,
      angle: row?.placementConfig?.angle ?? { theta: 0, phi: 0, fixed: false },
    },
    antennaRuntime: {
      selectedFrequency: freq,
      selectedFrequencyId: row?.antennaRuntime?.selectedFrequencyId ?? null,
      selectedPortId: row?.antennaRuntime?.selectedPortId ?? null,
      selectedPortName: row?.antennaRuntime?.selectedPortName ?? '',
      selectedPortGain: row?.antennaRuntime?.selectedPortGain ?? 0,
    },
  };
  return {
    id: parseRowId(row, index),
    floorId: 1,
    protocol: DEFAULT_WIFI_PROTOCOL,
    color,
    position: pos,
    txPower: Number(row?.txPower ?? row?.radioConfig?.txPower ?? 0),
    powerUnit: String(row?.radioConfig?.powerUnit ?? row?.txPowerUnit ?? 'dbm').toLowerCase(),
    params: sanitizeStoreTaskApParams(
      buildApParamsFromExistingBsRow(row, { wifiBand: options?.wifiBand })
    ),
    antenna: row.restoredAntennas ?? [buildStoreTaskAntennaInBsFromRow(wifiRow)],
  };
}

export function buildApListDefaultApV2FromRows(
  rows: ExistingBsFieldRow[],
  options?: { wifiBand?: string | null }
): Record<string, unknown>[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  return rows.map((row, index) => buildStoreTaskDefaultApItemFromRow(row, index, options));
}

export type StoreTaskListBuildOptions = {
  /** 規劃模式才帶入候選點；模擬模式固定空結構 */
  planningMode?: boolean;
  candidateBs?: StoreTaskCandidateBsPayload | null;
  candidateAp?: StoreTaskCandidateApPayload | null;
  /** 場域 Wi-Fi 頻段，供未設定過的 AP soft-heal */
  wifiBand?: string | null;
  /** 場域 5G 頻段，供未設定過的 BS soft-heal */
  fiveGBand?: string | null;
};

export type StoreTaskCandidateApPayload = {
  position: unknown[];
  antenna: { id: number[]; frequency: number[] };
};

function resolveStoreTaskCandidateBs(
  options?: StoreTaskListBuildOptions | StoreTaskCandidateBsPayload | null
): StoreTaskCandidateBsPayload {
  const opts: StoreTaskListBuildOptions =
    options && typeof options === 'object' && 'planningMode' in options
      ? (options as StoreTaskListBuildOptions)
      : { planningMode: true, candidateBs: options as StoreTaskCandidateBsPayload | null };

  if (!opts.planningMode) {
    return { ...EMPTY_STORE_TASK_CANDIDATE_BS };
  }

  const normalized = normalizeStoreTaskCandidateBs(opts.candidateBs);
  if (normalized && hasStoreTaskCandidateBsData(normalized)) {
    return normalized;
  }
  return { ...EMPTY_STORE_TASK_CANDIDATE_BS };
}

function resolveStoreTaskCandidateAp(
  options?: StoreTaskListBuildOptions | StoreTaskCandidateApPayload | null
): StoreTaskCandidateApPayload {
  const opts: StoreTaskListBuildOptions =
    options && typeof options === 'object' && 'planningMode' in options
      ? (options as StoreTaskListBuildOptions)
      : { planningMode: true, candidateAp: options as StoreTaskCandidateApPayload | null };

  if (!opts.planningMode) {
    return { ...EMPTY_STORE_TASK_CANDIDATE_AP };
  }

  return normalizeStoreTaskCandidateBs(opts.candidateAp) ?? { ...EMPTY_STORE_TASK_CANDIDATE_AP };
}

/** 由場域 candidateBs 列組裝 storeTask `bsList.candidateBs`（規劃模式）。 */
export function buildStoreTaskCandidateBsFromFieldRows(
  rows: CandidateBsFieldRow[],
  antennaMeta?: { id?: number; frequency?: number }
): StoreTaskCandidateBsPayload {
  const antId = Number(antennaMeta?.id);
  const freq = Number(antennaMeta?.frequency);

  const position = (rows ?? []).map((row) => ({
    id: row.candidateId ?? row.seq,
    coordinate: [Number(row?.x ?? 0), Number(row?.y ?? 0), Number(row?.z ?? 0)],
    installation: storeTaskInstallationValue(row?.installation),
    floorId: 1,
  }));

  return {
    position,
    antenna: {
      id: position.length && Number.isInteger(antId) && antId > 0 ? [antId] : [],
      frequency: position.length && Number.isFinite(freq) && freq > 0 ? [freq] : [],
    },
  };
}

export function buildStoreTaskApListV2(
  wifiRows: ExistingBsFieldRow[],
  options?: StoreTaskListBuildOptions
): Record<string, unknown> {
  return {
    defaultAp: buildApListDefaultApV2FromRows(wifiRows, { wifiBand: options?.wifiBand }),
    candidateAp: resolveStoreTaskCandidateAp(options),
  };
}

export function normalizeStoreTaskApList(
  raw: unknown,
  options?: Pick<StoreTaskListBuildOptions, 'planningMode'>
): Record<string, unknown> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaultApSource = Array.isArray(source['defaultAp']) ? source['defaultAp'] : [];
  const candidateRaw =
    source['candidateAp'] && typeof source['candidateAp'] === 'object'
      ? (source['candidateAp'] as StoreTaskCandidateApPayload)
      : null;
  const candidateAp = resolveStoreTaskCandidateAp({
    planningMode: options?.planningMode ?? true,
    candidateAp: candidateRaw,
  });
  return {
    defaultAp: defaultApSource.map((item, index) => {
      const row = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
      const parsedId = Number(row['id']);
      const antennaSource = Array.isArray(row['antenna']) ? row['antenna'] : [];
      return {
        id: Number.isFinite(parsedId) ? parsedId : index + 1,
        floorId: Number(row['floorId'] ?? 1),
        protocol: DEFAULT_WIFI_PROTOCOL,
        color: Array.isArray(row['color']) ? row['color'] : [...DEFAULT_WIFI_DISPLAY_COLOR],
        position: row['position'] ?? [0, 0, 0],
        txPower: Number(row['txPower'] ?? (row['params'] as Record<string, unknown>)?.['txPower'] ?? 0),
        powerUnit: String(row['powerUnit'] ?? (row['params'] as Record<string, unknown>)?.['powerUnit'] ?? 'dbm'),
        params: sanitizeStoreTaskApParams(row['params']),
        antenna: antennaSource.map((ant, ai) => normalizeStoreTaskAntennaInBs(ant, ai)),
      };
    }),
    candidateAp,
  };
}

export function isWifiExistingBsRow(row: ExistingBsFieldRow): boolean {
  return isWifiExistingBsProtocol(row?.protocol);
}

export function partitionExistingBsRowsByProtocol(rows: ExistingBsFieldRow[]): {
  cellularRows: ExistingBsFieldRow[];
  wifiRows: ExistingBsFieldRow[];
} {
  const cellularRows: ExistingBsFieldRow[] = [];
  const wifiRows: ExistingBsFieldRow[] = [];
  for (const row of rows ?? []) {
    if (isWifiExistingBsRow(row)) {
      wifiRows.push(row);
    } else {
      cellularRows.push(row);
    }
  }
  return { cellularRows, wifiRows };
}

/** 將任意 payload 項目收斂為 yaml 嚴格 `defaultBs` 項目。 */
export function normalizeStoreTaskDefaultBsItem(item: unknown, index: number): Record<string, unknown> {
  const raw = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
  const parsedId = Number(raw['id'] ?? raw['ID']);
  const floorId = Number(raw['floorId'] ?? 1);
  const color =
    Array.isArray(raw['color']) && raw['color'].length > 0
      ? [...(raw['color'] as unknown[])]
      : [...DEFAULT_DISPLAY_COLOR];
  const antennaSource = Array.isArray(raw['antenna']) ? raw['antenna'] : [];

  const paramsRaw = raw['params'] && typeof raw['params'] === 'object'
    ? (raw['params'] as Record<string, unknown>)
    : {};

  return pickStrictStoreTaskDefaultBsItem({
    id: Number.isFinite(parsedId) ? parsedId : index + 1,
    floorId: Number.isFinite(floorId) ? floorId : 1,
    protocol: normalizeStoreTaskBsProtocol(raw['protocol']),
    color,
    position: raw['position'] ?? [0, 0, 0],
    txPower: Number(raw['txPower'] ?? paramsRaw['txPower'] ?? 0),
    powerUnit: String(raw['powerUnit'] ?? paramsRaw['powerUnit'] ?? 'dbm'),
    params: sanitizeStoreTaskBsParams(raw['params']),
    antenna: antennaSource.map((ant, ai) => normalizeStoreTaskAntennaInBs(ant, ai)),
  });
}

/** yaml 嚴格 `bsList.candidateBs`（僅 position / antenna）。 */
export function normalizeStoreTaskCandidateBs(candidate: unknown): StoreTaskCandidateBsPayload | null {
  if (!candidate || typeof candidate !== 'object') return null;
  const raw = candidate as Record<string, unknown>;
  const position = (Array.isArray(raw['position']) ? raw['position'] : [])
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const pos = entry as Record<string, unknown>;
      if (pos['xM'] != null || pos['latitude'] != null) return { ...pos };
      const coordinate = Array.isArray(pos['coordinate']) ? pos['coordinate'] : null;
      if (!coordinate || coordinate.length < 3) return null;
      const row: Record<string, unknown> = {
        ...(pos['id'] != null && { id: Number(pos['id']) }),
        coordinate: [
          Number(coordinate[0] ?? 0),
          Number(coordinate[1] ?? 0),
          Number(coordinate[2] ?? 0),
        ],
        installation: storeTaskInstallationValue(pos['installation']),
        floorId: Number(pos['floorId'] ?? 1),
      };
      return row;
    })
    .filter((entry): entry is Record<string, unknown> => !!entry);

  const antennaRaw =
    raw['antenna'] && typeof raw['antenna'] === 'object'
      ? (raw['antenna'] as Record<string, unknown>)
      : {};
  const antenna = {
    id: (Array.isArray(antennaRaw['id']) ? antennaRaw['id'] : typeof antennaRaw['modelId'] === 'number' ? [antennaRaw['modelId']] : [])
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v)),
    frequency: (Array.isArray(antennaRaw['frequency']) ? antennaRaw['frequency'] : typeof antennaRaw['frequency'] === 'number' ? [antennaRaw['frequency']] : [])
      .map((v) => Number(v))
      .filter((v) => Number.isFinite(v)),
  };

  const payload: StoreTaskCandidateBsPayload = { position, antenna };
  return hasStoreTaskCandidateBsData(payload) ? payload : null;
}

/** v2 `bsList.defaultBs` from store rows（僅 5G / LTE）；returns `[]` when no BS. */
export function buildBsListDefaultBsV2FromRows(
  rows: ExistingBsFieldRow[],
  options?: { fiveGBand?: string | null }
): Record<string, unknown>[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const { cellularRows } = partitionExistingBsRowsByProtocol(rows);
  return cellularRows.map((row, index) =>
    buildStoreTaskDefaultBsItemFromRow(row, index, { fiveGBand: options?.fiveGBand })
  );
}

export type StoreTaskCandidateBsPayload = {
  position: unknown[];
  antenna: { id: number[]; frequency: number[] };
};

/** storeTask `bsList.candidateBs` 是否有實際候選資料 */
export function hasStoreTaskCandidateBsData(
  candidate: StoreTaskCandidateBsPayload | null | undefined
): boolean {
  if (!candidate || typeof candidate !== 'object') return false;
  const positions = Array.isArray(candidate.position) ? candidate.position : [];
  const antIds = Array.isArray(candidate?.antenna?.id) ? candidate.antenna.id : [];
  const frequencies = Array.isArray(candidate?.antenna?.frequency) ? candidate.antenna.frequency : [];
  return positions.length > 0 || antIds.length > 0 || frequencies.length > 0;
}

/**
 * 組裝 v2 storeTask `bsList`：5G/LTE → defaultBs；candidateBs 僅規劃模式帶資料。
 */
export function buildStoreTaskBsListV2(
  existingBsRows: ExistingBsFieldRow[],
  options?: StoreTaskListBuildOptions
): Record<string, unknown> {
  const { cellularRows } = partitionExistingBsRowsByProtocol(existingBsRows);
  return {
    defaultBs: buildBsListDefaultBsV2FromRows(cellularRows, { fiveGBand: options?.fiveGBand }),
    candidateBs: resolveStoreTaskCandidateBs(options),
  };
}

/** 最終送出前將 `bsList` 收斂為 yaml 允許欄位。 */
export function normalizeStoreTaskBsList(
  raw: unknown,
  options?: Pick<StoreTaskListBuildOptions, 'planningMode'>
): Record<string, unknown> {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const defaultBsSource = Array.isArray(source['defaultBs']) ? source['defaultBs'] : [];
  const candidate = resolveStoreTaskCandidateBs({
    planningMode: options?.planningMode ?? true,
    candidateBs: normalizeStoreTaskCandidateBs(source['candidateBs']),
  });
  return {
    defaultBs: defaultBsSource.map((item, index) => normalizeStoreTaskDefaultBsItem(item, index)),
    candidateBs: candidate,
  };
}

export function buildBsListDefaultBsFromRows(
  rows: ExistingBsFieldRow[]
): LegacyBsListRow[] {
  // [BS_POLLUTION] serializerInput for buildBsListDefaultBsFromRows
    if (!Array.isArray(rows) || rows.length === 0) return [];
  const result = rows.map((row, index) => buildLegacyDefaultBsItemFromRow(row, index));
  // [BS_POLLUTION] serializerOutput for buildBsListDefaultBsFromRows
    return result;
}
