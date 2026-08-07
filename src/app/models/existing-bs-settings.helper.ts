import type { ExistingBsFieldRow } from './field-domain.model';
import {
  DEFAULT_DL_MCS_TABLE,
  DEFAULT_FRAME_RATIO,
  DEFAULT_NOISE_FIGURE,
  DEFAULT_POWER_UNIT,
  DEFAULT_SCS,
  DEFAULT_TX_POWER,
  DEFAULT_UL_MCS_TABLE,
  DEFAULT_WIFI_BANDWIDTH,
  DEFAULT_WIFI_FREQUENCY,
  DEFAULT_WIFI_MIMO,
  DEFAULT_WIFI_PROTOCOL_LABEL,
  isWifiExistingBsProtocol,
  resolveWifiRadioDefaults,
} from './existing-bs-defaults.helper';
import {
  resolveWifiFrequency,
  wifiChannelToFrequency,
  wifiFrequencyToChannel,
} from '../utils/wifi-channel.util';
import {
  ensureOptionValue,
  getWifiBandFormOptions,
  normalizeWifiFieldBand,
  wifiFieldBandToApiBand,
} from '../utils/radio-band-options.util';

export type TxPowerUnitUi = 'dBm' | 'mW';

export interface ExistingBsSettingsConfirmPayload {
  rowId: string;
  isWifi: boolean;

  txPower: number;
  txPowerUnit: TxPowerUnitUi;
  noiseFigure: number;

  antennaMode: 'default' | 'custom';
  antennaId: number | null;
  antennaName: string;
  antennaTypeLabel: string;
  manufacturer: string;

  centerFrequency?: number;
  subcarrierSpacing?: number;
  bandwidth?: number;
  ulLayers?: number;
  dlLayers?: number;
  ulModulation?: string;
  dlModulation?: string;

  wifiProtocol?: string;
  wifiBandwidth?: number;
  wifiChannel?: number;
  wifiMimo?: number;
  guardInterval?: number;
  wifiModulation?: string;

  /** 場域設定頻段（寫回 radioConfig.band 用） */
  wifiBand?: string;
  fiveGBand?: string;
}

/** API guardInterval：number（ns），相容舊版 "800ns" 字串 */
export function parseGuardIntervalNs(value: unknown, fallback = 800): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = String(value ?? '').trim().replace(/ns$/i, '');
  const num = Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

/** Wi-Fi API `band` enum（2.4G / 5G / 6G / 900M） */
export function deriveWifiApiBand(
  channel: number,
  wifiBand?: string | null,
  wifiProtocol?: string | null
): string {
  const bandRaw = String(wifiBand ?? '').trim();
  if (bandRaw === '2.4GHz' || bandRaw === '2.4G') return '2.4G';
  if (bandRaw === '5GHz' || bandRaw === '5G') return '5G';
  if (bandRaw === '6GHz' || bandRaw === '6G') return '6G';
  if (bandRaw === '900MHz' || bandRaw === '900M' || bandRaw === '900') return '900M';

  const protocol = String(wifiProtocol ?? '').trim();
  if (protocol === 'HaLow') return '900M';

  const ch = Number(channel);
  if (!Number.isFinite(ch)) return '5G';
  if (ch >= 1 && ch <= 14) return '2.4G';
  const freq = wifiChannelToFrequency(ch, wifiBand);
  if (freq != null && freq >= 5925) return '6G';
  return '5G';
}

function normalizePowerUnitForApi(unit: string | undefined): string {
  const raw = String(unit ?? 'dBm').trim().toLowerCase();
  if (raw === 'mw' || raw === 'milliwatt') return 'mw';
  if (raw === 'watt' || raw === 'w') return 'watt';
  return 'dbm';
}

function normalizePowerUnitForUi(unit: string | undefined): TxPowerUnitUi {
  const raw = String(unit ?? 'dbm').trim().toLowerCase();
  return raw === 'mw' || raw === 'milliwatt' || raw === 'watt' || raw === 'w' ? 'mW' : 'dBm';
}

function readCellularDuplex(row: ExistingBsFieldRow) {
  const duplex = row.radioConfig?.duplex;
  const tdd = duplex?.tddParam;
  const dl = tdd?.dl;
  const ul = tdd?.ul;
  return { duplex, tdd, dl, ul };
}

