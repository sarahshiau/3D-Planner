import { invertAzimuth } from '../../../utils/api-coordinate.util';
import { sourceText, type UiText } from '../../../utils/ui-text';
import type { ResultProtocolKey } from '../../../utils/result-payload.util';
import { isAccessPointRow, type readProjectStations } from '../../../models/existing-bs-defaults.helper';
import type { ExistingBsFieldRow } from '../../../models/field-domain.model';

export type ObjectInfoItemVm = {
  label: string;
  value: string;
};

export type BsObjectRowVm = {
  id: number;
  rowId?: string | null;
  title: string;
  type: 'default' | 'candidate';
  items: ObjectInfoItemVm[];
};

export type RisObjectRowVm = {
  id: number;
  rowId?: string | null;
  /** 在來源陣列中的位置。同型號 RIS 的 id / risID 會重複，不能拿來對場景物件。 */
  listIndex?: number | null;
  rawPosition?: unknown;
  title: string;
  type: 'default' | 'candidate';
  items: ObjectInfoItemVm[];
};

export type TerminalObjectRowVm = {
  id: number;
  title: string;
  type: 'default' | 'candidate';
  items: ObjectInfoItemVm[];
};

export type ObjectCardSelectPayload = {
  objectKind: 'bs' | 'ris';
  sourceType: 'default' | 'candidate';
  displayTitle: string;
  backendId: number | null;
  rowId?: string | null;
  rowIndex?: number | null;
  /** API 原始 position，同型號多面 RIS 以此對回場景。 */
  rawPosition?: unknown;
};

export type ObjectPanelCardVm = {
  title: string;
  items: ObjectInfoItemVm[];
  withAccent: boolean;
  selectPayload?: ObjectCardSelectPayload | null;
  cardKey?: string | null;
};

export const objectPanelLabels = {
  bs: {
    bsId: '基站位置',
    power: '功率',
    centerFrequency: '中心頻率',
    scs: '子載波間距',
    bandwidth: '頻寬',
    ulMcs: '上行調變能力',
    dlMcs: '下行調變能力',
    ulMimo: '上行資料串流層數',
    dlMimo: '下行資料串流層數',
  },
  ris: {
    id: '編號',
    position: '位置',
    insHorizontal: '方位角（正東為 0°，逆時針）',
    insVertical: '天頂角（正上方為 0°，水平為 90°）',
    frequencyBand: '支援頻段 (MHz)',
    elementNumber: '元件數量',
    elementSize: '元件尺寸 (mm)',
    incHorizontalRange: '入射水平角範圍',
    incVerticalRange: '入射垂直角範圍',
    refHorizontal: '反射水平角',
    refVertical: '反射垂直角',
    type: 'RIS 類型',
    manufacturer: '廠商',
    material: '材質',
    energy: '功耗',
    cost: '成本',
  },
  ue: {
    signalQuality: '訊號品質',
    signalStrength: '訊號強度',
  },
} as const;

function normalizeObjectPanelFieldLabel(label: string): string {
  const bs = objectPanelLabels.bs;
  const map: Record<string, string> = {
    'Tx Power': bs.power,
    'DL Params': bs.dlMcs,
    'UL Params': bs.ulMcs,
    發射功率: bs.power,
    下行參數: bs.dlMcs,
    上行參數: bs.ulMcs,
    Position: objectPanelLabels.ris.position,
    Angle: objectPanelLabels.ris.frequencyBand,
    位置: objectPanelLabels.ris.position,
    角度: objectPanelLabels.ris.frequencyBand,
    'Signal Quality': objectPanelLabels.ue.signalQuality,
    'Signal Strength': objectPanelLabels.ue.signalStrength,
  };
  return map[label] ?? label;
}

function resolveBsCardTitle(row: BsObjectRowVm): string {
  const t = String(row.title ?? '').trim();
  if (!t || t === '—') {
    if (row.id != null && row.id >= 0) return `基站 ${row.id}`;
    return '基站 —';
  }
  return row.title;
}

function resolveRisCardTitle(row: RisObjectRowVm): string {
  const t = String(row.title ?? '').trim();
  if (!t || t === '—') {
    if (row.id != null && row.id >= 0) return `RIS ${row.id}`;
    return 'RIS —';
  }
  return row.title;
}

function buildObjectCardKeyFromPayload(
  payload: ObjectCardSelectPayload | null | undefined,
  fallbackTitle: string,
): string {
  if (!payload) return fallbackTitle;
  const index = payload.rowIndex != null ? `#${payload.rowIndex}` : '';
  return `${payload.objectKind}:${payload.sourceType}:${payload.rowId ?? payload.backendId ?? fallbackTitle}${index}`;
}

