// Run with Node 22 in the 3D Planner repository. Local fixtures only. No network, account or database.
const { createRequire } = require('node:module'),
  path = require('node:path'),
  fs = require('node:fs'),
  { isDeepStrictEqual: eq } = require('node:util');
const req = createRequire(path.resolve('package.json'));
const { of, firstValueFrom, throwError } = req('rxjs');
const modules = [
  'features/planner/result/report/report-heatmap-figure.util',
  'builders/planning-algorithm',
  'utils/resource-catalog.util',
  'builders/ris-serializer.builder',
  'features/planner/result/result-panel.builder',
  'features/planner/result/station-installs',
  'features/planner/result/gis-result-point',
  'features/planner/glb/glb-preview',
  'services/pathloss-model.service',
  'services/map-generator.service',
  'components/modals/ris-config-pattern-modal/ris-pattern-viewer',
  'features/planner/result/report/report-document.builder',
  'services/antenna-pattern/antenna-pattern-model.service',
  ...[
    'ris-add',
    'material-manage',
    'pathloss-model-manage',
    'antenna-pattern',
    'ris-config-add',
    'ris-config-edit',
  ].map((name) => 'components/modals/' + name + '-modal/' + name + '-modal.component'),
  'components/modals/antenna-settings-modal/antenna-settings-modal.component',
  'services/gis-task-workflow.service',
  'services/simulation-api.service',
  'features/planner/result/result-panel-data',
  'components/modals/observe-area-goal-dialog/observe-area-goal-dialog.component',
  'services/ris.service',
  'services/antenna.service',
  'services/resource-catalog.service',
  'features/planner/scene/gis-heatmap-hover',
  ...[
    'ris-manage',
    'antenna-manage',
    'ris-config-manage',
    'antenna-edit',
    'ris-config-pattern',
    'intelligent-panel-settings',
  ].map((name) => 'components/modals/' + name + '-modal/' + name + '-modal.component'),
  'services/obstacle-master.service',
  'services/field-domain-store.service',
  'utils/radio-band-options.util',
  'models/existing-bs-settings.helper',
  'models/existing-bs-defaults.helper',
  'builders/bs-legacy-serializer',
  'features/planner/field/device-settings',
  'features/planner/project/gis-project-history',
  'features/planner/project/gis-project-settings',
  'features/planner/scene/gis-history-scene',
  'builders/regional-division-payload.serializer',
  'builders/subfield-payload.serializer',
  'builders/project-task-payload',
  'builders/store-task-v2.serializer',
  'features/planner/project/gis-task-obstacle',
  'features/planner/project/gis-project-task-snapshot',
  'utils/api-coordinate.util',
  'utils/gps-coordinate.util',
  'features/planner/result/result-heatmap-data',
  'utils/result-payload.util',
  'features/planner/panels/edit-task-panel/edit-task-panel.component',
  'components/modals/existing-bs-settings-modal/existing-bs-settings-modal.component',
  'features/planner/result/result-sidebar-cards',
  'features/planner/result/planning-goal-metrics',
];
const source =
  "import '@angular/compiler';export {HttpErrorResponse} from '@angular/common/http';export {MatDialogRef,MAT_DIALOG_DATA} from '@angular/material/dialog';export {NullEngine,Scene,Vector3} from '@babylonjs/core';export { Injector, runInInjectionContext } from '@angular/core';export {FormBuilder} from '@angular/forms';export {TranslationService} from './src/app/services/translation.service';" +
  modules.map((m) => "export * from './src/app/" + m + "';").join('\n');
const code = req('esbuild').buildSync({
  stdin: { contents: source, resolveDir: process.cwd() },
  tsconfigRaw: {
    compilerOptions: { experimentalDecorators: true, baseUrl: '.' },
  },
  platform: 'node',
  target: 'es2022',
  format: 'cjs',
  bundle: true,
  external: ['rxjs', 'rxjs/operators'],
  write: false,
}).outputFiles[0].text;
const packed = { exports: {} };
new Function('module', 'exports', 'require', code)(packed, packed.exports, req);
const f = packed.exports;
const inject = f.Injector.create({
  providers: [{ provide: f.TranslationService, useValue: { instant: (k) => k } }],
});
const create = (fn) => f.runInInjectionContext(inject, fn);
const results = [];
async function check(id, label, expected, fn, equal = eq, tool = 'probe.cjs') {
  try {
    const actual = await fn();
    const status = equal(actual, expected) ? 'PASS' : 'FAIL';
    results.push({ id, label, expected, actual, status, tool });
    console.log(status, id, label, JSON.stringify(actual));
  } catch (err) {
    results.push({ id, label, expected, status: 'ERROR', error: String(err), tool });
    console.error('ERROR', id, String(err.stack).slice(0, 400));
  }
}
const pos = (xM = 4, yM = 5, heightM = 3) => ({ xM, yM, heightM });
const gpsBounds = {
  latitudeMin: 24.77,
  latitudeMax: 24.78,
  longitudeMin: 121.04,
  longitudeMax: 121.05,
};
const xy = { coordinateSystem: 'cartesian', anchor: null };
function project(protocol = '5G', resolution = 1, model = { '5g': 27, wifi: -1 }) {
  const input = {
    map: { protocol, gpsBounds, resolution },
    field: { defaultPathLossModel: model },
  };
  const { meta, committed } = f.readGisHistoryListLaunch({ input }, { taskId: 'test', taskName: 'test' });
  const p = new f.GisProjectSettings();
  p.initialize(meta, committed.bbox);
  return p;
}
// Exercise the actual save, simulation and planning serializers, capturing
// the final JSON submitted to HttpClient without contacting a backend.
function requestsFor(payload) {
  const options = { taskId: 'review', taskName: 'review', sessionId: 'fixture' };
  const bodies = [f.buildStoreTaskV2Payload(payload, { ...options, action: 'update' })];
  const api = new f.SimulationApiService({
    post: (_url, json) => {
      bodies.push(JSON.parse(json));
      return of({});
    },
  });
  api.postSimulation(payload, options);
  api.postCalculation(payload, options);
  if (bodies.length !== 3) throw Error('Missing task request');
  return bodies;
}