/** 天線類型代碼／文案 → 表單顯示用標籤 */
export function resolveAntennaTypeLabel(raw: unknown): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const normalized = text.toLowerCase();
  if (normalized === 'omnidirectional' || text === '全向') return '全向';
  if (normalized === 'directional' || text === '指向') return '指向';
  return text;
}

/** 由 antenna DTO／巢狀 antenna 組出表單 flat 欄位 */
export function resolveAntennaDisplayFieldsFromAntenna(
  antenna: ExistingBsFieldRow['antenna'] | null | undefined
): {
  antennaId: number | null;
  antennaName: string;
  antennaTypeLabel: string;
  manufacturer: string;
} {
  if (!antenna) {
    return { antennaId: null, antennaName: '', antennaTypeLabel: '', manufacturer: '' };
  }
  const idRaw = (antenna as any).antennaID ?? (antenna as any).antennaId ?? null;
  const idNum = idRaw != null ? Number(idRaw) : null;
  return {
    antennaId: Number.isFinite(idNum as number) ? (idNum as number) : null,
    antennaName: String((antenna as any).antennaName ?? (antenna as any).name ?? ''),
    antennaTypeLabel: resolveAntennaTypeLabel(
      (antenna as any).antennaType ?? (antenna as any).type ?? ''
    ),
    manufacturer: String(
      (antenna as any).manufacturer ?? (antenna as any).vendor ?? ''
    ),
  };
}

/** 從 store row 讀取表單初始值（5G / Wi-Fi 共用） */
export function readExistingBsSettingsFromRow(row: ExistingBsFieldRow): ExistingBsSettingsConfirmPayload {
  const isWifi = isWifiExistingBsProtocol(row.protocol);
  const rc = row.radioConfig;
  const fromAntenna = resolveAntennaDisplayFieldsFromAntenna(row.antenna);
  const base = {
    rowId: row.id,
    isWifi,
    txPower: Number(row.txPower ?? rc?.txPower ?? (isWifi ? 0 : DEFAULT_TX_POWER)),
    txPowerUnit: normalizePowerUnitForUi(row.txPowerUnit ?? rc?.powerUnit),
    noiseFigure: Number(row.noiseFigure ?? rc?.noiseFigure ?? DEFAULT_NOISE_FIGURE),
    antennaMode: row.antennaMode ?? 'default',
    antennaId: row.antennaId ?? fromAntenna.antennaId ?? null,
    antennaName: row.antennaName || fromAntenna.antennaName || '',
    antennaTypeLabel: row.antennaTypeLabel || fromAntenna.antennaTypeLabel || '',
    manufacturer: row.manufacturer || fromAntenna.manufacturer || '',
  };

  if (isWifi) {
    const frequency = Number(
      row.antennaRuntime?.selectedFrequency ??
        row.centerFrequency ??
        DEFAULT_WIFI_FREQUENCY
    );
    const channel =
      row.wifiChannel ??
      wifiFrequencyToChannel(frequency) ??
      wifiFrequencyToChannel(DEFAULT_WIFI_FREQUENCY) ??
      36;

    return {
      ...base,
      wifiProtocol: row.wifiProtocol ?? DEFAULT_WIFI_PROTOCOL_LABEL,
      wifiBandwidth: Number(row.wifiBandwidth ?? row.bandwidth ?? DEFAULT_WIFI_BANDWIDTH),
      wifiChannel: channel,
      wifiMimo: Number(row.wifiMimo ?? DEFAULT_WIFI_MIMO),
      guardInterval: parseGuardIntervalNs(row.guardInterval),
      wifiModulation: row.wifiModulation ?? '64-QAM',
    };
  }

  const { dl, ul } = readCellularDuplex(row);
  return {
    ...base,
    centerFrequency: Number(row.centerFrequency ?? dl?.frequency ?? ul?.frequency ?? 3600),
    subcarrierSpacing: Number(row.subcarrierSpacing ?? dl?.scs ?? ul?.scs ?? DEFAULT_SCS),
    bandwidth: Number(row.bandwidth ?? dl?.bandwidth ?? ul?.bandwidth ?? 100),
    ulLayers: Number(row.ulLayers ?? ul?.mimo ?? 1),
    dlLayers: Number(row.dlLayers ?? dl?.mimo ?? 1),
    ulModulation: row.ulModulation ?? ul?.mcsTable ?? DEFAULT_UL_MCS_TABLE,
    dlModulation: row.dlModulation ?? dl?.mcsTable ?? DEFAULT_DL_MCS_TABLE,
  };
}

