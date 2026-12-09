/** 新建專案／編輯頁「網路種類」與 storeTask `field.defaultPathLossModel` 對齊 */
export type ProjectNetworkType = '5G' | 'WiFi' | '5G+WiFi';

export interface DefaultPathLossModel {
  '5g': number;
  wifi: number;
}

export function normalizeProjectNetworkType(raw: unknown): ProjectNetworkType {
  const value = String(raw ?? '5G').trim();
  if (value === 'WiFi' || value === 'Wi-Fi' || value.toLowerCase() === 'wifi') {
    return 'WiFi';
  }
  if (value === '5G+WiFi' || value === '5G + Wi-Fi' || value === '5G+Wi-Fi') {
    return '5G+WiFi';
  }
  return '5G';
}

/** storeTask `map.protocol` — 後端／DB 使用 Wi-Fi、5G + Wi-Fi，非前端 ProjectNetworkType。 */
export function toStoreTaskMapProtocol(raw: unknown): string {
  switch (normalizeProjectNetworkType(raw)) {
    case 'WiFi':
      return 'Wi-Fi';
    case '5G+WiFi':
      return '5G + Wi-Fi';
    case '5G':
    default:
      return '5G';
  }
}

/** 依網路種類產生預設 PathLossModel ID（啟用協定為 1，未啟用為 -1）。 */
export function buildDefaultPathLossModelForNetwork(
  network: ProjectNetworkType
): DefaultPathLossModel {
  switch (network) {
    case 'WiFi':
      return { '5g': -1, wifi: 1 };
    case '5G+WiFi':
      return { '5g': 1, wifi: 1 };
    case '5G':
    default:
      return { '5g': 1, wifi: -1 };
  }
}

export function normalizeDefaultPathLossModel(
  raw: Partial<DefaultPathLossModel> | null | undefined,
  network: ProjectNetworkType
): DefaultPathLossModel {
  const base = buildDefaultPathLossModelForNetwork(network);
  const fiveG = Number(raw?.['5g']);
  const wifi = Number(raw?.wifi);

  return {
    '5g': Number.isFinite(fiveG) ? fiveG : base['5g'],
    wifi: Number.isFinite(wifi) ? wifi : base.wifi,
  };
}

/** 分區衰減等仍使用單一 numeric id 時，取第一個啟用中的模型 ID。 */
export function primaryPathLossModelId(model: DefaultPathLossModel): number {
  if (model['5g'] > 0) return model['5g'];
  if (model.wifi > 0) return model.wifi;
  return 1;
}

export function is5gPathLossEnabled(network: ProjectNetworkType): boolean {
  return network === '5G' || network === '5G+WiFi';
}

export function isWifiPathLossEnabled(network: ProjectNetworkType): boolean {
  return network === 'WiFi' || network === '5G+WiFi';
}

export function formatPathLossModelOptionLabel(name: string, isDefault?: boolean, defaultLabel = '預設'): string {
  const trimmed = String(name ?? '').trim() || '—';
  return isDefault ? `(${defaultLabel}) ${trimmed}` : trimmed;
}
