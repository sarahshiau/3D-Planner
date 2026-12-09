const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { Observable, Subject } = require('rxjs');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const [bundle] = buildSync({
  stdin: {
    contents: [
      "export { buildBsObjectRowVm, buildRisObjectRowVm, buildTerminalObjectRowVm, buildResultBsCard, buildResultRisCard } from './src/app/features/planner/result/result-sidebar-cards';",
      "export { buildFieldChartData, buildUeChartData, ResultChartScheduler } from './src/app/features/planner/result/result-sidebar-charts';",
      "export { observeResultPathlossModels, resolveResultPathlossModel } from './src/app/features/planner/result/result-sidebar-catalog';",
      "export { buildGlbBaseStationStats, buildGlbStatsCharts } from './src/app/features/planner/result/glb-preview-presentation';",
      "export { buildResultPanelVm } from './src/app/features/planner/result/result-panel.builder';",
      "export { readPanelResult } from './src/app/features/planner/result/result-panel-input';",
    ].join('\n'),
    resolveDir: root,
  },
  absWorkingDir: root,
  platform: 'node',
  format: 'cjs',
  bundle: true,
  write: false,
  external: ['rxjs'],
}).outputFiles;
const bundled = { exports: {} };
new Function('module', 'exports', 'require', bundle.text)(bundled, bundled.exports, require);
const {
  buildBsObjectRowVm,
  buildRisObjectRowVm,
  buildTerminalObjectRowVm,
  buildResultBsCard,
  buildResultRisCard,
  buildFieldChartData,
  buildUeChartData,
  ResultChartScheduler,
  observeResultPathlossModels,
  resolveResultPathlossModel,
  buildGlbBaseStationStats,
  buildGlbStatsCharts,
  buildResultPanelVm,
  readPanelResult,
} = bundled.exports;

test('result input selects the requested protocol and keeps compatible legacy statistics', () => {
  const fiveG = { coverage: { ratio: 0.2 } };
  const wifi = { coverage: { ratio: 0.99 } };
  const observation = { subfieldID: 8, coverage: 0.5 };
  const select5g = { protocol: '5G', network: '5G' };
  const selectWifi = { protocol: 'Wi-Fi', network: 'WiFi' };
  const dualWifi = { protocol: 'Wi-Fi', network: '5G+WiFi' };
  assert.equal(readPanelResult({ output: { pathLoss: { '5g': fiveG, wifi } } }, dualWifi).output, wifi);
  assert.equal(readPanelResult({ '5GOutput': fiveG, WiFiOutput: wifi }, select5g).output, fiveG);
  assert.equal(readPanelResult({ '5GOutput': fiveG }, dualWifi).output, null);
  const flat = { ...fiveG, subfieldStatistics: [observation] };
  const legacy = { input: { map: { protocol: '5G' } }, output: flat };
  assert.deepEqual(readPanelResult(legacy, select5g).observationOutput, {
    subfieldStatisticsAnalysis: [observation],
  });
  assert.equal(readPanelResult(legacy, { ...selectWifi, network: null }).output, null);
  assert.equal(readPanelResult(legacy, dualWifi).output, null);
});

test('planning goals check the selected scope and metric, including zero and an equal threshold', () => {
  const goals = (snapshot, output, evaluationFunc) =>
    buildResultPanelVm({ snapshot, output, evaluationFunc, observations: [], subfields: [] }).groups.flatMap(
      (group) => group.cards.map((card) => [card.targetText, card.status, card.actualValueText]),
    );
  const coverage = { enabled: true, ratio: 0.95 };
  const whole = { selectedPlanningMode: 'whole', wholeObjectives: { coverage } };
  assert.deepEqual(goals(whole, { fieldStatistics: { avg: { coverage: 95 } } }), [
    ['覆蓋率 >= 95%', 'passed', '95%'],
  ]);
  assert.deepEqual(goals(whole, { subfieldStatistics: [{ subfieldID: 7, coverage: 99 }] }), [
    ['覆蓋率 >= 95%', 'unknown', '—'],
  ]);
  const ue = {
    selectedPlanningMode: 'ue',
    ueObjectives: {
      coverage,
      throughput: { enabled: true, ratio: 0.95, rows: [{ areaPct: 95, ulDl: 'DL', op: '>=', mbps: 5 }] },
      delay: { enabled: true, ratio: 0.95, threshold: 5 },
    },
  };
  assert.deepEqual(
    goals(ue, {
      evaluationResult: {
        field: { coverage: { ratio: 0.99 }, throughput: { ratio: [{ DLValue: 0.99 }] } },
        ue: {
          coverage: { ratio: 0 },
          throughput: { ratio: [{ ULValue: 0.99, DLValue: 0.2 }] },
          latency: { ratio: [0.95] },
        },
      },
    }),
    [
      ['覆蓋率 >= 95%', 'failed', '0%'],
      ['終端數量 95% DL >= 5 Mbps', 'failed', '20%'],
      ['終端數量 95% <= 5 ms', 'passed', '95%'],
    ],
  );
  assert.deepEqual(
    goals(
      {
        selectedPlanningMode: 'whole',
        wholeObjectives: { sinr: { enabled: true, ratio: 0.95, threshold: 20 } },
      },
      {
        evaluationResult: { field: { sinr: { ratio: [0.99] } } },
        fieldStatistics: { avg: { coverageQuality: 99 } },
      },
      { field: { sinr: { activate: true, ratio: [{ compliance: 'moreThan', value: 15 }] } } },
    ),
    [['場域內面積 95% >= 20 dB', 'unknown', '—']],
  );
});

