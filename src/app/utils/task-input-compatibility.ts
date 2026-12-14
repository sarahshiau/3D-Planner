export class TaskInputError extends Error {}

type Row = Record<string, unknown>;
const record = (value: unknown): Row => value && typeof value === 'object' ? value as Row : {};
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.map(record) : [];
const maxId = 2147483647;

function checkId(value: unknown, path: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > maxId) {
    throw new TaskInputError(`${path} 的編號 ${JSON.stringify(value)} 無效，請使用 1 到 2147483647 之間的整數。`);
  }
}

function checkIds(row: Row, path: string, keys: string[]): void {
  for (const key of keys) {
    if (row[key] === undefined) continue;
    if (row[key] === null && (key === 'ceilingMaterialId' || key === 'floorMaterialId')) continue;
    checkId(row[key], `${path}.${key}`);
  }
}

// shape.id is a shape code (0 is valid). taskId and sessionId are strings.
export function validateTaskEntityIds(payload: unknown, includeCandidates = true): void {
  const input = record(payload);
  const field = record(input['field']);
  const map = record(input['map']);
  const slice = record(input['slice']);
  const devices = ['id', 'ID', 'floorId'];
  const checkList = (value: unknown, path: string, keys: string[]) =>
    rows(value).forEach((row, i) => checkIds(row, `${path}[${i}]`, keys));

  for (const kind of ['Bs', 'Ap']) {
    const name = kind.toLowerCase() + 'List';
    const list = record(input[name]);
    rows(list['default' + kind]).forEach((station, i) => {
      const path = `${name}.default${kind}[${i}]`;
      checkIds(station, path, devices);
      checkList(station['antenna'], path + '.antenna', [...devices, 'modelId']);
    });
    if (includeCandidates) {
      const pool = record(list['candidate' + kind]);
      const path = `${name}.candidate${kind}`;
      checkList(pool['position'], path + '.position', devices);
      const antenna = record(pool['antenna']);
      const emptyMarker = Array.isArray(pool['position']) && !pool['position'].length &&
        Array.isArray(antenna['modelId']) && !antenna['modelId'].length &&
        Array.isArray(antenna['frequency']) && !antenna['frequency'].length;
      if (!emptyMarker) checkIds(antenna, path + '.antenna', ['modelId']);
      if (Array.isArray(antenna['id'])) antenna['id'].forEach(id => checkId(id, path + '.antenna.id'));
    }
  }
  const ris = record(input['risList']);
  for (const key of (includeCandidates ? ['defaultRis', 'candidateRis'] : ['defaultRis'])) {
    checkList(ris[key], 'risList.' + key, [...devices, 'risId', 'risID', 'modelId', 'profileId', 'profileID']);
  }
  checkList(input['ueList'], 'ueList', devices);
  checkList(input['obstacleList'], 'obstacleList', ['materialId', 'floorId']);
  checkList(field['regionalDivision'] ?? input['regionalDivision'], 'field.regionalDivision', ['regionId', 'regionID', 'floorId']);
  checkList(field['subfieldList'] ?? input['subfieldList'], 'field.subfieldList', ['subfieldId', 'subfieldID', 'floorId']);
  checkList(map['floorInfo'], 'map.floorInfo', ['floorId', 'ceilingMaterialId', 'floorMaterialId']);
  checkList(map['height'], 'map.height', ['floorId']);
  for (const key of ['floorInfo', 'height']) {
    const ids = rows(map[key]).map(row => row['floorId']).filter(id => id != null);
    if (new Set(ids).size !== ids.length) throw new TaskInputError(`map.${key} 的樓層編號重複了。`);
  }
  for (const floor of rows(map['floorInfo'])) {
    const name = floor['floorName'];
    if (typeof name === 'string' && Array.from(name).length > 100) {
      throw new TaskInputError(`樓層 ${floor['floorId']} 的名稱最多可填 100 個字元。`);
    }
  }
  const sliceIds = new Set<unknown>();
  for (const [i, entry] of rows(slice['list']).entries()) {
    const id = entry['id'];
    checkId(id, `slice.list[${i}].id`);
    if (sliceIds.has(id)) throw new TaskInputError(`網路切片編號 ${id} 重複了。`);
    sliceIds.add(id);
  }
  checkList(record(record(input['algorithm'])['evaluationFunc'])['subfield'], 'algorithm.evaluationFunc.subfield', ['id']);
  for (const name of ['bsMap', 'ueMap']) {
    for (const [key, entries] of Object.entries(record(slice[name]))) {
      if (!/^[1-9]\d*$/.test(key) || Number(key) > maxId) {
        throw new TaskInputError(`slice.${name} 的設備編號「${key}」無效，請使用 1 到 2147483647 的十進位編號，不含前導零。`);
      }
      checkList(entries, `slice.${name}[${key}]`, ['sliceId']);
    }
  }
}