/** 將表單確認結果寫回 store row（同步 flat 欄位與 radioConfig / antennaRuntime） */
export function buildExistingBsSettingsPatch(
  payload: ExistingBsSettingsConfirmPayload,
  beforeRow: ExistingBsFieldRow | null
): Partial<ExistingBsFieldRow> {
  const powerUnitApi = normalizePowerUnitForApi(payload.txPowerUnit);
  const antennaPatch = {
    ...(beforeRow?.antenna ?? {}),
    antennaID: payload.antennaId ?? beforeRow?.antenna?.antennaID ?? null,
    antennaName: payload.antennaName ?? beforeRow?.antenna?.antennaName ?? '',
  } as ExistingBsFieldRow['antenna'];

  const common: Partial<ExistingBsFieldRow> = {
    txPower: payload.txPower,
    txPowerUnit: payload.txPowerUnit,
    noiseFigure: payload.noiseFigure,
    antennaMode: payload.antennaMode,
    antennaId: payload.antennaId,
    antennaName: payload.antennaName,
    antennaTypeLabel: payload.antennaTypeLabel,
    manufacturer: payload.manufacturer,
    antenna: antennaPatch,
  };

  if (payload.isWifi) {
    const wifiChannel = Number(payload.wifiChannel ?? 36);
    const frequency = resolveWifiFrequency(
      wifiChannel,
      Number(beforeRow?.antennaRuntime?.selectedFrequency ?? DEFAULT_WIFI_FREQUENCY),
      payload.wifiBand
    );
    const wifiBandwidth = Number(payload.wifiBandwidth ?? DEFAULT_WIFI_BANDWIDTH);
    const wifiMimo = Number(payload.wifiMimo ?? DEFAULT_WIFI_MIMO);
    const wifiProtocol = payload.wifiProtocol ?? DEFAULT_WIFI_PROTOCOL_LABEL;
    const apiBand = deriveWifiApiBand(wifiChannel, payload.wifiBand, wifiProtocol);

    return {
      ...common,
      protocol: beforeRow?.protocol ?? 'Wi-Fi',
      wifiProtocol,
      wifiBandwidth,
      wifiChannel,
      wifiMimo,
      guardInterval: parseGuardIntervalNs(payload.guardInterval),
      wifiModulation: payload.wifiModulation ?? '64-QAM',
      bandwidth: wifiBandwidth,
      centerFrequency: frequency,
      radioConfig: {
        txPower: payload.txPower,
        powerUnit: powerUnitApi,
        noiseFigure: payload.noiseFigure,
        band: apiBand,
        duplex: { isTdd: false, isFdd: false, fddParam: {} },
      },
      antennaRuntime: {
        ...(beforeRow?.antennaRuntime ?? {
          selectedFrequencyId: null,
          selectedPortId: null,
          selectedPortName: '',
          selectedPortGain: 0,
        }),
        selectedFrequency: frequency,
      },
    };
  }

  const centerFrequency = Number(payload.centerFrequency ?? 3600);
  const subcarrierSpacing = Number(payload.subcarrierSpacing ?? DEFAULT_SCS);
  const bandwidth = Number(payload.bandwidth ?? 100);
  const ulLayers = Number(payload.ulLayers ?? 1);
  const dlLayers = Number(payload.dlLayers ?? 1);
  const ulModulation = payload.ulModulation ?? DEFAULT_UL_MCS_TABLE;
  const dlModulation = payload.dlModulation ?? DEFAULT_DL_MCS_TABLE;
  const frameRatio =
    beforeRow?.radioConfig?.duplex?.tddParam?.frameRatio ?? DEFAULT_FRAME_RATIO;
  const fiveGBand =
    String(payload.fiveGBand ?? '').trim() ||
    String(beforeRow?.radioConfig?.band ?? '').trim() ||
    'n79';

  return {
    ...common,
    centerFrequency,
    subcarrierSpacing,
    bandwidth,
    ulLayers,
    dlLayers,
    ulModulation,
    dlModulation,
    radioConfig: {
      txPower: payload.txPower,
      powerUnit: powerUnitApi,
      noiseFigure: payload.noiseFigure,
      band: fiveGBand,
      duplex: {
        isTdd: beforeRow?.radioConfig?.duplex?.isTdd ?? true,
        isFdd: beforeRow?.radioConfig?.duplex?.isFdd ?? false,
        tddParam: {
          frameRatio,
          dl: {
            frequency: centerFrequency,
            bandwidth,
            scs: subcarrierSpacing,
            mcsTable: dlModulation,
            mimo: dlLayers,
          },
          ul: {
            frequency: centerFrequency,
            bandwidth,
            scs: subcarrierSpacing,
            mcsTable: ulModulation,
            mimo: ulLayers,
          },
        },
        ...(beforeRow?.radioConfig?.duplex?.isFdd
          ? { fddParam: beforeRow.radioConfig.duplex.fddParam }
          : {}),
      },
    },
    antennaRuntime: {
      ...(beforeRow?.antennaRuntime ?? {
        selectedFrequencyId: null,
        selectedPortId: null,
        selectedPortName: '',
        selectedPortGain: 0,
      }),
      selectedFrequency: centerFrequency,
    },
  };
}