function send(basicField) {
  const input = {
    basicField: {
      existingBs: [],
      intelligentPanels: [],
      candidateBs: [],
      candidateRis: [],
      ueList: [],
      ...basicField,
    },
    planning: {},
    taskMeta: {},
  };
  return f.prepareProjectTaskPayloads(
    {
      input,
      floorHeight: 3,
      regionalDivision: [],
      subfieldList: [],
      obstacleList: [],
      planningMode: false,
      onlyRealBsPosition: true,
      mapContext: { fieldMapSource: 'gis' },
    },
    { build: () => ({ zValue: '[1.05]' }) },
  );
}
const engine = new f.NullEngine({
  renderWidth: 128,
  renderHeight: 128,
  textureSize: 64,
});
async function restore(input) {
  const field = new f.FieldDomainStoreService(),
    scene = new f.Scene(engine);
  const catalog = new f.ResourceCatalogService(
    {
      get: (url) => {
        if (url.includes('/getRis/')) ctx.defaults++;
        return of(url.includes('/getRis/') ? [{ id: 1 }] : [{ profileId: 2 }]);
      },
    },
    { getSessionInfo: () => 'fixture' },
  );
  const ctx = {
    field,
    models: {
      root: (name) => (name === 'terminal' ? {} : null),
      ensure: async () => {},
      container: () => null,
    },
    location: { scene, origin: { x: 0, z: 0 } },
    band: 'n78',
    wifiBand: '2.4GHz',
    gpsAnchor: null,
    getAntenna: () => null,
    sync: { setPaused() {} },
    objects: { register() {} },
    antennaPlaced() {},
    defaults: 0,
    async getDefaultRis() {
      return catalog.defaultRis();
    },
    radio: {
      placeWifiAccessPoint: (loc, p, mode, t, a, b, id) =>
        field.addExistingBs({ protocol: 'Wi-Fi', x: p.x, y: p.z, z: p.y }, id),
      placeStandardAntenna: (loc, p, mode, a, b, c, id) =>
        field.addExistingBs({ protocol: '5G', x: p.x, y: p.z, z: p.y }, id),
      placeCandidate: () => field.addCandidateBs({}),
      placeRis: () => field.addIntelligentPanel({}),
    },
    editing: {
      placeTerminal: () => ({ row: field.addUe({}) }),
      rowFor: (row) => row,
      placePrimitive: (shape) => ({ row: field.addObstacle({ shape }) }),
    },
    obstacles: {
      floorRowToSceneWorld: (x, y, z) => new f.Vector3(x, z, y),
      sceneWorldToFloorLocalRow: (x, z) => ({ x, y: z }),
    },
  };
  try {
    await f.restoreGisHistoryScene(f.readGisHistoryEntities(input), ctx, new AbortController().signal);
    return ctx;
  } finally {
    scene.dispose();
  }
}
const apParams = {
  band: '2.4G',
  channel: '6',
  bandwidth: 20,
  wifiProtocol: 'Wi-Fi 6',
};
const tdd = (mimo = 1) => ({
  band: 'n78',
  duplex: {
    isFdd: false,
    isTdd: true,
    tddParam: {
      dl: { frequency: 3600, bandwidth: 50, scs: 30, frameRatio: 60, mimo: 1 },
      ul: { frequency: 3550, bandwidth: 20, scs: 60, frameRatio: 40, mimo },
    },
  },
});
function confirm(params, wifi = false) {
  const field = new f.FieldDomainStoreService(),
    net = wifi ? 'Wi-Fi' : '5G';
  const row = field.addExistingBs({
    protocol: net,
    x: 4,
    y: 5,
    z: 3,
    ...(wifi ? f.mapApParamsToExistingBsRow(params) : f.mapBsParamsToExistingBsRow(params, {})),
  });
  const dialog = create(
    () =>
      new f.ExistingBsSettingsModalComponent(new f.FormBuilder(), {
        getAntennas: () => of([{ id: 1, name: 'test', network: net, property: 'default' }]),
      }),
  );
  Object.assign(dialog, { visible: true, row, wifiBand: '2.4GHz' });
  dialog.ngOnChanges({ visible: {}, row: {}, wifiBand: {} });
  let ok = false;
  dialog.confirm.subscribe((change) => {
    f.applyExistingBsSettings(field, change);
    ok = true;
  });
  dialog.onConfirm();
  if (!ok) throw new Error('dialog did not confirm');
  const saved = field.snapshot.existingBs[0];
  return wifi
    ? f.buildStoreTaskDefaultApItemFromRow(saved, 0, { wifiBand: '2.4GHz' }).params
    : f.buildStoreTaskDefaultBsItemFromRow(saved, 0).params;
}
const noop = () => {};
const fail = (status = 500) => throwError(() => ({ status }));
const alertService = { question: () => of(true), error: noop, success: noop };
const modal = (type, props) =>
  Object.assign(Object.create(type.prototype), { language: { instant: (k) => k }, alertService }, props);
