/** 依場域 wifiBand / 5G band 產生 AP／基站參數表單選項 */
import { WIFI_CHANNEL_CENTERS, type WifiApiBand } from './wifi-channel-table';

export type WifiFieldBand = '2.4GHz' | '5GHz' | '6GHz' | '900MHz';
export type FiveGFieldBand = 'n1' | 'n41' | 'n78' | 'n79' | 'n257' | 'n258';

export type SelectOptionNumber = { value: number; label: string };
export type SelectOptionString = { value: string; label: string };

function wifiModulationsUpTo(
  max: '64-QAM' | '256-QAM' | '1024-QAM' | '4096-QAM'
): SelectOptionString[] {
  const all = [
    'BPSK',
    'QPSK',
    '16-QAM',
    '64-QAM',
    '256-QAM',
    '1024-QAM',
    '4096-QAM',
  ] as const;
  const end = all.indexOf(max);
  return toStringOptions([...all.slice(0, end + 1)]);
}

const NR_MODULATION: SelectOptionString[] = [
  { value: '64QAM-table', label: '64QAM-table' },
  { value: '256QAM-table', label: '256QAM-table' },
  { value: '64QAM-table-lowSE', label: '64QAM-table-lowSE' },
];

const LAYER_OPTIONS_POWER_OF_TWO: SelectOptionNumber[] = [
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 4, label: '4' },
  { value: 8, label: '8' },
];

function toNumberOptions(values: number[]): SelectOptionNumber[] {
  return values.map((value) => ({ value, label: String(value) }));
}

function toStringOptions(values: string[]): SelectOptionString[] {
  return values.map((value) => ({ value, label: value }));
}

export function normalizeWifiFieldBand(raw: string | null | undefined): WifiFieldBand {
  const value = String(raw ?? '').trim();
  if (value === '2.4GHz' || value === '2.4G') return '2.4GHz';
  if (value === '5GHz' || value === '5G') return '5GHz';
  if (value === '6GHz' || value === '6G') return '6GHz';
  if (value === '900MHz' || value === '900M' || value === '900') return '900MHz';
  return '5GHz';
}

export function normalizeFiveGFieldBand(raw: string | null | undefined): FiveGFieldBand {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'n1' || value === 'n41') return value;
  if (value === 'n79') return 'n79';
  if (value === 'n257') return 'n257';
  if (value === 'n258') return 'n258';
  return 'n78';
}

export function isFr2FiveGBand(band: FiveGFieldBand): boolean {
  return band === 'n257' || band === 'n258';
}

export function wifiFieldBandToApiBand(band: WifiFieldBand): WifiApiBand {
  switch (band) {
    case '2.4GHz':
      return '2.4G';
    case '6GHz':
      return '6G';
    case '900MHz':
      return '900M';
    case '5GHz':
    default:
      return '5G';
  }
}

export interface WifiProtocolDependentOptions {
  bandwidths: SelectOptionNumber[];
  channels: SelectOptionString[];
  spatialStreams: SelectOptionNumber[];
  guardIntervals: SelectOptionNumber[];
  modulations: SelectOptionString[];
}

export interface WifiBandFormOptions extends WifiProtocolDependentOptions {
  protocols: SelectOptionString[];
}

export function getWifiProtocolsForBand(wifiBandRaw?: string | null): SelectOptionString[] {
  switch (normalizeWifiFieldBand(wifiBandRaw)) {
    case '2.4GHz':
      return toStringOptions(['Wi-Fi 4', 'Wi-Fi 6', 'Wi-Fi 6E', 'Wi-Fi 7']);
    case '6GHz':
      return toStringOptions(['Wi-Fi 6E', 'Wi-Fi 7']);
    case '900MHz':
      return toStringOptions(['HaLow']);
    case '5GHz':
    default:
      return toStringOptions(['Wi-Fi 4', 'Wi-Fi 5', 'Wi-Fi 6', 'Wi-Fi 6E', 'Wi-Fi 7']);
  }
}

export function normalizeWifiProtocolForBand(
  wifiBandRaw: string | null | undefined,
  protocolRaw: string | null | undefined
): string {
  const protocols = getWifiProtocolsForBand(wifiBandRaw);
  return ensureOptionValue(String(protocolRaw ?? '').trim(), protocols, protocols[0]?.value);
}

/** Resolve the width before reading its channels, including after a band change. */
export function getWifiProtocolDependentOptions(
  wifiBandRaw?: string | null,
  protocolRaw?: string | null,
  bandwidth?: number
): WifiProtocolDependentOptions {
  const band = normalizeWifiFieldBand(wifiBandRaw);
  const protocol = normalizeWifiProtocolForBand(band, protocolRaw);
  const table = WIFI_CHANNEL_CENTERS[wifiFieldBandToApiBand(band)];
  const bandwidths = toNumberOptions(Object.keys(table).map(Number));
  const width = ensureOptionValue(Number(bandwidth), bandwidths);
  const wifi7 = protocol === 'Wi-Fi 7';
  const wifi6 = protocol === 'Wi-Fi 6' || protocol === 'Wi-Fi 6E';
  return {
    bandwidths,
    channels: toStringOptions(Object.keys(table[width])),
    spatialStreams: toNumberOptions(rangeInclusive(1, wifi7 ? 16 : wifi6 ? 8 : 4)),
    guardIntervals: toNumberOptions(wifi7 || wifi6 ? [800, 1600, 3200, 0] : [400, 800]),
    modulations: wifiModulationsUpTo(
      wifi7 ? '4096-QAM' : wifi6 ? '1024-QAM' : protocol === 'Wi-Fi 4' ? '64-QAM' : '256-QAM'
    ),
  };
}

