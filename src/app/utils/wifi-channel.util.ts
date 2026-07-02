/** Wi-Fi 通道編號與中心頻率 (MHz) 對照 */

const CHANNEL_24GHZ: Record<number, number> = {
  1: 2412, 2: 2417, 3: 2422, 4: 2427, 5: 2432, 6: 2437, 7: 2442,
  8: 2447, 9: 2452, 10: 2457, 11: 2462, 12: 2467, 13: 2472, 14: 2484,
};

const CHANNEL_5GHZ: Record<number, number> = {
  32: 5160, 36: 5180, 40: 5200, 44: 5220, 48: 5240,
  52: 5260, 56: 5280, 60: 5300, 64: 5320,
  100: 5500, 104: 5520, 108: 5540, 112: 5560, 116: 5580, 120: 5600,
  124: 5620, 128: 5640, 132: 5660, 136: 5680, 140: 5700, 144: 5720,
  149: 5745, 153: 5765, 157: 5785, 161: 5805, 165: 5825,
};

function build6GhzChannelMap(): Record<number, number> {
  const map: Record<number, number> = {};
  for (let ch = 1; ch <= 233; ch += 4) {
    map[ch] = 5950 + 5 * ch;
  }
  return map;
}

const CHANNEL_6GHZ = build6GhzChannelMap();

const ALL_CHANNELS = { ...CHANNEL_24GHZ, ...CHANNEL_5GHZ, ...CHANNEL_6GHZ };

export function wifiFrequencyToChannel(frequencyMHz: number): number | null {
  const freq = Number(frequencyMHz);
  if (!Number.isFinite(freq) || freq <= 0) return null;

  let bestChannel: number | null = null;
  let bestDelta = Infinity;
  for (const [ch, f] of Object.entries(ALL_CHANNELS)) {
    const delta = Math.abs(f - freq);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestChannel = Number(ch);
    }
  }
  return bestDelta <= 10 ? bestChannel : null;
}

export function wifiChannelToFrequency(channel: number): number | null {
  const ch = Number(channel);
  if (!Number.isFinite(ch)) return null;
  return ALL_CHANNELS[ch] ?? null;
}

export function getWifiChannelOptions(wifiProtocol?: string): Array<{ value: number; label: string }> {
  const protocol = String(wifiProtocol ?? '').trim();
  let channels: number[];

  if (protocol === 'HaLow') {
    channels = Object.keys(CHANNEL_24GHZ).map(Number);
  } else if (protocol === 'Wi-Fi 6E' || protocol === 'Wi-Fi 7') {
    channels = [
      ...Object.keys(CHANNEL_24GHZ).map(Number),
      ...Object.keys(CHANNEL_5GHZ).map(Number),
      ...Object.keys(CHANNEL_6GHZ).map(Number),
    ];
  } else {
    channels = [
      ...Object.keys(CHANNEL_24GHZ).map(Number),
      ...Object.keys(CHANNEL_5GHZ).map(Number),
    ];
  }

  return channels.map((value) => ({ value, label: String(value) }));
}

export function resolveWifiFrequency(channel: number, fallbackMHz = 5180): number {
  return wifiChannelToFrequency(channel) ?? fallbackMHz;
}
