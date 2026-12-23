/** The API channel is an identifier, including compound keys and Auto-channel. */
import { wifiFieldBandToApiBand, normalizeWifiFieldBand } from './radio-band-options.util';
import { WIFI_CHANNEL_CENTERS } from './wifi-channel-table';

function channelMap(wifiBand: string, bandwidth: number): Record<string, number> {
  const band = wifiFieldBandToApiBand(normalizeWifiFieldBand(wifiBand));
  return WIFI_CHANNEL_CENTERS[band][bandwidth] ?? {};
}

/** Legacy records without a channel can supply a centre frequency instead. */
export function wifiFrequencyToChannel(
  frequencyMHz: number,
  wifiBand: string,
  bandwidth: number
): string | null {
  if (!Number.isFinite(frequencyMHz) || frequencyMHz <= 0) return null;
  // A centre shared by 1+5 and 5+1 cannot tell us the original primary channel.
  const matches = Object.entries(channelMap(wifiBand, bandwidth))
    .filter(([key, center]) => key !== 'Auto-channel' && center === frequencyMHz);
  return matches.length === 1 ? matches[0][0] : null;
}

export function wifiChannelToFrequency(
  channel: string | number,
  wifiBand: string,
  bandwidth: number
): number | null {
  const center = channelMap(wifiBand, bandwidth)[String(channel)];
  return typeof center === 'number' ? center : null;
}

export function resolveWifiFrequency(
  channel: string,
  fallbackMHz: number,
  wifiBand: string,
  bandwidth: number
): number {
  return wifiChannelToFrequency(channel, wifiBand, bandwidth) ?? fallbackMHz;
}