test('observation goals match the stored subfield ID and display the configured metric and operator', () => {
  const result = buildResultPanelVm({
    evaluationFunc: null,
    snapshot: {
      selectedPlanningMode: 'area',
      observeAreaPlans: {
        'observation-a': [
          { goal: 'coverage', op: '>=', value: 95 },
          { goal: 'quality', op: '<=', value: 15 },
        ],
        'observation-b': [{ goal: 'strength', op: '>=', value: -90 }],
      },
    },
    observations: [
      { id: 'observation-a', meshId: 300 },
      { id: 'observation-b', meshId: 301 },
    ],
    subfields: [
      { id: 'subf_8', subfieldID: 8, sceneObjectId: '300' },
      { id: 'subf_9', subfieldID: 9, sceneObjectId: '301' },
    ],
    output: {
      evaluationResult: { field: { coverage: { ratio: 1 } } },
      subfieldStatisticsAnalysis: [
        { subfieldID: 9, coverage: 99, signalQualityAvg: 20 },
        { subfieldID: 8, coverage: 20, signalQualityAvg: 15, signalStrengthAvg: -85 },
      ],
    },
  });
  assert.deepEqual(
    result.groups.flatMap((group) => group.cards.map((card) => [card.status, card.actualValueText])),
    [
      ['failed', '20%'],
      ['passed', '15 dB'],
      ['unknown', '—'],
    ],
  );
});

test('result cards retain localized values and distinguish repeated RIS model IDs', () => {
  const rows = [
    { id: 1, rowId: '5g-1', title: '—', type: 'default', items: [{ label: 'Tx Power', value: '10 dBm' }] },
    {
      id: 2,
      rowId: 'ap-2',
      title: 'Wi-Fi AP 2',
      type: 'candidate',
      items: [{ label: 'DL Params', value: '11ax' }],
    },
  ];
  assert.deepEqual(
    rows.map(buildResultBsCard).map((card) => [card.title, card.cardKey, card.items[0]]),
    [
      ['基站 1', 'bs:default:5g-1', { label: '功率', value: '10 dBm' }],
      ['Wi-Fi AP 2', 'bs:candidate:ap-2', { label: '下行調變能力', value: '11ax' }],
    ],
  );
  const ris = { id: 5, title: '—', type: 'candidate', listIndex: 3, rawPosition: [12, 9, 2], items: [] };
  const card = buildResultRisCard(ris);
  assert.equal(card.cardKey, 'ris:candidate:5#3');
  assert.deepEqual(card.selectPayload.rawPosition, [12, 9, 2]);
  assert.notEqual(card.cardKey, buildResultRisCard({ ...ris, listIndex: 4 }).cardKey);
});

test('object rows resolve legacy radio inputs, RIS profiles and terminal units without a panel', () => {
  const station = buildBsObjectRowVm({ ID: '3', rowId: 'chosen-3' }, 'candidate', {
    protocol: '5G',
    input: { txPower: 11 },
    inputRows: [{ id: 3, params: { txPower: 24, duplex: { tddParam: { dl: { frequency: 4800 } } } } }],
    location: () => '(12, 9, 2)',
  });
  const items = Object.fromEntries(station.items.map(({ label, value }) => [label, value]));
  assert.deepEqual([station.rowId, items['中心頻率'], items['功率']], ['chosen-3', '4800 MHz', '24 dBm']);
  const ris = buildRisObjectRowVm(
    { risID: 5, ris: { supportedFrequency: [3500, 3800] } },
    'candidate',
    3,
    '(12, 9, 2)',
    { incHorizontal: [20, 40] },
  );
  assert.equal(ris.title, 'RIS 4');
  assert.equal(ris.items.find((item) => item.label === '支援頻段 (MHz)').value, '3500 ~ 3800 MHz');
  assert.equal(ris.items.find((item) => item.label === '入射水平角範圍').value, '20 ~ 40');
  const terminal = buildTerminalObjectRowVm({ id: 8, signalQuality: 5 }, 'default');
  assert.equal(terminal.items[0].value, '5.00 dB');
});

