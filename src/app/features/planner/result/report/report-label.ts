import type { UiText } from '../../../../utils/ui-text';

// Only format generated labels. Never run project names or data cells through the dictionary.
export function reportLabel(label: string, t: UiText): string {
  if (!/[一-鿿]/.test(label) || t('基站') === '基站') return label;
  const translated = t(label);
  if (translated !== label) return translated;
  const prefix = /^(5G|Wi-Fi) (.+)$/.exec(label);
  if (prefix) return prefix[1] + ' ' + reportLabel(prefix[2], t);
  const parts = label.split(/(　| · )/);
  if (parts.length > 1) return parts.map((part) => reportLabel(part, t)).join('');
  const station = /^(基站|建議基站|既有基站|建議 RIS|RIS|建議AP|既有AP|天線|切面高度|覆蓋門檻) (.+)$/.exec(
    label,
  );
  if (station) return t(station[1]) + ' ' + station[2];
  const map = /^(.+)分布圖$/.exec(label);
  if (map) return t(map[1]) + ' ' + t('分布圖');
  const unit = /^(.+) ([(].+[)])$/.exec(label);
  return unit ? t(unit[1]) + ' ' + unit[2] : label;
}
