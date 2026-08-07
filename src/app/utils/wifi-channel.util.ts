/** Wi-Fi 通道編號與中心頻率 (MHz) 對照（依場域 wifiBand） */

import {
  build5GhzChannels,
  build6GhzChannels,
  buildHaLowChannels,
  normalizeWifiFieldBand,
  type WifiFieldBand,
} from './radio-band-options.util';

const CHANNEL_24GHZ: Record<number, number> = {
  1: 2412, 2: 2417, 3: 2422, 4: 2427, 5: 2432, 6: 2437, 7: 2442,
  8: 2447, 9: 2452, 10: 2457, 11: 2462, 12: 2467, 13: 2472,
};

function build5GhzChannelMap(): Record<number, number> {
  const map: Record<number, number> = {};
  for (const ch of build5GhzChannels()) {
    map[ch] = 5000 + 5 * ch;
  }
  return map;
}

function build6GhzChannelMap(): Record<number, number> {
  const map: Record<number, number> = {};
  for (const ch of build6GhzChannels()) {
    map[ch] = 5950 + 5 * ch;
  }
  return map;
}

/** HaLow / 900MHz：以通道近似中心頻率（供 runtime 頻率欄位使用） */
function buildHaLowChannelMap(): Record<number, number> {
  const map: Record<number, number> = {};
  for (const ch of buildHaLowChannels()) {
    map[ch] = 900 + ch;
  }
  return map;
}

const CHANNEL_5GHZ = build5GhzChannelMap();
const CHANNEL_6GHZ = build6GhzChannelMap();
const CHANNEL_900MHZ = buildHaLowChannelMap();

const CHANNEL_MAP_BY_BAND: Record<WifiFieldBand, Record<number, number>> = {
  '2.4GHz': CHANNEL_24GHZ,
  '5GHz': CHANNEL_5GHZ,
  '6GHz': CHANNEL_6GHZ,
  '900MHz': CHANNEL_900MHZ,
};

/** 無 wifiBand 時的回退對照：2.4G 覆蓋與 6G 重疊之通道號；不含 900M（需帶 band） */
const ALL_CHANNELS = {
  ...CHANNEL_6GHZ,
  ...CHANNEL_5GHZ,
  ...CHANNEL_24GHZ,
};

function channelMapForBand(wifiBand?: string | null): Record<number, number> {
  return CHANNEL_MAP_BY_BAND[normalizeWifiFieldBand(wifiBand)];
}

export function wifiFrequencyToChannel(
  frequencyMHz: number,
  wifiBand?: string | null
): number | null {
  const freq = Number(frequencyMHz);
  if (!Number.isFinite(freq) || freq <= 0) return null;

  const map = wifiBand != null && String(wifiBand).trim() !== ''
    ? channelMapForBand(wifiBand)
    : ALL_CHANNELS;

  let bestChannel: number | null = null;
  let bestDelta = Infinity;
  for (const [ch, f] of Object.entries(map)) {
    const delta = Math.abs(f - freq);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestChannel = Number(ch);
    }
  }
  return bestDelta <= 10 ? bestChannel : null;
}

export function wifiChannelToFrequency(
  channel: number,
  wifiBand?: string | null
): number | null {
  const ch = Number(channel);
  if (!Number.isFinite(ch)) return null;

  if (wifiBand != null && String(wifiBand).trim() !== '') {
    return channelMapForBand(wifiBand)[ch] ?? null;
  }

  return ALL_CHANNELS[ch] ?? null;
}

/** @deprecated 請改用 getWifiChannelOptionsByBand；保留相容舊呼叫（依 protocol 粗分） */
export function getWifiChannelOptions(wifiProtocol?: string): Array<{ value: number; label: string }> {
  const protocol = String(wifiProtocol ?? '').trim();
  if (protocol === 'HaLow') {
    return getWifiChannelOptionsByBand('900MHz');
  }
  if (protocol === 'Wi-Fi 6E') {
    return getWifiChannelOptionsByBand('6GHz');
  }
  return getWifiChannelOptionsByBand('5GHz');
}

export function getWifiChannelOptionsByBand(
  wifiBand?: string | null
): Array<{ value: number; label: string }> {
  const band = normalizeWifiFieldBand(wifiBand);
  const channels = Object.keys(CHANNEL_MAP_BY_BAND[band]).map(Number).sort((a, b) => a - b);
  return channels.map((value) => ({ value, label: String(value) }));
}

export function resolveWifiFrequency(
  channel: number,
  fallbackMHz = 5180,
  wifiBand?: string | null
): number {
  return wifiChannelToFrequency(channel, wifiBand) ?? fallbackMHz;
}