/** 由 store row 組裝 yaml `ApParams`（不含 txPower / powerUnit / frequency） */
export function buildApParamsFromExistingBsRow(
  row: ExistingBsFieldRow,
  options?: { wifiBand?: string | null }
): Record<string, unknown> {
  const rc = row.radioConfig;
  const fieldWifiBand = options?.wifiBand != null && String(options.wifiBand).trim() !== ''
    ? normalizeWifiFieldBand(options.wifiBand)
    : null;
  const defaults = resolveWifiRadioDefaults(fieldWifiBand ?? rc?.band ?? '5GHz');

  const wifiOpts = getWifiBandFormOptions(
    fieldWifiBand ?? defaults.wifiBand,
    row.wifiProtocol ?? defaults.wifiProtocol
  );
  const wifiProtocol = ensureOptionValue(
    String(row.wifiProtocol ?? defaults.wifiProtocol),
    wifiOpts.protocols,
    defaults.wifiProtocol
  );
  const dependent = getWifiBandFormOptions(fieldWifiBand ?? defaults.wifiBand, wifiProtocol);

  const wifiChannel = ensureOptionValue(
    Number(
      row.wifiChannel ??
        wifiFrequencyToChannel(
          Number(row.antennaRuntime?.selectedFrequency ?? row.centerFrequency ?? defaults.frequency),
          fieldWifiBand ?? defaults.wifiBand
        ) ??
        defaults.wifiChannel
    ),
    dependent.channels,
    defaults.wifiChannel
  );
  const wifiBandwidth = ensureOptionValue(
    Number(row.wifiBandwidth ?? row.bandwidth ?? defaults.wifiBandwidth),
    dependent.bandwidths,
    defaults.wifiBandwidth
  );
  const wifiMimo = ensureOptionValue(
    Number(row.wifiMimo ?? defaults.wifiMimo),
    dependent.spatialStreams,
    defaults.wifiMimo
  );
  const guardInterval = ensureOptionValue(
    parseGuardIntervalNs(row.guardInterval, defaults.guardInterval),
    dependent.guardIntervals,
    defaults.guardInterval
  );

  const bandFromRow = String(rc?.band ?? '').trim();
  const band =
    bandFromRow ||
    (fieldWifiBand ? wifiFieldBandToApiBand(fieldWifiBand) : '') ||
    deriveWifiApiBand(wifiChannel, fieldWifiBand, wifiProtocol);

  return {
    noiseFigure: Number(row.noiseFigure ?? rc?.noiseFigure ?? 0),
    wifiProtocol,
    guardInterval,
    wifiMimo,
    band,
    channel: String(wifiChannel),
    bandwidth: wifiBandwidth,
  };
}