const originalError = console.error;
async function quiet(fn) {
  try {
    console.error = noop;
    return await fn();
  } finally {
    console.error = originalError;
  }
}
async function download(fn) {
  const previous = {
    document: global.document,
    make: URL.createObjectURL,
    revoke: URL.revokeObjectURL,
  };
  let blob,
    link = { click: noop, remove: noop };
  try {
    global.document = {
      createElement: () => link,
      body: { appendChild: noop },
    };
    URL.createObjectURL = (b) => {
      blob = b;
      return 'blob:mock';
    };
    URL.revokeObjectURL = noop;
    await fn();
    return { name: link.download, text: await blob.text(), blob, type: blob.type };
  } finally {
    URL.createObjectURL = previous.make;
    URL.revokeObjectURL = previous.revoke;
    global.document = previous.document;
  }
}
async function extra() {
  await check('F09', '天線下載應為可供換檔的 xlsx 副檔名', '.xlsx', async () => {
    const m = modal(f.AntennaEditModalComponent, {
      antenna: { id: 7, name: 'demo' },
      antennaService: {
        getAntennaRawData: () =>
          of({
            rawData: [3500, 3600].map((frequency) => ({
              frequency,
              portName: 'P1',
              portGain: 8.5,
              pattern: [
                [0, 0, 0, 1, 1],
                [10, -1.2, -2.1, 1, 1],
              ],
            })),
          }),
      },
    });
    const file = await download(() => m.onDownloadRemoteXlsx());
    const xlsx = req('xlsx');
    const book = xlsx.read(await file.blob.arrayBuffer(), { type: 'array' });
    const sheets = book.SheetNames.map((name) => book.Sheets[name]);
    if (
      !eq(
        sheets.map((s) => [s.B1.v, s.B2.v, s.B3.v, s.B7.v, s.C7.v, s.E7.v, s.F7.v]),
        [3500, 3600].map((f) => ['P1', f, 8.5, 10, -1.2, 10, -2.1]),
      )
    )
      throw Error('XLSX data mismatch');
    m.antennaService.getAntennaRawData = () => fail();
    await m.onDownloadRemoteXlsx();
    if (!m.downloadError || m.downloadingRemoteXlsx) throw Error('Download failure was not shown');
    m.antennaService.getAntennaRawData = () => of({ rawData: [] });
    await m.onDownloadRemoteXlsx();
    if (!m.downloadError.includes('不完整') || m.downloadingRemoteXlsx)
      throw Error('Invalid workbook not rejected');
    return path.extname(file.name);
  });
  await check('F10', 'RIS 匯出內容不應出現佔位文字', false, async () => {
    const m = modal(f.RisConfigPatternModalComponent, {
      configName: 'demo',
      rawData: {
        radiationRaw: [
          [0, 1, 2],
          [9, 3, 4],
        ],
        patternRaw: { 1: [-6, 7] },
      },
    });
    const { text } = await download(() => m.onExport());
    if (!text.includes('0,1,2\r\n9,3,4') || !text.includes('1,0,-6\r\n1,1,7'))
      throw Error('RIS data mismatch');
    Object.assign(m, {
      viewer: {},
      loadSeq: 0,
      risID: 1,
      profileID: 2,
      renderRawData: noop,
      risService: { getRisRawDataOnApi: () => fail() },
    });
    await quiet(() => m.loadAndRender());
    if (m.rawData || !m.errorMsg || m.isLoading) throw Error('Stale RIS export after load failure');
    m.onExport();
    return text.includes('pattern export placeholder');
  });
  await check('F14', 'RIS 材質 500 後再試一次，應重發查詢並解鎖', [2, false], () =>
    quiet(() => {
      let calls = 0;
      const m = modal(f.RisManageModalComponent, {
        risService: {
          loadRisMaterialFromApi: () => (++calls === 1 ? fail() : of([])),
          getMaterialOptionsSnapshot: () => [],
        },
      });
      m.loadMaterialOptions();
      m.loadMaterialOptions();
      return [calls, m.loadingMaterials];
    }),
  );
  await check('F16', '第一次刪除收到 409 後仍可再次發出刪除', [2, false], () =>
    quiet(() => {
      let calls = 0;
      const m = modal(f.RisManageModalComponent, {
        risService: {
          deleteRisOnApi: () => {
            calls++;
            return fail(409);
          },
        },
      });
      m.onDeleteClick({ id: 1 });
      m.onDeleteClick({ id: 2 });
      return [calls, m.deleting];
    }),
  );
  await check('F17', '天線清單 500 後應結束讀取', false, () =>
    quiet(() => {
      const m = modal(f.AntennaManageModalComponent, {
        antennaService: { getAntennas: () => fail() },
      });
      m.refresh();
      return m.loadingList;
    }),
  );
  await check('F18', 'RIS 配置 500 後錯誤可見且讀取結束', [true, false], () =>
    quiet(() => {
      const m = modal(f.RisConfigManageModalComponent, {
        risID: 5,
        risService: { getRisProfilesOnApi: () => fail() },
      });
      m.refreshProfiles();
      return [!!m.errorMsg, m.isLoading];
    }),
  );
  await check('F19', 'RIS 清單 500 後應送出錯誤訊號，不能當成成功的空陣列', 'error', () =>
    quiet(async () => {
      const svc = modal(f.RisService, {
        getSession: () => 'fixture',
        http: { get: () => fail() },
        refreshSync: noop,
      });
      try {
        return await firstValueFrom(svc.loadRisListFromApi());
      } catch (e) {
        if (e.status === 500) return 'error';
        throw e;
      }
    }),
  );
  await check('F22', 'RIS 開窗後切換五次頁籤，清單請求總數', 1, () => {
    let reads = 0;
    const m = modal(f.RisManageModalComponent, {
      preset: 'system',
      clampPage: noop,
      risService: {
        getMaterialOptionsSnapshot: () => [],
        loadRisMaterialFromApi: () => of([]),
        loadRisListFromApi: () => {
          reads++;
          return of([]);
        },
        getRisRows: () => of([]),
      },
    });
    m.refreshList();
    for (const tab of ['custom', 'system', 'custom', 'system', 'custom']) m.onPresetChange(tab);
    return reads;
  });
  await check('F26', '同一個埠出現在兩個頻率，實體埠應只算一次', 1, () => {
    const dto = {
      availableFrequencies: [3500, 3600].map((frequency) => ({
        frequency,
        ports: [{ portName: 'P1', name: 'P1', id: 1 }],
      })),
    };
    return f.AntennaService.prototype.countPorts(dto);
  });
  await check('F27', 'RIS 材質錯誤不應將合成識別字串帶進 console.error', false, async () => {
    let recorded = false;
    const tag = 'audit-fake-marker';
    const svc = modal(f.RisService, {
      getSession: () => tag,
      http: { get: (url) => throwError(() => ({ status: 500, url })) },
      _materials$: { next: noop },
    });
    try {
      console.error = (...args) => {
        recorded ||= JSON.stringify(args).includes(tag);
      };
      await firstValueFrom(svc.loadRisMaterialFromApi());
    } catch (e) {
      if (e.status !== 500) throw e;
    } finally {
      console.error = originalError;
    }
    return recorded;
  });
  await check('F39', 'getRis 只提供 materialName 時應顯示材質', 'Aluminum', () => {
    const http = {
      get: (url) =>
        of(
          url.includes('/getRis/') ? [{ id: 1, risName: 'A', materialName: 'Aluminum' }] : [{ profileId: 4 }],
        ),
    };
    const m = create(
      () =>
        new f.IntelligentPanelSettingsModalComponent(new f.FormBuilder(), http, {
          getSessionInfo: () => 'fixture',
        }),
    );
    m.loadRisOptions();
    return m.selectedRisMaterial;
  });
  const data = {
    protocol: 'Wi-Fi',
    input: {},
    inputRows: [],
    location: () => 'site',
  };
  await check('F49', 'Wi-Fi 結果卡應使用 AP 名稱及位置名稱', [true, true], () => {
    const r = f.buildBsObjectRowVm(
      { id: 7, protocol: 'Wi-Fi', params: { wifiProtocol: 'Wi-Fi 6' } },
      'default',
      data,
    );
    return [/AP/i.test(r.title), /AP/i.test(r.items.find((x) => x.value === 'site').label)];
  });
  await check(
    'F54',
    '舊 RIS 兩個實例的編號及座標標籤',
    [
      [11, '位置'],
      [12, '位置'],
    ],
    () =>
      [11, 12].map((id) => {
        const r = f.buildResultRisCard(
          f.buildRisObjectRowVm({ id, risId: 2, modelId: 2 }, 'default', id, 'site', null),
        );
        return [Number(r.items[0].value), r.items.find((x) => x.value === 'site').label];
      }),
  );
  await check('F61', 'AP 跳號天線的顯示標籤', '天線 4 位置', () => {
    const r = f.buildBsObjectRowVm({ id: 7, protocol: 'Wi-Fi', antenna: [{ id: 4 }] }, 'default', {
      ...data,
      antennaLocations: ['point'],
    });
    return r.items.find((x) => x.value === 'point').label;
  });
  await check('F100', '5G 射線 RSS 的提示應標示 RSS，路損應標示 RSRP', ['rss', 'RSS', 'RSRP'], () => {
    const label = (engine) =>
      f.GisHeatmapHover.prototype
        .getTooltipValueLabelByMode({ protocol: '5G', engine }, 'rsrp')
        .match(/\((\w+)\)/)?.[1];
    return [f.rayTracingMetricForDistributionMode('rsrp'), label('rayTracing'), label('pathLoss')];
  });
  await check('F101', '建議站的平面欄位顯示頻率、頻寬、SCS', [3500, 100, 30], () => {
    const r = f.buildBsObjectRowVm(
      { id: 3, params: { dlFrequency: 3500, bandwidth: 100, scs: 30 } },
      'candidate',
      { ...data, protocol: '5G' },
    );
    return ['中心頻率', '頻寬', '子載波間距'].map((k) =>
      parseFloat(r.items.find((x) => x.label === k).value),
    );
  });
  await check(
    'F109',
    'UE 延遲條件在結果資料中必須為嚴格小於',
    '<',
    () =>
      f.fromSubmittedMetric('ue', 'latency', {
        activate: true,
        expectedDelay: 12.5,
        ratio: 0.875,
      })[0].threshold.op,
  );
}

