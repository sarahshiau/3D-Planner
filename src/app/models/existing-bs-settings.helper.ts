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
} from './existing-bs-defaults.helper';
import {
  resolveWifiFrequency,
  wifiFrequencyToChannel,
} from '../utils/wifi-channel.util';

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
  guardInterval?: string;
  wifiModulation?: string;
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

/** 從 store row 讀取表單初始值（5G / Wi-Fi 共用） */
export function readExistingBsSettingsFromRow(row: ExistingBsFieldRow): ExistingBsSettingsConfirmPayload {
  const isWifi = isWifiExistingBsProtocol(row.protocol);
  const rc = row.radioConfig;
  const base = {
    rowId: row.id,
    isWifi,
    txPower: Number(row.txPower ?? rc?.txPower ?? (isWifi ? 0 : DEFAULT_TX_POWER)),
    txPowerUnit: normalizePowerUnitForUi(row.txPowerUnit ?? rc?.powerUnit),
    noiseFigure: Number(row.noiseFigure ?? rc?.noiseFigure ?? DEFAULT_NOISE_FIGURE),
    antennaMode: row.antennaMode ?? 'default',
    antennaId: row.antennaId ?? row.antenna?.antennaID ?? null,
    antennaName: row.antennaName ?? '',
    antennaTypeLabel: row.antennaTypeLabel ?? '',
    manufacturer: row.manufacturer ?? '',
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
      guardInterval: row.guardInterval ?? '800ns',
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
      Number(beforeRow?.antennaRuntime?.selectedFrequency ?? DEFAULT_WIFI_FREQUENCY)
    );
    const wifiBandwidth = Number(payload.wifiBandwidth ?? DEFAULT_WIFI_BANDWIDTH);
    const wifiMimo = Number(payload.wifiMimo ?? DEFAULT_WIFI_MIMO);

    return {
      ...common,
      protocol: beforeRow?.protocol ?? 'Wi-Fi',
      wifiProtocol: payload.wifiProtocol ?? DEFAULT_WIFI_PROTOCOL_LABEL,
      wifiBandwidth,
      wifiChannel,
      wifiMimo,
      guardInterval: payload.guardInterval ?? '800ns',
      wifiModulation: payload.wifiModulation ?? '64-QAM',
      bandwidth: wifiBandwidth,
      centerFrequency: frequency,
      radioConfig: {
        txPower: payload.txPower,
        powerUnit: powerUnitApi,
        noiseFigure: payload.noiseFigure,
        band: '',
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
      band: beforeRow?.radioConfig?.band ?? 'n79',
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

/** 由 store row 組裝 yaml `ApParams` */
export function buildApParamsFromExistingBsRow(row: ExistingBsFieldRow): Record<string, unknown> {
  const rc = row.radioConfig;
  const frequency = Number(
    row.antennaRuntime?.selectedFrequency ??
      row.centerFrequency ??
      DEFAULT_WIFI_FREQUENCY
  );

  return {
    txPower: Number(row.txPower ?? rc?.txPower ?? 0),
    powerUnit: normalizePowerUnitForApi(row.txPowerUnit ?? rc?.powerUnit),
    noiseFigure: Number(row.noiseFigure ?? rc?.noiseFigure ?? 0),
    wifiProtocol: String(row.wifiProtocol ?? DEFAULT_WIFI_PROTOCOL_LABEL),
    guardInterval: String(row.guardInterval ?? '800ns'),
    wifiMimo: Number(row.wifiMimo ?? DEFAULT_WIFI_MIMO),
    frequency,
    bandwidth: Number(row.wifiBandwidth ?? row.bandwidth ?? DEFAULT_WIFI_BANDWIDTH),
  };
}

/** 由 API `defaultAp.params` 還原至 store row 欄位 */
export function mapApParamsToExistingBsRow(params: Record<string, unknown>): Partial<ExistingBsFieldRow> {
  const frequency = Number(params['frequency'] ?? DEFAULT_WIFI_FREQUENCY);
  const bandwidth = Number(params['bandwidth'] ?? DEFAULT_WIFI_BANDWIDTH);
  const txPower = Number(params['txPower'] ?? 0);
  const noiseFigure = Number(params['noiseFigure'] ?? 0);
  const powerUnit = normalizePowerUnitForUi(String(params['powerUnit'] ?? 'dbm'));

  return {
    txPower,
    txPowerUnit: powerUnit,
    noiseFigure,
    wifiProtocol: String(params['wifiProtocol'] ?? DEFAULT_WIFI_PROTOCOL_LABEL),
    guardInterval: String(params['guardInterval'] ?? '800ns'),
    wifiMimo: Number(params['wifiMimo'] ?? DEFAULT_WIFI_MIMO),
    wifiBandwidth: bandwidth,
    bandwidth,
    wifiChannel: wifiFrequencyToChannel(frequency) ?? undefined,
    centerFrequency: frequency,
    radioConfig: {
      txPower,
      powerUnit: normalizePowerUnitForApi(String(params['powerUnit'] ?? 'dbm')),
      noiseFigure,
      band: '',
      duplex: { isTdd: false, isFdd: false, fddParam: {} },
    },
    antennaRuntime: {
      selectedFrequency: frequency,
      selectedFrequencyId: null,
      selectedPortId: null,
      selectedPortName: '',
      selectedPortGain: 0,
    },
  };
}

/** 由 API `defaultBs.params` 還原至 store row 欄位 */
export function mapBsParamsToExistingBsRow(params: Record<string, unknown>): Partial<ExistingBsFieldRow> {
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

  return {
    txPower: Number(params['txPower'] ?? DEFAULT_TX_POWER),
    txPowerUnit: normalizePowerUnitForUi(String(params['powerUnit'] ?? 'dbm')),
    noiseFigure: Number(params['noiseFigure'] ?? DEFAULT_NOISE_FIGURE),
    centerFrequency,
    subcarrierSpacing,
    bandwidth,
    ulLayers: Number(ul['mimo'] ?? 1),
    dlLayers: Number(dl['mimo'] ?? 1),
    ulModulation: String(ul['mcsTable'] ?? DEFAULT_UL_MCS_TABLE),
    dlModulation: String(dl['mcsTable'] ?? DEFAULT_DL_MCS_TABLE),
    radioConfig: {
      txPower: Number(params['txPower'] ?? DEFAULT_TX_POWER),
      powerUnit: normalizePowerUnitForApi(String(params['powerUnit'] ?? 'dbm')),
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