export function buildResultBsCard(row: BsObjectRowVm): ObjectPanelCardVm {
  const title = resolveBsCardTitle(row);
  const payload: ObjectCardSelectPayload = {
    objectKind: 'bs',
    sourceType: row.type,
    displayTitle: title,
    backendId: row.id ?? null,
    rowId: row.rowId != null ? String(row.rowId) : null,
    rowIndex: null,
  };
  return {
    title,
    items: row.items.map((i) => ({
      label: normalizeObjectPanelFieldLabel(i.label),
      value: i.value,
    })),
    withAccent: true,
    cardKey: buildObjectCardKeyFromPayload(payload, title),
    selectPayload: payload,
  };
}

export function buildResultRisCard(row: RisObjectRowVm): ObjectPanelCardVm {
  const payload: ObjectCardSelectPayload = {
    objectKind: 'ris',
    sourceType: row.type,
    displayTitle: resolveRisCardTitle(row),
    backendId: row.id ?? null,
    rowId: row.rowId != null ? String(row.rowId) : null,
    rowIndex: row.listIndex ?? null,
    rawPosition: row.rawPosition ?? null,
  };
  return {
    title: resolveRisCardTitle(row),
    items: row.items.map((i) => ({
      label: normalizeObjectPanelFieldLabel(i.label),
      value: i.value,
    })),
    withAccent: true,
    cardKey: buildObjectCardKeyFromPayload(payload, resolveRisCardTitle(row)),
    selectPayload: payload,
  };
}

interface RadioDirection {
  frequency?: unknown;
  scs?: unknown;
  bandwidth?: unknown;
  mcsTable?: unknown;
  mimo?: unknown;
}

interface RadioDuplex {
  tddParam?: { dl?: RadioDirection; ul?: RadioDirection };
  fddParam?: { dl?: RadioDirection; ul?: RadioDirection };
}

interface RadioParams {
  duplex?: RadioDuplex;
  txPower?: unknown;
  dlFrequency?: unknown;
  ulFrequency?: unknown;
  scs?: unknown;
  bandwidth?: unknown;
  dlMcsTable?: unknown;
  ulMcsTable?: unknown;
  dlMimo?: unknown;
  ulMimo?: unknown;
}

interface ResultBsInputRow {
  id?: unknown;
  ID?: unknown;
  txPower?: unknown;
  power?: unknown;
  params?: RadioParams;
}

interface ResultBsCardData {
  localize?: UiText;
  protocol: ResultProtocolKey;
  input: { bsSetting?: RadioParams; txPower?: unknown } | null;
  inputRows: readonly ResultBsInputRow[];
  location(): string;
  antennaLocations?: string[];
  antennaIds?: number[];
}

export function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function safeText(value: unknown, fallback = '—'): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : fallback;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : fallback;
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  return fallback;
}

export function formatWithUnit(value: unknown, unit: string, precision = 0): string {
  const num = asFiniteNumber(value);
  if (num === null) return '—';
  return `${num.toFixed(precision)} ${unit}`;
}

export function pickNumericId(row: any, fallbackIndex?: number): number {
  if (row != null && typeof row === 'object') {
    for (const key of ['id', 'ID', 'risID', 'bsID'] as const) {
      const n = asFiniteNumber(row[key]);
      if (n !== null) return Math.trunc(n);
    }
  }
  return fallbackIndex !== undefined ? fallbackIndex + 1 : 1;
}

export function resolveBsId(row: any): number | null {
  if (!row || typeof row !== 'object') return null;
  for (const key of ['apId', 'apID', 'seq', 'bsId', 'bsID', 'id', 'ID'] as const) {
    const n = asFiniteNumber(row[key]);
    if (n !== null) return Math.trunc(n);
  }
  return null;
}

export function findFieldStationInResult(
  row: ExistingBsFieldRow,
  stations: ReturnType<typeof readProjectStations>,
) {
  const suffix = typeof row.id === 'string' && row.id.match(/_(\d+)$/);
  if (!suffix) return undefined;
  const id = Number(suffix[1]);
  const rows = isAccessPointRow(row) ? stations.defaultAp : stations.defaultBs;
  return rows.find((station) => resolveBsId(station) === id);
}

export function risSpecObjects(row: any): any[] {
  if (!row || typeof row !== 'object') return [];
  const bags = [row, row.params, row.ris, row.profile, row.meta, row.detail, row.spec];
  const out: any[] = [];
  for (const x of bags) {
    if (x != null && typeof x === 'object') out.push(x);
  }
  return out;
}