/** 由 API `defaultAp` 還原至 store row 欄位（txPower / powerUnit 在外層） */
export function mapApParamsToExistingBsRow(
  params: Record<string, unknown>,
  outer?: Record<string, unknown>
): Partial<ExistingBsFieldRow> {
  const frequency = Number(params['frequency'] ?? DEFAULT_WIFI_FREQUENCY);
  const bandwidth = Number(params['bandwidth'] ?? DEFAULT_WIFI_BANDWIDTH);
  const channelRaw = params['channel'];
  const channelNum =
    channelRaw != null && String(channelRaw).trim() !== ''
      ? Number(channelRaw)
      : wifiFrequencyToChannel(frequency) ?? 36;
  const txPower = Number(outer?.['txPower'] ?? params['txPower'] ?? 0);
  const noiseFigure = Number(params['noiseFigure'] ?? 0);
  const powerUnit = normalizePowerUnitForUi(
    String(outer?.['powerUnit'] ?? params['powerUnit'] ?? 'dbm')
  );
  const resolvedFrequency =
    Number.isFinite(frequency) && frequency > 0
      ? frequency
      : resolveWifiFrequency(channelNum, DEFAULT_WIFI_FREQUENCY);

  return {
    txPower,
    txPowerUnit: powerUnit,
    noiseFigure,
    wifiProtocol: String(params['wifiProtocol'] ?? DEFAULT_WIFI_PROTOCOL_LABEL),
    guardInterval: parseGuardIntervalNs(params['guardInterval']),
    wifiMimo: Number(params['wifiMimo'] ?? DEFAULT_WIFI_MIMO),
    wifiBandwidth: bandwidth,
    wifiChannel: channelNum,
    bandwidth,
    centerFrequency: resolvedFrequency,
    radioConfig: {
      txPower,
      powerUnit: normalizePowerUnitForApi(String(outer?.['powerUnit'] ?? params['powerUnit'] ?? 'dbm')),
      noiseFigure,
      band: String(params['band'] ?? deriveWifiApiBand(channelNum, undefined, String(params['wifiProtocol'] ?? ''))),
      duplex: { isTdd: false, isFdd: false, fddParam: {} },
    },
    antennaRuntime: {
      selectedFrequency: resolvedFrequency,
      selectedFrequencyId: null,
      selectedPortId: null,
      selectedPortName: '',
      selectedPortGain: 0,
    },
  };
}

/** 由 API `defaultBs` 還原至 store row 欄位（txPower / powerUnit 在外層） */
export function mapBsParamsToExistingBsRow(
  params: Record<string, unknown>,
  outer?: Record<string, unknown>
): Partial<ExistingBsFieldRow> {
  const duplex =
    params['duplex'] && typeof params['duplex'] === 'object'
      ? (params['duplex'] as Record<string, unknown>)
      : {};
  const tddParam =
    duplex['tddParam'] && typeof duplex['tddParam'] === 'object'
      ? (duplex['tddParam'] as Record<string, unknown>)
      : {};
  const dl =
    tddParam['dl'] && typeof tddParam['dl'] === 'object'
      ? (tddParam['dl'] as Record<string, unknown>)
      : {};
  const ul =
    tddParam['ul'] && typeof tddParam['ul'] === 'object'
      ? (tddParam['ul'] as Record<string, unknown>)
      : {};

  const centerFrequency = Number(dl['frequency'] ?? ul['frequency'] ?? 3600);
  const subcarrierSpacing = Number(dl['scs'] ?? ul['scs'] ?? DEFAULT_SCS);
  const bandwidth = Number(dl['bandwidth'] ?? ul['bandwidth'] ?? 100);

  const txPower = Number(outer?.['txPower'] ?? params['txPower'] ?? DEFAULT_TX_POWER);
  const powerUnit = normalizePowerUnitForUi(
    String(outer?.['powerUnit'] ?? params['powerUnit'] ?? 'dbm')
  );

  return {
    txPower,
    txPowerUnit: powerUnit,
    noiseFigure: Number(params['noiseFigure'] ?? DEFAULT_NOISE_FIGURE),
    centerFrequency,
    subcarrierSpacing,
    bandwidth,
    ulLayers: Number(ul['mimo'] ?? 1),
    dlLayers: Number(dl['mimo'] ?? 1),
    ulModulation: String(ul['mcsTable'] ?? DEFAULT_UL_MCS_TABLE),
    dlModulation: String(dl['mcsTable'] ?? DEFAULT_DL_MCS_TABLE),
    radioConfig: {
      txPower,
      powerUnit: normalizePowerUnitForApi(String(outer?.['powerUnit'] ?? params['powerUnit'] ?? 'dbm')),
      noiseFigure: Number(params['noiseFigure'] ?? DEFAULT_NOISE_FIGURE),
      band: String(params['band'] ?? 'n79'),
      duplex: {
        isTdd: duplex['isTdd'] !== false,
        isFdd: !!duplex['isFdd'],
        tddParam: tddParam as any,
        fddParam: duplex['fddParam'] as any,
      },
    },
    antennaRuntime: {
      selectedFrequency: centerFrequency,
      selectedFrequencyId: null,
      selectedPortId: null,
      selectedPortName: '',
      selectedPortGain: 0,
    },
  };
}
