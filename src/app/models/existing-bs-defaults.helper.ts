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

const DEFAULT_TDD_DL = {
  frequency: DEFAULT_FREQUENCY,
  bandwidth: DEFAULT_BANDWIDTH,
  scs: DEFAULT_SCS,
  mcsTable: DEFAULT_DL_MCS_TABLE,
  mimo: DEFAULT_MIMO,
};

const DEFAULT_TDD_UL = {
  frequency: DEFAULT_FREQUENCY,
  bandwidth: DEFAULT_BANDWIDTH,
  scs: DEFAULT_SCS,
  mcsTable: DEFAULT_UL_MCS_TABLE,
  mimo: DEFAULT_MIMO,
};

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

export function getDefaultRadioConfig(): ExistingBsRadioConfig {
  return {
    txPower: DEFAULT_TX_POWER,
    powerUnit: DEFAULT_POWER_UNIT,
    noiseFigure: DEFAULT_NOISE_FIGURE,
    band: DEFAULT_BAND,
    duplex: {
      isTdd: true,
      isFdd: false,
      tddParam: {
        frameRatio: DEFAULT_FRAME_RATIO,
        dl: { ...DEFAULT_TDD_DL },
        ul: { ...DEFAULT_TDD_UL },
      },
    },
  };
}

/**
 * Derive antennaRuntime from antenna.availableFrequencies[0] and ports[0].
 * Falls back to defaults when antenna is null or has no frequencies/ports.
 */
export function getDefaultAntennaRuntime(
  antenna?: AntennaApiDto | null
): ExistingBsAntennaRuntime {
  const af: AvailableFrequencyDto | undefined = antenna?.availableFrequencies?.[0];
  const port: PortDto | undefined = af?.ports?.[0];
  return {
    selectedFrequency: af?.frequency ?? DEFAULT_FREQUENCY,
    selectedFrequencyId: af?.frequencyId ?? null,
    selectedPortId: port?.portId ?? null,
    selectedPortName: port?.portName ?? '',
    selectedPortGain: port?.portGain ?? 0,
  };
}

/**
 * Build all optional field defaults for a new ExistingBsFieldRow.
 * Pass antenna when creating a row so antennaRuntime is derived from it.
 */
export function getExistingBsFieldDefaults(antenna?: AntennaApiDto | null): {
  protocol: string;
  displayConfig: ExistingBsDisplayConfig;
  placementConfig: ExistingBsPlacementConfig;
  radioConfig: ExistingBsRadioConfig;
  antennaRuntime: ExistingBsAntennaRuntime;
} {
  return {
    protocol: DEFAULT_PROTOCOL,
    displayConfig: getDefaultDisplayConfig(),
    placementConfig: getDefaultPlacementConfig(),
    radioConfig: getDefaultRadioConfig(),
    antennaRuntime: getDefaultAntennaRuntime(antenna),
  };
}

/** Wi-Fi AP 放置預設（場域 existingBs 與 apList 共用） */
export function getWifiExistingBsFieldDefaults(antenna?: AntennaApiDto | null): {
  protocol: string;
  displayConfig: ExistingBsDisplayConfig;
  placementConfig: ExistingBsPlacementConfig;
  radioConfig: ExistingBsRadioConfig;
  antennaRuntime: ExistingBsAntennaRuntime;
  wifiProtocol: string;
  wifiBandwidth: number;
  wifiChannel: number;
  wifiMimo: number;
  guardInterval: string;
  wifiModulation: string;
} {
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
      band: '',
      duplex: { isTdd: false, isFdd: false, fddParam: {} },
    },
    antennaRuntime: {
      ...getDefaultAntennaRuntime(antenna ?? null),
      selectedFrequency: DEFAULT_WIFI_FREQUENCY,
    },
    wifiProtocol: DEFAULT_WIFI_PROTOCOL_LABEL,
    wifiBandwidth: DEFAULT_WIFI_BANDWIDTH,
    wifiChannel: 36,
    wifiMimo: DEFAULT_WIFI_MIMO,
    guardInterval: '800ns',
    wifiModulation: '64-QAM',
  };
}

export function isWifiExistingBsProtocol(raw: unknown): boolean {
  const value = String(raw ?? '').trim();
  return value === 'Wi-Fi' || value === 'WiFi' || value.toLowerCase() === 'wifi';
}
