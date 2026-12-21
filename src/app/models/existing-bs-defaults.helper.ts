/**
 * ExistingBsFieldRow default values helper
 * Centralized defaults; do not scatter values in placement logic.
 */

import {
  AntennaApiDto,
  AvailableFrequencyDto,
  PortDto,
} from './antenna/antenna.api.dto';
import type {
  ExistingBsDisplayConfig,
  ExistingBsPlacementConfig,
  ExistingBsRadioConfig,
  ExistingBsAntennaRuntime,
} from './field-domain.model';
import {
  ensureOptionValue,
  getNrBandFormOptions,
  getWifiBandFormOptions,
  isFr2FiveGBand,
  normalizeFiveGFieldBand,
  normalizeWifiFieldBand,
  wifiFieldBandToApiBand,
  type FiveGFieldBand,
  type WifiFieldBand,
} from '../utils/radio-band-options.util';
import { resolveWifiFrequency } from '../utils/wifi-channel.util';

/* ================== Default Values (system defaults) ================== */

export const DEFAULT_PROTOCOL = '5G';
export const DEFAULT_WIFI_PROTOCOL = 'Wi-Fi';

export const DEFAULT_WIFI_DISPLAY_COLOR: [string, string] = [
  'hsl(200,75%,42%)',
  'hsl(200,75%,22%)',
];

export const DEFAULT_WIFI_INSTALLATION = 'Ceiling';
export const DEFAULT_WIFI_FREQUENCY = 5180;
export const DEFAULT_WIFI_BANDWIDTH = 80;
export const DEFAULT_WIFI_MIMO = 2;
export const DEFAULT_WIFI_PROTOCOL_LABEL = 'Wi-Fi 6';

export const DEFAULT_DISPLAY_COLOR: [string, string] = [
  'hsl(100,98%,68%)',
  'hsl(100,98%,48%)',
];

export const DEFAULT_INSTALLATION = 'Customized';

export const DEFAULT_ANGLE = { theta: 0, phi: 0, fixed: false } as const;

export const DEFAULT_TX_POWER = 24;
export const DEFAULT_POWER_UNIT = 'dbm';
export const DEFAULT_NOISE_FIGURE = 0;
export const DEFAULT_BAND = 'n79';
export const DEFAULT_FREQUENCY = 4850;
export const DEFAULT_BANDWIDTH = 100;
export const DEFAULT_SCS = 30;
export const DEFAULT_FRAME_RATIO = 70;
export const DEFAULT_UL_MCS_TABLE = '64QAM-table';
export const DEFAULT_DL_MCS_TABLE = '256QAM-table';
export const DEFAULT_MIMO = 1;

/* ================== Helper Functions ================== */

export function getDefaultDisplayConfig(): ExistingBsDisplayConfig {
  return {
    color: [...DEFAULT_DISPLAY_COLOR],
  };
}

export function getDefaultPlacementConfig(): ExistingBsPlacementConfig {
  return {
    installation: DEFAULT_INSTALLATION,
    angle: { ...DEFAULT_ANGLE },
  };
}

export function getDefaultRadioConfig(fiveGBandRaw?: string | null): ExistingBsRadioConfig {
  const band = normalizeFiveGFieldBand(fiveGBandRaw ?? DEFAULT_BAND);
  const radio = resolveFiveGRadioDefaults(band);
  return {
    txPower: DEFAULT_TX_POWER,
    powerUnit: DEFAULT_POWER_UNIT,
    noiseFigure: DEFAULT_NOISE_FIGURE,
    band,
    duplex: {
      isTdd: band !== 'n1',
      isFdd: band === 'n1',
      [band === 'n1' ? 'fddParam' : 'tddParam']: {
        frameRatio: DEFAULT_FRAME_RATIO,
        dl: {
          frequency: radio.frequency,
          bandwidth: radio.bandwidth,
          scs: radio.subcarrierSpacing,
          mcsTable: radio.dlModulation,
          mimo: radio.dlLayers,
        },
        ul: {
          frequency: band === 'n1' ? 1950 : radio.frequency,
          bandwidth: radio.bandwidth,
          scs: radio.subcarrierSpacing,
          mcsTable: radio.ulModulation,
          mimo: radio.ulLayers,
        },
      },
    },
  };
}

/**
 * Derive antennaRuntime from antenna.availableFrequencies[0] and ports[0].
 * Falls back to defaults when antenna is null or has no frequencies/ports.
 */
export function getDefaultAntennaRuntime(
  antenna?: AntennaApiDto | null,
  fallbackFrequency = DEFAULT_FREQUENCY
): ExistingBsAntennaRuntime {
  const af: AvailableFrequencyDto | undefined = antenna?.availableFrequencies?.[0];
  const port: PortDto | undefined = af?.ports?.[0];
  return {
    selectedFrequency: af?.frequency ?? fallbackFrequency,
    selectedFrequencyId: af?.frequencyId ?? null,
    selectedPortId: port?.portId ?? null,
    selectedPortName: port?.portName ?? '',
    selectedPortGain: port?.portGain ?? 0,
  };
}