export function pickFirstScalarString(row: any, keys: string[]): string {
  for (const o of risSpecObjects(row)) {
    for (const k of keys) {
      const v = (o as any)[k];
      if (v === null || v === undefined) continue;
      if (typeof v === 'string') {
        const t = v.trim();
        if (t) return t;
      }
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      if (typeof v === 'boolean') return v ? 'true' : 'false';
    }
  }
  return '—';
}

function formatAngleRange(range: unknown): string {
  if (!Array.isArray(range) || range.length < 2) return '—';
  const a = asFiniteNumber(range[0]);
  const b = asFiniteNumber(range[1]);
  if (a === null || b === null) return '—';
  return `${a} ~ ${b}`;
}

function resolveBsTitle(row: any, localize: UiText, wifi = false): string {
  const explicit = row?.title ?? row?.name;
  if (explicit != null && String(explicit).trim() !== '' && String(explicit).trim() !== '—') {
    return String(explicit).trim();
  }
  const id = resolveBsId(row);
  return localize(wifi ? 'AP {{id}}' : '基站 {{id}}', { id: id ?? '—' });
}

function formatBsMimoLayer(value: unknown): string {
  const n = asFiniteNumber(value);
  if (n !== null) return String(Math.trunc(n));
  if (typeof value === 'string') {
    const t = value.trim();
    if (t) return t;
  }
  return '—';
}

function resolveRisTitle(row: any, rowIndex?: number): string {
  for (const c of [row?.risName, row?.name, row?.title, row?.displayName, row?.label]) {
    if (c != null && String(c).trim() !== '') return String(c).trim();
  }
  // seq = instance 序號（若 API 有回傳）
  const seq = asFiniteNumber(row?.seq);
  if (seq !== null) return `RIS ${seq}`;
  const instId = asFiniteNumber(row?.id ?? row?.ID ?? row?.entityId);
  if (instId !== null && instId > 0) return 'RIS ' + instId;
  if (rowIndex !== undefined) return 'RIS ' + (rowIndex + 1);
  // risID 為 model 型號 ID，多個 instance 會重複，僅作最後手段
  const rid = asFiniteNumber(row?.risID);
  if (rid !== null) return `RIS ${rid}`;
  return 'RIS —';
}