async function additional() {
  await check('F38', '模擬回報射線失敗時保留引擎與原始原因', true, async () => {
    const w = new f.GisTaskWorkflow(
      {},
      {},
      {
        getProgress: () =>
          of({
            pathLoss: { progress: 100 },
            rayTracing: {
              progress: -1,
              error: { code: 'RT_ENGINE_ERROR', msg: 'fixture failure' },
            },
          }),
      },
    );
    try {
      await w.poll('test', 'mock', new AbortController().signal, noop, false);
      return false;
    } catch (e) {
      return /fixture failure|RT_ENGINE_ERROR/.test(w.classifyComputeFailure(e, false).message || '');
    }
  });
  await check('F50', 'Wi-Fi 效能分析清單首筆 apId 2 應顯示 AP 2', 'AP 2', () => {
    const out = {
      chosenApList: { defaultAp: [{ apId: 2 }] },
      ueConnection: { ueConnectionPerAp: [1] },
      ueThroughput: { perAp: { dl: [10], ul: [5] } },
    };
    const panel = new f.ResultPanelData(
      {},
      () => ({
        protocol: 'Wi-Fi',
        network: 'WiFi',
        executionMode: 'simulation',
      }),
      () => ({
        input: {},
        WiFiOutput: out,
        output: { pathLoss: { 'Wi-Fi': out } },
      }),
    );
    return panel.bsTptList()[0].siteLabel;
  });
  await check('F51', '僅有編號 7 的 AP 時，比較編輯序號與儲存編號', [7, 7], async () => {
    const { field } = await restore({
      apList: { defaultAp: [{ id: 7, params: apParams, position: pos() }] },
    });
    const row = field.snapshot.existingBs[0];
    return [row.seq, f.buildStoreTaskDefaultApItemFromRow(row, 0, { wifiBand: '2.4GHz' }).id];
  });
  function area() {
    const instance = f.Injector.create({
      parent: inject,
      providers: [
        { provide: f.MatDialogRef, useValue: {} },
        {
          provide: f.MAT_DIALOG_DATA,
          useValue: {
            seq: 1,
            rows: [{ goal: 'coverage', op: '<=', value: 80 }],
          },
        },
      ],
    });
    return f.runInInjectionContext(instance, () => new f.ObserveAreaGoalDialogComponent());
  }
  await check(
    'F80',
    '觀測區可分開設定上下行，速率選項應有兩個',
    2,
    () => area().goalOptions.filter((o) => o.unit === 'Mbps').length,
  );
  await check(
    'F112',
    '舊的觀測區覆蓋率條件 ≤ 80% 應依引擎下限語意顯示為 ≥，不再提供 ≤',
    ['>=', false],
    () => {
      const m = area();
      return [m.rows[0].op, m.opOptions.includes('<=')];
    },
  );
  await check('F113', '規劃輪詢第一次斷線，第二次即完成，應接續原任務', [2, 100], async () => {
    let calls = 0,
      last = 0;
    const w = new f.GisTaskWorkflow(
      {},
      {},
      {
        getProgress: () => (++calls === 1 ? fail(0) : of({ pathLoss: { progress: 100 }, rayTracing: null })),
      },
    );
    try {
      await w.poll(
        'test',
        'mock',
        new AbortController().signal,
        (p) => {
          last = p;
        },
        true,
      );
    } catch (e) {
      if (e.status !== 0) throw e;
    }
    return [calls, last];
  });
}