export function defaultCenterFrequencyForFiveGBand(bandRaw?: string | null): number {
  const band = normalizeFiveGFieldBand(bandRaw ?? DEFAULT_BAND);
  return { n1: 2140, n41: 2600, n78: 3600, n79: 4700, n257: 28000, n258: 26000 }[band];
}

export function resolveFiveGRadioDefaults(fiveGBandRaw?: string | null): {
  band: FiveGFieldBand;
  frequency: number;
  subcarrierSpacing: number;
  bandwidth: number;
  ulLayers: number;
  dlLayers: number;
  ulModulation: string;
  dlModulation: string;
} {
  const band = normalizeFiveGFieldBand(fiveGBandRaw ?? DEFAULT_BAND);
  const preferredScs = isFr2FiveGBand(band) ? 120 : 30;
  const opts = getNrBandFormOptions(band, preferredScs);
  const preferredBw = isFr2FiveGBand(band) ? 100 : 50;
  const preferredLayers = 1;

  const subcarrierSpacing = ensureOptionValue(
    preferredScs,
    opts.subcarrierSpacings,
    opts.subcarrierSpacings[0]?.value
  );
  const bandwidth = ensureOptionValue(
    preferredBw,
    opts.bandwidths,
    opts.bandwidths[0]?.value
  );
  const layers = ensureOptionValue(
    preferredLayers,
    opts.layers,
    opts.layers[0]?.value
  );
  const ulModulation = ensureOptionValue(
    DEFAULT_UL_MCS_TABLE,
    opts.modulations,
    opts.modulations[0]?.value
  );
  const dlModulation = ensureOptionValue(
    DEFAULT_DL_MCS_TABLE,
    opts.modulations,
    opts.modulations[0]?.value
  );

  return {
    band,
    frequency: defaultCenterFrequencyForFiveGBand(band),
    subcarrierSpacing,
    bandwidth,
    ulLayers: layers,
    dlLayers: layers,
    ulModulation,
    dlModulation,
  };
}

export function resolveWifiRadioDefaults(wifiBandRaw?: string | null): {
  wifiBand: WifiFieldBand;
  apiBand: string;
  wifiProtocol: string;
  wifiBandwidth: number;
  wifiChannel: number;
  wifiMimo: number;
  guardInterval: number;
  wifiModulation: string;
  frequency: number;
} {
  const wifiBand = normalizeWifiFieldBand(wifiBandRaw ?? '5GHz');
  const protocols = getWifiBandFormOptions(wifiBand).protocols;
  const preferredProtocol =
    wifiBand === '900MHz'
      ? 'HaLow'
      : wifiBand === '6GHz'
        ? 'Wi-Fi 6'
        : wifiBand === '2.4GHz'
          ? 'Wi-Fi 6'
          : 'Wi-Fi 6';
  const wifiProtocol = ensureOptionValue(
    preferredProtocol,
    protocols,
    protocols[0]?.value ?? DEFAULT_WIFI_PROTOCOL_LABEL
  );
  const opts = getWifiBandFormOptions(wifiBand, wifiProtocol);
  const wifiBandwidth =
    opts.bandwidths.find((o) => o.value === 20)?.value ??
    opts.bandwidths[0]?.value ??
    DEFAULT_WIFI_BANDWIDTH;
  const wifiChannel =
    opts.channels.find((o) => o.value === (wifiBand === '2.4GHz' ? 6 : wifiBand === '5GHz' ? 36 : 5))
      ?.value ??
    opts.channels[0]?.value ??
    36;
  const wifiMimo = ensureOptionValue(
    Math.min(
      DEFAULT_WIFI_MIMO,
      opts.spatialStreams[opts.spatialStreams.length - 1]?.value ?? DEFAULT_WIFI_MIMO
    ),
    opts.spatialStreams,
    opts.spatialStreams[0]?.value
  );
  const guardInterval = ensureOptionValue(
    800,
    opts.guardIntervals,
    opts.guardIntervals[0]?.value
  );
  const wifiModulation = ensureOptionValue(
    '64-QAM',
    opts.modulations,
    opts.modulations[0]?.value
  );
  const frequency = resolveWifiFrequency(wifiChannel, DEFAULT_WIFI_FREQUENCY, wifiBand);

  return {
    wifiBand,
    apiBand: wifiFieldBandToApiBand(wifiBand),
    wifiProtocol,
    wifiBandwidth,
    wifiChannel,
    wifiMimo,
    guardInterval,
    wifiModulation,
    frequency,
  };
}

/**
 * Build all optional field defaults for a new ExistingBsFieldRow.
 * Pass antenna when creating a row so antennaRuntime is derived from it.
 */