test('field and UE charts preserve v2 slices, legacy rows, zero counts and CDFs', () => {
  const field = buildFieldChartData(
    { layeredModulationCount: [{ floorName: 'F1', slices: [{ zValue: 3, counts: [1, 3] }] }] },
    'modulation',
  );
  assert.deepEqual(field.bar, { labels: ['QPSK', '16-QAM'], rows: [[25, 75]], traceNames: ['z=3 m'] });
  assert.deepEqual(field.cdf.rows, [[25, 100]]);
  const legacy = buildFieldChartData(
    { layeredCoverage: ['1.05'], layeredSignalLevelCount: [[0, 0]] },
    'sinr',
  );
  assert.deepEqual(legacy.cdf, { labels: ['0', '1'], rows: [[0, 0]], traceNames: ['z=1.05 m'] });
  assert.deepEqual(buildUeChartData({ ueSignalLevelCount: [2, 2] }, 'sinr').cdf, {
    labels: ['0', '1'],
    values: [50, 100],
  });
});

test('GLB preview plots and station totals are derived from the current result without a page', () => {
  const charts = ['strength_cdf', 'modulation_hist', 'strength_hist', 'modulation_cdf'].map((id) => ({
    id,
    title: id,
    data: [
      { label: 'first', value: 10 },
      { label: 'second', value: 90 },
    ],
  }));
  const bsPerformance = [
    { servedUe: 1, avgThroughputMbps: 100 },
    { servedUe: 3, avgThroughputMbps: 20 },
    { servedUe: 0, avgThroughputMbps: 1000 },
  ];
  const result = { analysis: { charts, bsPerformance } };
  const stats = buildGlbBaseStationStats(result);
  assert.deepEqual([stats.totalUe, stats.totalDlMbps, stats.weightedAvgDlMbps], [4, 160, 40]);
  assert.deepEqual(
    stats.rows.map((row) => row.totalDlMbps),
    [100, 60, 0],
  );
  assert.deepEqual(buildGlbBaseStationStats(null), {
    rows: [],
    totalUe: 0,
    totalDlMbps: null,
    weightedAvgDlMbps: null,
  });
  const options = buildGlbStatsCharts(result);
  assert.deepEqual(
    Object.values(options).map((chart) => chart.series[0].type),
    ['bar', 'line', 'bar', 'line'],
  );
  assert.deepEqual(options.strengthCdf.xAxis.data, ['first', 'second']);
  assert.deepEqual(options.strengthCdf.series[0].data, [10, 90]);
  assert.equal(options.strengthCdf.series[0].label.formatter({ value: 10 }), '10.00%');
  assert.equal(buildGlbStatsCharts({ analysis: { charts: charts.slice(1) } }), null);
});

test('replaced catalogue requests and queued chart frames release their pending work', () => {
  const sessions = new Subject(),
    received = [],
    pending = new Map(),
    cancelled = [];
  const subscription = observeResultPathlossModels(
    sessions,
    (session) =>
      new Observable((subscriber) => {
        pending.set(session, subscriber);
        return () => cancelled.push(session);
      }),
  ).subscribe((result) => received.push(result));
  sessions.next('old');
  sessions.next('current');
  pending.get('old').next([{ id: 1 }]);
  pending.get('current').next([{ modelId: '17', name: 'Selected' }]);
  assert.equal(resolveResultPathlossModel(received.at(-1), 17).name, 'Selected');
  sessions.next('failed');
  pending.get('failed').error(new Error('fixture catalogue error'));
  assert.deepEqual(received.at(-1), []);
  sessions.next('leaving');
  subscription.unsubscribe();
  assert.deepEqual(cancelled, ['old', 'current', 'failed', 'leaving']);

  const frames = new Map();
  let nextFrame = 0;
  const scheduler = new ResultChartScheduler(
    (callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
    (id) => frames.delete(id),
  );
  const draw = [];
  const flush = () => {
    const ready = [...frames.values()];
    frames.clear();
    ready.forEach((callback) => callback());
  };
  scheduler.schedule(
    () => true,
    () => draw.push('old'),
  );
  scheduler.schedule(
    () => true,
    () => draw.push('latest'),
  );
  flush();
  flush();
  assert.deepEqual(draw, ['latest']);
  scheduler.schedule(
    () => false,
    () => draw.push('after leave'),
  );
  flush();
  flush();
  scheduler.cancel();
  flush();
  assert.deepEqual(draw, ['latest']);
});