async function main() {
  await require('./remaining.cjs')({
    f,
    check: (id, label, expected, fn) => check(id, label, expected, fn, eq, 'remaining.cjs'),
    create,
    restore,
    modal,
    alertService,
    quiet,
    pos,
    requestsFor,
    send,
    confirm,
    tdd,
    apParams,
    fail,
    noop,
    engine,
  });
  await additional();
  await extra();
  await check(
    'F01',
    'HaLow 2 MHz 有自動通道且沒有 36，40 MHz 複合通道保持字串',
    [true, false, '1+5', '5+1'],
    () => {
      const values = f.getWifiBandFormOptions('900M', 'HaLow', 2).channels.map((o) => o.value);
      return [
        values.includes('Auto-channel'),
        values.includes('36'),
        ...['1+5', '5+1'].map((channel) => confirm({ ...apParams, bandwidth: 40, channel }, true).channel),
      ];
    },
  );
  await check('F02', 'n78 100 MHz 直接確認後保留，n79 排除 5、15、25 MHz', [100, true], () => {
    const p = tdd();
    p.duplex.tddParam.dl.bandwidth = 100;
    return [
      confirm(p).duplex.tddParam.dl.bandwidth,
      [15, 30, 60].every(
        (s) => !f.getNrBandFormOptions('n79', s).bandwidths.some((w) => [5, 15, 25].includes(w.value)),
      ),
    ];
  });
  await check(
    'F04',
    '歷史 AP 移動 1 m 後，儲存與模擬保留兩支天線編號、型號、座標與角度',
    Array(2).fill([
      [3, 201, 5, 21, 328],
      [8, 202, 6, 21, 328],
    ]),
    async () => {
      const antenna = [3, 8].map((id, i) => ({
        id,
        modelId: 201 + i,
        position: pos(4 + i),
        gain: 2,
        angle: { thetaDeg: 21, phiDeg: 328, fixed: true },
      }));
      const { field } = await restore({
        apList: {
          defaultAp: [{ id: 7, position: pos(), params: { ...apParams, guardInterval: 0 }, antenna }],
        },
      });
      const row = field.snapshot.existingBs[0];
      field.updateExistingBs(row.id, { x: row.x + 1 });
      const sent = send({
        ...field.snapshot,
        networkType: 'WiFi',
        wifiBand: '2.4GHz',
      });
      for (const body of [
        f.buildStoreTaskV2Payload(sent.store),
        f.buildSimulationV2Payload(sent.buildSimulation()),
      ]) {
        if (body.apList.defaultAp[0].params.guardInterval !== 0)
          throw Error('Guard interval changed after move');
      }
      return [sent.store, sent.buildSimulation()].map((x) =>
        f
          .applyPublicCoordinates(x, xy)
          .apList.defaultAp[0].antenna.map((a) => [
            a.id,
            a.modelId,
            a.position.xM,
            a.angle.thetaDeg,
            a.angle.phiDeg,
          ]),
      );
    },
  );
  await check('F11', '同一個材質服務先讀 A、再讀 B，必須重新查詢且只能讀到 B 的材質', [2, 'B'], async () => {
    let user = 'A',
      reads = 0;
    const svc = new f.ObstacleMasterService(
      {
        get: () => {
          reads++;
          return of([{ id: reads, name: user, property: 'customized' }]);
        },
      },
      { state$: of({ sessionId: user }), getSessionInfo: () => user },
    );
    await firstValueFrom(svc.getObstacles());
    user = 'B';
    if (svc.getObstacleById(1) || svc.getObstacleByName('A')) throw Error('Stale material index');
    const b = await firstValueFrom(svc.getObstacles());
    return [reads, b[0]?.name];
  });
  await check('F23', '五片已有型號與配置的 RIS 還原時額外呼叫 getRis 的次數', 0, async () => {
    const defaultRis = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      modelId: 3,
      profileId: 7,
      position: pos(i + 1),
    }));
    return (await restore({ risList: { defaultRis } })).defaults;
  });
  await check('F29', '三頻段皆有 6E，6 GHz 不含 Wi-Fi 6', [true, true, true, false], () => {
    const options = (b) => f.getWifiProtocolsForBand(b).map((o) => o.value);
    return [
      ...['2.4G', '5G', '6G'].map((b) => options(b).includes('Wi-Fi 6E')),
      options('6G').includes('Wi-Fi 6'),
    ];
  });
  await check(
    'F65',
    '混合草稿有一個基站候選點、兩個 AP 候選點，其中一個與基站重疊，還原後應仍有三點',
    3,
    async () => {
      const { field } = await restore({
        bsList: { candidateBs: [pos(1)] },
        apList: { candidateAp: [pos(1), pos(2)] },
      });
      const draft = f.buildStoreTaskV2Payload(send(field.snapshot).store);
      const bs = draft.bsList.candidateBs.position;
      const ap = draft.apList.candidateAp.position;
      if (
        !eq(
          bs.map((row) => row.xM),
          [1],
        ) ||
        !eq(
          ap.map((row) => row.xM),
          [1, 2],
        )
      )
        throw Error('Lost or merged AP pool');
      return bs.length + ap.length;
    },
  );
  for (const [protocol, model] of [
    ['5G', { '5g': 27, wifi: -1 }],
    ['Wi-Fi', { '5g': -1, wifi: 31 }],
    ['5G + Wi-Fi', { '5g': 27, wifi: 31 }],
  ]) {
    await check('F81', protocol + ' 重開後預設模型與儲存欄位', [model, model], () => {
      const p = project(protocol, 1, model);
      return [p.field.defaultPathLossModel, send(p.field).store.field.defaultPathLossModel];
    });
  }
  await check('F88', '5G 切 Wi-Fi 後取消，存檔仍為 27', 27, () => {
    const p = project();
    p.completeNetworkChange(p.prepareNetworkChange('WiFi', [{ id: 'b', protocol: '5G' }]), false);
    return send(p.field).store.field.defaultPathLossModel['5g'];
  });
  await check('F90', '重開 94.6% 延遲目標再直接確認', [94.6, 0.946], () => {
    const p = Object.create(f.EditTaskPanelComponent.prototype);
    let shown;
    Object.assign(p, {
      ueObjectives: { delay: { ratio: 0.946, threshold: 12.5 } },
      dialogConfig: (_, data) => data,
      emitPlanningSnapshot() {},
      dialog: {
        open: (_, data) => {
          shown = data.countPct;
          return { afterClosed: () => of(data) };
        },
      },
    });
    p.openUeDelayDialog();
    return [shown, p.ueObjectives.delay.ratio];
  });
  await check(
    'F91',
    'TDD 上下行分別重存頻率、頻寬、SCS、時槽',
    [
      [3600, 50, 30, 60],
      [3550, 20, 60, 40],
    ],
    async () => {
      const { field } = await restore({
        bsList: {
          defaultBs: [{ id: 1, protocol: '5G', position: pos(), params: tdd() }],
        },
      });
      const p = send({ ...field.snapshot, networkType: '5G', band: 'n78' }).store.bsList.defaultBs[0].params
        .duplex.tddParam;
      const confirmed = confirm(tdd()).duplex.tddParam;
      for (const body of requestsFor(send({ ...field.snapshot, networkType: '5G', band: 'n78' }).store)) {
        const { dl, ul } = body.bsList.defaultBs[0].params.duplex.tddParam;
        if (
          !eq(
            [
              dl.frequency,
              dl.scs,
              dl.bandwidth,
              dl.frameRatio,
              ul.frequency,
              ul.scs,
              ul.bandwidth,
              ul.frameRatio,
            ],
            [3600, 30, 50, 60, 3550, 60, 20, 40],
          )
        )
          throw Error('Asymmetric carrier changed in API request');
      }
      const radio = (d) => [d.frequency, d.bandwidth, d.scs, d.frameRatio];
      if (!eq([confirmed.dl, confirmed.ul].map(radio), [p.dl, p.ul].map(radio)))
        throw Error('Radio settings changed on confirmation');
      return [p.dl, p.ul].map(radio);
    },
  );
  await check('F92', '確認表單後上行 3 層、Wi-Fi 6 保護間隔 0 應保留', [3, 0], () => [
    confirm(tdd(3)).duplex.tddParam.ul.mimo,
    confirm({ ...apParams, guardInterval: 0 }, true).guardInterval,
  ]);
  await check('F93', '分區原本沿用場域模型，重存後仍為 -1', -1, async () => {
    const shape = {
      id: 0,
      vertices: [pos(1, 1), pos(5, 1), pos(5, 5), pos(1, 5)],
      verticesRotated: true,
      rotateAngle: 0,
      radius: 0,
    };
    const { field } = await restore({
      field: {
        regionalDivision: [{ regionId: 1, floorId: 1, shape, pathLossModel: { id: -1 } }],
      },
    });
    const region = field.snapshot.regionalDivisions[0];
    const regionalDivision = [-1, 17].map((pathLossModelId, i) =>
      f.serializeRegionalDivisionForPayload(
        { ...region, regionID: i + 1, pathLossModelId },
        { fallbackPathLossModelId: 27 },
      ),
    );
    for (const body of requestsFor({
      field: { regionalDivision, defaultPathLossModel: { '5g': 38, wifi: -1 } },
    })) {
      if (
        !eq(
          body.field.regionalDivision.map((v) => v.pathLossModel.id),
          [-1, 17],
        )
      )
        throw Error('Lost regional path loss inheritance');
    }
    return f.serializeRegionalDivisionForPayload(region, { fallbackPathLossModelId: 27 }).pathLossModel.id;
  });
  await check('F94', '梯形 shape 3 還原時不可變成 box', false, async () => {
    const { field } = await restore({
      obstacleList: [
        {
          shape: 3,
          position: pos(),
          obstWidth: 8,
          obstLength: 12,
          obstHeight: 3,
          angle: 30,
        },
      ],
    });
    const row = field.snapshot.obstacles[0];
    const obstacle = f.serializeGisTaskObstacle({ row, position: [row.x, row.y, row.startHeight] });
    for (const body of requestsFor({ obstacleList: [obstacle] })) {
      const saved = body.obstacleList[0];
      if (
        !eq(
          [saved.shape, saved.obstWidth, saved.obstLength, saved.obstHeight, saved.angle],
          [3, 8, 12, 3, 30],
        )
      )
        throw Error('Shape, angle or dimensions changed');
    }
    return row.shape === 'box';
  });
  await check('F95', '圓形觀測區重開後保留形狀 2 與半徑 10 m', [2, 10], async () => {
    const shape = {
      id: 2,
      vertices: [pos(12, 12)],
      radius: 10,
      rotateAngle: 0,
      verticesRotated: true,
    };
    const { field } = await restore({
      field: { subfieldList: [{ subfieldId: 1, floorId: 1, shape }] },
    });
    const saved = f.serializeSubfieldForPayload(field.snapshot.subfields[0]);
    const bodies = requestsFor({ field: { subfieldList: [saved] } });
    const circle = bodies[0].field.subfieldList[0].shape;
    if (!bodies.every((body) => eq(body.field.subfieldList[0].shape, circle)))
      throw Error('Observation circle changed in compute requests');
    if (circle.vertices.length !== 1 || circle.vertices[0].xM !== 12 || circle.vertices[0].yM !== 12)
      throw Error('Circle center changed');
    return [circle.id, circle.radius];
  });
  await check('F96', '重開 0.5 m 網格', '0.5x0.5', () => {
    const value = project('5G', 0.5).field.heatmapGrid;
    if (f.parseGisHeatmapGrid(value) !== 0.5) throw Error('Wrong resolution');
    if (
      !requestsFor({ resolution: f.parseGisHeatmapGrid(value) }).every((body) => body.map.resolution === 0.5)
    )
      throw Error('Wrong resolution on save or compute');
    return value;
  });
  await check('F97', '第一台 UE 有樓層，第二台未指定，存檔不得加入樓層', [1, null], async () => {
    const ueList = [
      { id: 1, floorId: 1, x: 1, y: 1, z: 1 },
      { id: 2, x: 2, y: 2, z: 1 },
    ];
    const { field } = await restore({
      ueList: ueList.map(({ x, y, z, ...rest }) => ({ ...rest, position: pos(x, y, z) })),
    });
    const draft = send({ ueList: field.snapshot.ueList.map((row) => ({ ...row, id: row.entityId })) });
    const saved = f.buildStoreTaskV2Payload(draft.store);
    const sim = f.buildSimulationV2Payload(draft.buildSimulation());
    if ('floorId' in sim.ueList[1] || 'floorId' in saved.ueList[1])
      throw Error('Inserted floorId in API payload');
    field.addUe({ x: 3, y: 3, z: 1 });
    const next = send({ ueList: field.snapshot.ueList.map((t) => ({ ...t, id: t.entityId })) });
    for (const body of requestsFor(next.store)) {
      if (
        body.ueList.length !== 3 ||
        'floorId' in body.ueList[1] ||
        body.ueList[0].floorId !== 1 ||
        body.ueList[2].floorId !== 1
      )
        throw Error('Wrong floor after placing a new UE');
    }
    return saved.ueList.map((t) => t.floorId ?? null);
  });
  await check(
    'F98',
    '依序輸入 −81.8 dBW、0 dBW、−61 dBm，讀取熱圖格點及 dBm 標示',
    [-51.8, 30, -61, 'dBm'],
    () => {
      const ray = new f.ResultHeatmapData({
        protocol: '5G',
        engine: 'rayTracing',
        sliceHeight: 1.05,
      });
      return [
        ...[
          [-81.8, 'dBW'],
          [0, 'dBW'],
          [-61, 'dBm'],
        ].map(([v, unit]) => {
          const data = {
            input: {
              map: {
                length: 2,
                width: 2,
                resolution: 1,
                height: [{ sliceHeight: [1.05] }],
              },
            },
            heatmap: {
              rayTracing: {
                radioMap: {
                  rss: {
                    unit,
                    values: [
                      [
                        [v, v + 1],
                        [v + 2, v + 3],
                      ],
                    ],
                  },
                },
              },
            },
          };
          return ray.selectFrameData(data, 'rsrp', {
            threshold: 'rsrp_minus_90',
          }).matrix.z[0][0];
        }),
        f.DIST_MODE_META.rsrp.unit,
      ];
    },
  );
  await check('F99', '舊案天線視窗 2 dB，切換到另一支後應為 0 dB', [2, 0], async () => {
    const antenna = [2, 0].map((gain, i) => ({
      id: i + 1,
      modelId: 10,
      position: pos(),
      gain,
    }));
    const { field } = await restore({
      bsList: {
        defaultBs: [{ id: 1, protocol: '5G', params: tdd(), position: pos(), antenna }],
      },
    });
    const m = create(
      () => new f.AntennaSettingsModalComponent(new f.FormBuilder(), { getAntennas: () => of([]) }),
    );
    Object.assign(m, { visible: true, row: field.snapshot.existingBs[0] });
    m.ngOnChanges({ visible: {}, row: {} });
    const gain = m.form.value.gain;
    m.selectAntenna(2);
    return [gain, m.form.value.gain];
  });
  await check(
    'F111',
    '緯度 24.77° 東西向地面 100 m，經 GIS 相對座標再以舊案 Cartesian 輸出，容許 1 m',
    100,
    () => {
      const lat = 24.77,
        lon = 121.04,
        anchor = { originLat: lat, originLon: lon, originAlt: 0 };
      const d = ((100 / 6378137 / Math.cos((lat * Math.PI) / 180)) * 180) / Math.PI;
      const relative = f.gpsToRelative({ lat, lon: lon + d, alt: 0 }, anchor);
      const gps = f.relativeToGps(relative, anchor);
      if (Math.abs(gps.lon - lon - d) > 1e-8 || Math.abs(gps.lat - lat) > 1e-8) throw Error('GPS round trip');
      const { widthM, heightM } = f.measureGpsBounds({
        west: lon,
        south: lat,
        east: lon + 0.000988755828808655,
        north: lat + 0.0009027758024362344,
      });
      if (Math.abs(widthM - 100) > 0.1 || Math.abs(heightM - 100) > 0.1)
        throw Error('Map dimensions are not ground metres');
      return f.toEntityPosition(relative, { ...xy, anchor }).xM;
    },
    (a, b) => Math.abs(a - b) < 1,
  );
}
main()
  .then(() => {
    engine.dispose();
    console.log(
      'Summary',
      ...['PASS', 'FAIL', 'ERROR'].map((key) => key + ' ' + results.filter((r) => r.status === key).length),
    );
    if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(results, null, 2));
    process.exitCode = results.some((r) => r.status === 'ERROR')
      ? 2
      : results.some((r) => r.status === 'FAIL')
        ? 1
        : 0;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