export function getWifiBandFormOptions(
  wifiBandRaw?: string | null,
  protocolRaw?: string | null,
  bandwidth?: number
): WifiBandFormOptions {
  return {
    protocols: getWifiProtocolsForBand(wifiBandRaw),
    ...getWifiProtocolDependentOptions(wifiBandRaw, protocolRaw, bandwidth),
  };
}

export interface NrBandFormOptions {
  subcarrierSpacings: SelectOptionNumber[];
  bandwidths: SelectOptionNumber[];
  layers: SelectOptionNumber[];
  modulations: SelectOptionString[];
}

// Same active carriers as self-planning-3d/src/radio-tables/3gpp.json.
// Existing sites use band-specific limits. Planning settings only require positive NRB.
type Widths = Record<number, number[]>;
const fr2: Widths = { 60: [50, 100, 200], 120: [50, 100, 200, 400] };
const fr1: Widths = {
  15: [3, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50],
  30: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100],
  60: [10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100],
};
const candidateFr2: Widths = { ...fr2, 480: [400, 800, 1600], 960: [400, 800, 1600, 2000] };
function fr1Band(low: number[], high: number[]): Widths {
  return { 15: low, 30: high, 60: high };
}
const widths: Record<FiveGFieldBand, Widths> = {
  n1: fr1Band([5, 10, 15, 20, 25, 30, 40, 45, 50], [10, 15, 20, 25, 30, 40, 45, 50]),
  n41: fr1Band(fr1[15].slice(1), fr1[60]),
  n78: fr1Band([10, 15, 20, 25, 30, 40, 50], [10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100]),
  n79: fr1Band([10, 20, 30, 40, 50], [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]),
  n257: fr2, n258: fr2,
};
// The task API stores centre frequencies in MHz at kHz precision.
export function carrierMHz(value: unknown): number {
  return Math.round(Number(value) * 1000) / 1000;
}

export function nrFrequencyRange(band: FiveGFieldBand, uplink = false): number[] {
  return {
    n1: uplink ? [1920, 1980] : [2110, 2170], n41: [2496, 2690],
    n78: [3300, 3800], n79: [4400, 5000], n257: [26500, 29500], n258: [24250, 27500],
  }[band];
}

export function planningWidths(frequency: number): Widths {
  if (frequency >= 410 && frequency <= 7125) return fr1;
  if (frequency >= 24250 && frequency <= 71000) return candidateFr2;
  return {};
}

export function getNrBandFormOptions(fiveGBandRaw?: string | null, scs?: number): NrBandFormOptions {
  const table = widths[normalizeFiveGFieldBand(fiveGBandRaw)];
  const spacings = Object.keys(table).map(Number);
  return {
    subcarrierSpacings: toNumberOptions(spacings),
    bandwidths: toNumberOptions(table[scs ?? spacings[0]] ?? []),
    layers: LAYER_OPTIONS_POWER_OF_TWO,
    modulations: NR_MODULATION,
  };
}

function rangeInclusive(start: number, end: number): number[] {
  const out: number[] = [];
  for (let v = start; v <= end; v += 1) out.push(v);
  return out;
}

export function ensureOptionValue<T>(
  current: T,
  options: Array<{ value: T }>,
  fallback?: T
): T {
  if (options.some((opt) => opt.value === current)) return current;
  if (fallback !== undefined && options.some((opt) => opt.value === fallback)) return fallback;
  return options[0]?.value ?? current;
}

/** Legacy catalog entries without protocol metadata. */
export function isWifiAntennaName(name: string | null | undefined): boolean {
  return /wi[-_ ]?fi/i.test(String(name ?? ''));
}

export function matchesAntennaNetworkKind(
  name: string | null | undefined,
  isWifiMode: boolean,
  protocol?: string | null,
): boolean {
  const kind = String(protocol ?? '').trim().toLowerCase().replace(/[-_ ]/g, '');
  if (kind === 'wifi' || kind === 'wlan') return isWifiMode;
  if (kind === '5g' || kind === 'nr') return !isWifiMode;
  return isWifiAntennaName(name) === isWifiMode;
}

/** UI antennaMode(default|custom) → API property(default|customized) */
export function antennaModeToProperty(mode: 'default' | 'custom' | string): 'default' | 'customized' {
  return mode === 'default' ? 'default' : 'customized';
}