export function getExistingBsFieldDefaults(
  antenna?: AntennaApiDto | null,
  fiveGBandRaw?: string | null
): {
  protocol: string;
  displayConfig: ExistingBsDisplayConfig;
  placementConfig: ExistingBsPlacementConfig;
  radioConfig: ExistingBsRadioConfig;
  antennaRuntime: ExistingBsAntennaRuntime;
  txPower: number;
  txPowerUnit: 'dBm';
  noiseFigure: number;
  centerFrequency: number;
  subcarrierSpacing: number;
  bandwidth: number;
  ulLayers: number;
  dlLayers: number;
  ulModulation: string;
  dlModulation: string;
} {
  const radio = resolveFiveGRadioDefaults(fiveGBandRaw);
  return {
    protocol: DEFAULT_PROTOCOL,
    displayConfig: getDefaultDisplayConfig(),
    placementConfig: getDefaultPlacementConfig(),
    radioConfig: getDefaultRadioConfig(radio.band),
    antennaRuntime: getDefaultAntennaRuntime(antenna, radio.frequency),
    txPower: DEFAULT_TX_POWER,
    txPowerUnit: 'dBm',
    noiseFigure: DEFAULT_NOISE_FIGURE,
    centerFrequency: radio.frequency,
    subcarrierSpacing: radio.subcarrierSpacing,
    bandwidth: radio.bandwidth,
    ulLayers: radio.ulLayers,
    dlLayers: radio.dlLayers,
    ulModulation: radio.ulModulation,
    dlModulation: radio.dlModulation,
  };
}

/** Wi-Fi AP 放置預設（場域 existingBs 與 apList 共用） */
export function getWifiExistingBsFieldDefaults(
  antenna?: AntennaApiDto | null,
  wifiBandRaw?: string | null
): {
  protocol: string;
  displayConfig: ExistingBsDisplayConfig;
  placementConfig: ExistingBsPlacementConfig;
  radioConfig: ExistingBsRadioConfig;
  antennaRuntime: ExistingBsAntennaRuntime;
  txPower: number;
  txPowerUnit: 'dBm';
  noiseFigure: number;
  wifiProtocol: string;
  wifiBandwidth: number;
  wifiChannel: number;
  wifiMimo: number;
  guardInterval: number;
  wifiModulation: string;
  bandwidth: number;
  centerFrequency: number;
} {
  const wifi = resolveWifiRadioDefaults(wifiBandRaw);
  return {
    protocol: DEFAULT_WIFI_PROTOCOL,
    displayConfig: { color: [...DEFAULT_WIFI_DISPLAY_COLOR] },
    placementConfig: {
      installation: DEFAULT_INSTALLATION,
      angle: { ...DEFAULT_ANGLE },
    },
    radioConfig: {
      txPower: 0,
      powerUnit: DEFAULT_POWER_UNIT,
      noiseFigure: DEFAULT_NOISE_FIGURE,
      band: wifi.apiBand,
      duplex: { isTdd: false, isFdd: false, fddParam: {} },
    },
    antennaRuntime: {
      ...getDefaultAntennaRuntime(antenna ?? null, wifi.frequency),
      selectedFrequency: wifi.frequency,
    },
    txPower: 0,
    txPowerUnit: 'dBm',
    noiseFigure: DEFAULT_NOISE_FIGURE,
    wifiProtocol: wifi.wifiProtocol,
    wifiBandwidth: wifi.wifiBandwidth,
    wifiChannel: wifi.wifiChannel,
    wifiMimo: wifi.wifiMimo,
    guardInterval: wifi.guardInterval,
    wifiModulation: wifi.wifiModulation,
    bandwidth: wifi.wifiBandwidth,
    centerFrequency: wifi.frequency,
  };
}

export function isWifiExistingBsProtocol(raw: unknown): boolean {
  const value = String(raw ?? '').trim().toLowerCase();
  return value === 'wi-fi' || value === 'wifi';
}

export function isAccessPointRow(row: {
  protocol?: unknown;
  objectName?: unknown;
  params?: { wifiProtocol?: unknown };
} | null): boolean {
  return isWifiExistingBsProtocol(row?.protocol)
    || row?.params?.wifiProtocol != null
    || row?.objectName === 'das_antenna';
}

/** Older projects can carry Wi-Fi access points alongside cellular stations in defaultBs. */
export function readProjectStations(input: {
  bsList?: { defaultBs?: unknown };
  apList?: { defaultAp?: unknown };
} | null | undefined) {
  const stations = Array.isArray(input?.bsList?.defaultBs) ? input.bsList.defaultBs : [];
  const aps = Array.isArray(input?.apList?.defaultAp) ? input.apList.defaultAp : [];
  return {
    defaultBs: stations.filter(row => !isAccessPointRow(row)),
    defaultAp: [...aps, ...stations.filter(isAccessPointRow)],
  };
}
