import { AntennaApiDto } from '../models/antenna/antenna.api.dto';
import { isWifiAntennaName } from './radio-band-options.util';

export function positiveResourceId(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function firstResourceId(rows: unknown[], ...keys: string[]): number | null {
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const key of keys) {
      const id = positiveResourceId((row as Record<string, unknown>)[key]);
      if (id !== null) return id;
    }
  }
  return null;
}

export function selectDefaultAntenna(list: AntennaApiDto[], preferWifi?: boolean): AntennaApiDto | null {
  const candidates = list.filter(a => a && positiveResourceId(a.antennaID) !== null);
  const matched = preferWifi === undefined ? [] : candidates.filter(a => isWifiAntennaName(a.antennaName) === preferWifi);
  const pool = matched.length ? matched : candidates;
  return pool.find(a => a.property === 'default' || ['default', 'system'].includes(String(a.user).toLowerCase())) ?? pool[0] ?? null;
}