export interface EditableSlice extends Row {
  id?: number;
  type?: string;
  useState?: boolean | null;
  bandwidth?: number | null;
}

export interface TaskSlices {
  list: EditableSlice[];
  bsMap: Record<string, unknown>;
  ueMap: Record<string, unknown>;
}

export function readTaskSlices(raw: unknown, compute = false): TaskSlices {
  const slice = record(raw);
  const copy = (entry: Row) => {
    const result = { ...entry };
    if (result['type'] == null && result['sliceType'] != null) result['type'] = result['sliceType'];
    delete result['sliceType'];
    if (result['type'] === 'URLLC') result['type'] = 'uRLLC';
    if (compute) {
      for (const key of Object.keys(result)) if (result[key] === null) delete result[key];
    }
    return result;
  };
  const members = (value: unknown) => Object.fromEntries(
    Object.entries(record(value)).map(([id, entries]) => [id, rows(entries).map(copy)])
  );
  const list = rows(slice['list']).map(copy);
  if (compute) {
    for (const entry of list) {
      if (typeof entry['useState'] !== 'boolean') {
        throw new TaskInputError(`請到場域設定為切片 ${entry['id']} 選擇「啟用」或「停用」，再開始運算。`);
      }
      if (entry['useState'] && !Number.isFinite(entry['bandwidth'])) {
        throw new TaskInputError(`請到場域設定填寫已啟用切片 ${entry['id']} 的頻寬（MHz），再開始運算。`);
      }
    }
  }
  return { list, bsMap: members(slice['bsMap']), ueMap: members(slice['ueMap']) };
}

export function prepareComputeMap(raw: unknown): Row {
  const map = record(raw);
  const heights = new Map<unknown, unknown>();
  for (const entry of rows(map['height'])) {
    const id = entry['floorId'];
    checkId(id, 'map.height.floorId');
    heights.set(id, entry['sliceHeight']);
  }
  const floors = rows(map['floorInfo']).map(floor => {
    const id = floor['floorId'];
    checkId(id, 'map.floorInfo.floorId');
    const cuts = heights.get(id);
    if (!Array.isArray(cuts) || !cuts.length || !cuts.every(Number.isFinite)) {
      throw new TaskInputError(`樓層 ${id} 需要至少一個有效的熱圖切面高度。`);
    }
    // Drafts can contain null for optional floor properties. Compute accepts omission.
    return Object.fromEntries(Object.entries(floor).filter(([, value]) => value !== null));
  });
  return { ...map, floorInfo: floors };
}

// The GIS editor places objects on floor 1 and provides three height controls.
export function validateGisHistoryInput(raw: unknown): void {
  validateTaskEntityIds(raw);
  const map = record(record(raw)['map']);
  const floors = rows(map['floorInfo']);
  const heights = rows(map['height']);
  if ([floors, heights].some(list => list.length > 1 || list.some(row => row['floorId'] != null && row['floorId'] !== 1))) {
    throw new TaskInputError('GIS 編輯器目前只支援樓層編號 1。這個專案的樓層配置超過編輯器可儲存的範圍。');
  }
  const cuts = heights[0]?.['sliceHeight'];
  if (Array.isArray(cuts) && cuts.length > 3) throw new TaskInputError('GIS 編輯器最多可編輯三個切面高度，這個專案的高度數量超過上限。');
}