function resolveRisFrequencyText(row: any, inputLteBand?: string): string {
  for (const o of risSpecObjects(row)) {
    const raw = (o as any).frequency ?? (o as any).supportedFrequency ?? (o as any).freq;
    if (Array.isArray(raw) && raw.length >= 2) {
      const a = asFiniteNumber(raw[0]);
      const b = asFiniteNumber(raw[1]);
      if (a !== null && b !== null) return `${a} ~ ${b} MHz`;
      const sa = String(raw[0]).trim();
      const sb = String(raw[1]).trim();
      if (sa && sb) return `${sa} ~ ${sb} MHz`;
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return `${raw} MHz`;
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  }
  const bandStr = pickFirstScalarString(row, [
    'supportedBand',
    'band',
    'lteBand',
    'frequencyBand',
    'bandName',
  ]);
  if (bandStr !== '—') return bandStr;
  const lte = inputLteBand != null ? String(inputLteBand).trim() : '';
  if (lte) return lte;
  return '—';
}

function resolveRisElementNumberText(row: any): string {
  for (const o of risSpecObjects(row)) {
    const v = (o as any).elementNumber ?? (o as any).elementCount ?? (o as any).numberOfElements;
    if (Array.isArray(v) && v.length >= 2) {
      return `${v[0]} X ${v[1]}`;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const r = asFiniteNumber((v as any).rows ?? (v as any).row);
      const c = asFiniteNumber((v as any).cols ?? (v as any).col ?? (v as any).columns);
      if (r !== null && c !== null) return `${r} X ${c}`;
    }
    const n = asFiniteNumber(v);
    if (n !== null) return String(Math.trunc(n));
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '—';
}

function resolveRisElementSizeText(row: any): string {
  for (const o of risSpecObjects(row)) {
    const v =
      (o as any).elementSize ?? (o as any).elementDimension ?? (o as any).unitSize ?? (o as any).cellSize;
    if (Array.isArray(v) && v.length >= 2) {
      return `${v[0]} x ${v[1]} mm`;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const w = asFiniteNumber((v as any).width ?? (v as any).w);
      const h = asFiniteNumber((v as any).height ?? (v as any).h);
      if (w !== null && h !== null) return `${w} x ${h} mm`;
    }
    const n = asFiniteNumber(v);
    if (n !== null) return String(n);
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '—';
}

function resolveBsRadio(row: ResultBsInputRow, data: ResultBsCardData) {
  const id = resolveBsId(row);
  const input = id == null ? null : findInputDefaultBsById(id, data.inputRows);

  function direction(key: 'dl' | 'ul') {
    const radio: RadioDirection = {};
    // A chosen station can carry flat fields, whereas saved input uses duplex.
    for (const params of [row.params, input?.params, data.input?.bsSetting]) {
      if (!params) continue;
      const nested = (params.duplex?.tddParam ?? params.duplex?.fddParam)?.[key];
      radio.frequency ??= nested?.frequency ?? params[`${key}Frequency`];
      radio.scs ??= nested?.scs ?? params.scs;
      radio.bandwidth ??= nested?.bandwidth ?? params.bandwidth;
      radio.mcsTable ??= nested?.mcsTable ?? params[`${key}McsTable`];
      radio.mimo ??= nested?.mimo ?? params[`${key}Mimo`];
    }
    return radio;
  }
  return { dl: direction('dl'), ul: direction('ul') };
}

function radioValue(value: unknown, unit: string): string {
  const text = safeText(value);
  return text === '—' ? text : `${text} ${unit}`;
}

function resolveBsTxPower(row: any, data: ResultBsCardData): unknown {
  const direct = row?.txPower ?? row?.power ?? row?.params?.txPower;

  if (direct != null && direct !== '') return direct;

  const id = resolveBsId(row);
  if (id != null) {
    const inputBs = findInputDefaultBsById(id, data.inputRows);
    const p = inputBs?.txPower ?? inputBs?.power ?? inputBs?.params?.txPower;
    if (p != null && p !== '') return p;
  }

  const input = data.input;
  const globalTxPower = input?.txPower;
  if (globalTxPower != null && globalTxPower !== '') return globalTxPower;

  return null;
}

export function buildBsObjectRowVm(
  row: any,
  type: BsObjectRowVm['type'],
  data: ResultBsCardData,
): BsObjectRowVm | null {
  if (!row) return null;
  const idNum = resolveBsId(row) ?? -1;
  const L = objectPanelLabels.bs;
  const idShown = resolveBsId(row);
  const isWifi =
    row?.apId != null ||
    row?.apID != null ||
    row?.protocol === 'Wi-Fi' ||
    row?.params?.wifiProtocol != null ||
    data.protocol === 'Wi-Fi';
  const localize = data.localize ?? sourceText;
  const locations = [
    ...(row.installKind === 'das'
      ? []
      : [{ label: isWifi ? 'AP 位置' : '基站位置', value: data.location() }]),
    ...(data.antennaLocations ?? []).map((value, index) => ({
      label: localize('天線 {{id}} 位置', {
        id: data.antennaIds?.[index] ?? row.antenna?.[index]?.id ?? index + 1,
      }),
      value,
    })),
  ];

  if (isWifi) {
    const freq = asFiniteNumber(row?.params?.frequency);
    const bw = asFiniteNumber(row?.params?.bandwidth);
    const mimo = asFiniteNumber(row?.params?.wifiMimo);
    return {
      id: idNum,
      rowId:
        row?.rowId != null
          ? String(row.rowId)
          : row?.fieldRowId != null
            ? String(row.fieldRowId)
            : row?.id != null
              ? String(row.id)
              : row?.ID != null
                ? String(row.ID)
                : null,
      title: resolveBsTitle(row, localize, true),
      type,
      items: [
        { label: 'AP編號', value: idShown != null ? String(idShown) : '—' },
        ...locations,
        { label: L.power, value: formatWithUnit(resolveBsTxPower(row, data), 'dBm') },
        {
          label: L.centerFrequency,
          value: freq != null ? `${freq} MHz` : '—',
        },
        {
          label: L.bandwidth,
          value: bw != null ? `${bw} MHz` : '—',
        },
        {
          label: 'Wi-Fi 協定',
          value: safeText(row?.params?.wifiProtocol),
        },
        {
          label: 'MIMO',
          value: mimo != null ? String(mimo) : '—',
        },
      ],
    };
  }

  const { dl, ul } = resolveBsRadio(row, data);
  return {
    id: idNum,
    rowId:
      row?.rowId != null
        ? String(row.rowId)
        : row?.fieldRowId != null
          ? String(row.fieldRowId)
          : row?.id != null
            ? String(row.id)
            : row?.ID != null
              ? String(row.ID)
              : row?.bsID != null
                ? String(row.bsID)
                : null,
    title: resolveBsTitle(row, localize),
    type,
    items: [
      ...locations,
      { label: L.power, value: formatWithUnit(resolveBsTxPower(row, data), 'dBm') },
      { label: L.centerFrequency, value: radioValue(dl.frequency ?? ul.frequency, 'MHz') },
      { label: L.scs, value: radioValue(dl.scs ?? ul.scs, 'KHz') },
      { label: L.bandwidth, value: radioValue(dl.bandwidth ?? ul.bandwidth, 'MHz') },
      { label: L.ulMcs, value: safeText(ul.mcsTable) },
      { label: L.dlMcs, value: safeText(dl.mcsTable) },
      { label: L.ulMimo, value: formatBsMimoLayer(ul.mimo) },
      { label: L.dlMimo, value: formatBsMimoLayer(dl.mimo) },
    ],
  };
}

/** Result cards and hover use API axes, while the editor stores clockwise azimuth and down-tilt. */
export function risDisplayAngles(
  row?: {
    angle?: { phiDeg?: number; thetaDeg?: number };
    insHorizontal?: number;
    insVertical?: number;
    installationHorizontal?: number;
    installationVertical?: number;
  } | null,
) {
  const horizontal = asFiniteNumber(row?.insHorizontal ?? row?.installationHorizontal);
  const vertical = asFiniteNumber(row?.insVertical ?? row?.installationVertical);
  return {
    phi: asFiniteNumber(row?.angle?.phiDeg) ?? (horizontal == null ? null : invertAzimuth(horizontal)),
    theta: asFiniteNumber(row?.angle?.thetaDeg) ?? (vertical == null ? null : vertical + 90),
  };
}

export function buildRisObjectRowVm(
  row: any,
  type: 'default' | 'candidate',
  rowIndex: number | undefined,
  location: string,
  profile: any,
): RisObjectRowVm | null {
  if (!row) return null;
  const L = objectPanelLabels.ris;
  const { phi, theta } = risDisplayAngles(row);
  const idNum = pickNumericId(row, rowIndex);
  const displayId =
    asFiniteNumber(row?.id ?? row?.ID ?? row?.entityId ?? row?.seq) ??
    (rowIndex != null ? rowIndex + 1 : idNum);

  const vm: RisObjectRowVm = {
    id: idNum,
    listIndex: rowIndex ?? null,
    rawPosition: row?.position ?? row?.coordinate ?? null,
    rowId: row?.rowId != null ? String(row.rowId) : row?.fieldRowId != null ? String(row.fieldRowId) : null,
    title: resolveRisTitle(row, rowIndex),
    type,
    items: [
      { label: L.id, value: displayId != null ? String(displayId) : '—' },
      { label: L.position, value: location },
      {
        label: L.insHorizontal,
        value: phi == null ? '—' : phi + '°',
      },
      {
        label: L.insVertical,
        value: theta == null ? '—' : theta + '°',
      },
      { label: L.frequencyBand, value: resolveRisFrequencyText(row) },
      { label: L.elementNumber, value: resolveRisElementNumberText(row) },
      { label: L.elementSize, value: resolveRisElementSizeText(row) },
      {
        label: L.incHorizontalRange,
        value: formatAngleRange(profile?.incHorizontal),
      },
      {
        label: L.incVerticalRange,
        value: formatAngleRange(profile?.incVertical),
      },
      {
        label: L.refHorizontal,
        value: safeText(profile?.refHorizontal),
      },
      {
        label: L.refVertical,
        value: safeText(profile?.refVertical),
      },
    ],
  };

  return vm;
}

export function buildTerminalObjectRowVm(
  row: any,
  type: 'default' | 'candidate',
  fallbackIndex?: number,
  localize: UiText = sourceText,
): TerminalObjectRowVm | null {
  if (!row) return null;
  const id = pickNumericId(row, fallbackIndex);
  const title = row?.title ?? row?.name ?? localize('終端 {{id}}', { id });
  return {
    id,
    title,
    type,
    items: [
      {
        label: objectPanelLabels.ue.signalQuality,
        value: formatWithUnit(row.signalQuality, 'dB', 2),
      },
      {
        label: objectPanelLabels.ue.signalStrength,
        value: formatWithUnit(row.signalStrength, 'dBm', 2),
      },
    ],
  };
}

function findInputDefaultBsById(id: number, rows: readonly ResultBsInputRow[]): ResultBsInputRow | null {
  return (
    rows.find((bs) => {
      const bid = asFiniteNumber(bs?.id);
      const bID = asFiniteNumber(bs?.ID);
      return bid === id || bID === id;
    }) ?? null
  );
}
