const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { of, NEVER, Subject, throwError } = require('rxjs');

const root = path.resolve(__dirname, '..');
const [bundle] = buildSync({
  stdin: {
    contents: `
      import '@angular/compiler';
      export { GisTaskWorkflow } from './src/app/services/gis-task-workflow.service';
      export { BaseTaskPayloadBuilder } from './src/app/builders/base-task-payload.builder';
      export { GisProjectSettings } from './src/app/features/planner/project/gis-project-settings';
      export { GisProjectOpen } from './src/app/features/planner/project/gis-project-open';
      export { readGisHistoryListLaunch, readGisHistoryFallback } from './src/app/features/planner/project/gis-project-history';
      export { buildGisProjectTaskSnapshot, captureGisProjectTaskSnapshot, GisProjectTasks } from './src/app/features/planner/project/gis-project-task-snapshot';
      export { GisProjectAutosave } from './src/app/features/planner/project/gis-project-autosave';
      export { FieldDomainStoreService } from './src/app/services/field-domain-store.service';
      export { prepareProjectTaskPayloads } from './src/app/builders/project-task-payload';
      export { buildStoreTaskV2Payload, buildSimulationV2Payload } from './src/app/builders/store-task-v2.serializer';
      export { SimulationApiService } from './src/app/services/simulation-api.service';
      export { buildRectangleVertices } from './src/app/utils/field-rectangle.util';
    `,
    resolveDir: root,
  },
  absWorkingDir: root,
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, baseUrl: '.' } },
  external: ['rxjs', 'rxjs/operators'],
  target: 'es2022',
  platform: 'node',
  format: 'cjs',
  bundle: true,
  write: false,
}).outputFiles;
const bundleModule = { exports: {} };
new Function('module', 'exports', 'require', bundle.text)(bundleModule, bundleModule.exports, require);
const {
  GisTaskWorkflow, BaseTaskPayloadBuilder, buildGisProjectTaskSnapshot, captureGisProjectTaskSnapshot, prepareProjectTaskPayloads, FieldDomainStoreService,
  buildStoreTaskV2Payload, buildSimulationV2Payload, GisProjectSettings, GisProjectTasks, GisProjectAutosave,
} = bundleModule.exports;

const body = (value) => ({ body: JSON.stringify(value) });
const calculation = input => {
  let sent;
  const http = { post: (url, data) => { assert.ok(url.endsWith('/calculate')); sent = JSON.parse(data); } };
  new bundleModule.exports.SimulationApiService(http).postCalculation(input, { taskId: 'copy', taskName: 'GIS' });
  return sent;
};

test('F89 3D sends final vertices for both area lists to store, simulation and planning', () => {
  const shape = {
    id: 0, radius: 0, rotateAngle: 30, rotateCenter: [100, 50],
    vertices: bundleModule.exports.buildRectangleVertices(100, 50, 40, 20, 30),
  };
  const input = { map: { coordinateSystem: 'cartesian' }, field: {
    regionalDivision: [{ regionId: 1, shape, pathLossModel: { id: 1 } }], subfieldList: [{ subfieldId: 1, shape }],
  } };
  for (const make of [buildStoreTaskV2Payload, buildSimulationV2Payload, calculation]) {
    const { field } = make(input);
    for (const area of [...field.regionalDivision, ...field.subfieldList]) {
      assert.equal(area.shape.verticesRotated, true);
      assert.equal(area.shape.rotateAngle, 30);
      assert.deepEqual(area.shape.rotateCenter, { xM: 100, yM: 50 });
      assert.deepEqual(area.shape.vertices[0], { xM: 87.6795, yM: 31.3397 });
    }
  }
});

test('IDs remain JSON integers, with separate antenna identities and bounded slice map keys', () => {
  const point = { xM: 2, yM: 5, heightM: 1 };
  const antennas = [7, 2147483647].map(id => ({ id, modelId: 8, position: point }));
  const input = { bsList: { defaultBs: [{ id: 17, position: point, antenna: antennas }] }, ueList: [{ id: 23, position: point }],
    slice: { list: [{ id: 10, type: 'uRLLC', useState: false }], bsMap: { 17: [{ sliceId: 10 }] }, ueMap: { 23: [{ sliceId: 10 }] } } };
  for (const make of [buildStoreTaskV2Payload, calculation, buildSimulationV2Payload]) {
    const run = make(input);
    assert.deepEqual(run.bsList.defaultBs[0].antenna.map(a => [a.id, a.modelId]), [[7, 8], [2147483647, 8]]);
    assert.deepEqual(run.slice, input.slice);
    for (const invalid of [null, 0, -1, '7', 1.5, 2147483648]) {
      const old = structuredClone(input);
      old.bsList.defaultBs[0].antenna[0].id = invalid;
      assert.throws(() => make(old), /defaultBs\[0\].antenna\[0\].id.*2147483647/);
    }
    for (const key of ['01', '0', '-1', '2147483648']) {
      assert.throws(() => make({ ...input, slice: { ...input.slice, bsMap: { [key]: [] } } }), /bsMap/);
    }
  }
});

test('two floors retain their own heatmap heights and draft gaps are rejected at computation', () => {
  const floors = [{ floorId: 2, floorName: '二樓', floorHeight: 4 }, { floorId: 1, floorName: '大廳', floorHeight: 3 }];
  const height = [{ floorId: 1, sliceHeight: [0, 1.5] }, { floorId: 2, sliceHeight: [4, 5] }];
  const input = { action: 'update', taskName: 'Floors', taskId: 'old', sessionId: 'session', map: { floorInfo: floors, height } };
  for (const make of [buildStoreTaskV2Payload, calculation, buildSimulationV2Payload]) {
    assert.deepEqual(make(input).map.floorInfo, floors);
    assert.deepEqual(make(input).map.height, height);
    assert.deepEqual(make({ ...input, zValue: '[2]' }).map.height, [{ floorId: 1, sliceHeight: [2] }, height[1]]);
  }
  for (const bad of [[height[0]], [height[0], { floorId: 2, sliceHeight: [] }]]) {
    const draft = { ...input, map: { floorInfo: floors, height: bad } };
    assert.deepEqual(buildStoreTaskV2Payload(draft).map.height, bad);
    for (const make of [calculation, buildSimulationV2Payload]) assert.throws(() => make(draft), /樓層/);
  }
  for (const make of [buildStoreTaskV2Payload, calculation, buildSimulationV2Payload]) {
    assert.throws(() => make({ ...input, map: { floorInfo: floors, height: [height[0], height[0]] } }), /樓層編號重複/);
  }
  const nullable = { ...input, map: { height, floorInfo: [{ floorId: 2, floorName: null, floorMaterialId: null }, floors[1]] } };
  assert.deepEqual(buildStoreTaskV2Payload(nullable).map.floorInfo[0], nullable.map.floorInfo[0]);
  for (const make of [calculation, buildSimulationV2Payload]) assert.deepEqual(make(nullable).map.floorInfo[0], { floorId: 2 });
});

test('draft slice state stays undecided and simulation and calculate require a choice and enabled bandwidth', () => {
  const run = item => ({ slice: { list: [item], bsMap: { '1': [{ sliceId: 8, priority: null }] }, ueMap: {} } });
  const slice = { id: 8, sliceType: 'URLLC', bandwidth: null };
  assert.deepEqual(buildStoreTaskV2Payload(run(slice)).slice.list, [{ id: 8, type: 'uRLLC', bandwidth: null }]);
  for (const make of [calculation, buildSimulationV2Payload]) {
    for (const state of [undefined, null, 'false']) assert.throws(() => make(run({ ...slice, useState: state })), /選擇/);
    assert.throws(() => make(run({ ...slice, useState: true })), /切片 8 的頻寬/);
    const disabled = make(run({ ...slice, useState: false })).slice;
    assert.deepEqual(disabled.list, [{ id: 8, type: 'uRLLC', useState: false }]);
    assert.deepEqual(disabled.bsMap['1'], [{ sliceId: 8 }]);
    assert.equal(make(run({ ...slice, useState: true, bandwidth: 20 })).slice.list[0].bandwidth, 20);
  }
});

test('simulation clears all three public candidate pools without changing storage or 5G planning input', () => {
  const point = { xM: 12, yM: 28, heightM: 6 };
  const pool = id => ({ position: [{ id, ...point, installation: 'Customized', floorId: 1 }], antenna: { modelId: 9, frequency: 3600 } });
  const ris = { id: 33, floorId: 1, position: point, modelId: 8, profileId: 9, angle: { thetaDeg: 85, phiDeg: 15 } };
  const draft = { isSimulation: true, bsList: { candidateBs: pool(21) }, apList: { candidateAp: pool(27) }, risList: { defaultRis: [{ ...ris, id: 3 }], candidateRis: [ris] } };
  const original = structuredClone(draft);
  const sim = buildSimulationV2Payload(draft);
  assert.deepEqual([sim.bsList.candidateBs, sim.apList.candidateAp, sim.risList.candidateRis], [{ position: [] }, { position: [] }, []]);
  assert.deepEqual(sim.risList.defaultRis, draft.risList.defaultRis);
  const stored = buildStoreTaskV2Payload(draft);
  assert.deepEqual([stored.bsList.candidateBs, stored.apList.candidateAp, stored.risList.candidateRis], [pool(21), pool(27), [ris]]);
  const plan = calculation({ ...draft, apList: { candidateAp: { position: [] } } });
  assert.deepEqual([plan.bsList.candidateBs, plan.risList.candidateRis], [pool(21), [ris]]);
  const marker = { position: [], antenna: { modelId: [], frequency: [] } };
  for (const make of [buildStoreTaskV2Payload, calculation, buildSimulationV2Payload]) {
    const empty = make({ bsList: { candidateBs: marker }, apList: { candidateAp: marker } });
    assert.deepEqual([empty.bsList.candidateBs, empty.apList.candidateAp], [{ position: [] }, { position: [] }]);
  }
  assert.deepEqual(draft, original);
});
const payload = { sessionid: 'session-a' };
const buildSave = async () => payload;
const until = async (condition) => {
  for (let i = 0; i < 40; i++) {
    if (condition()) return;
    await Promise.resolve();
  }
  assert.ok(condition(), 'Expected asynchronous operation to begin');
};

function createWorkflow(overrides = {}) {
  const calls = [];
  const record = (method, args, value) => {
    calls.push([method, ...args]);
    return overrides[method]?.(...args) ?? of(value);
  };
  const flow = new GisTaskWorkflow({
    postStoreTask: (_, opts) => record('save', [opts], body({
      taskId: { create: opts.taskName === 'Project B' ? 'project-b' : 'project-a', update: opts.taskId, storeAsNew: opts.taskId, storeAsCopy: 'copy-c' }[opts.action],
    })),
    postStoreResult: (request) => record('store-result', [request], {}),
  }, {
    postSimulation: (_, opts) => record('submit', [opts], body({ taskid: 'run-d' })),
    postCalculation: (_, opts) => record('calculate', [opts], body({ taskid: 'run-d' })),
  }, {
    getProgress: (...args) => record('poll', args, { progress: 100 }),
    getCompleteCalcResult: (...args) => record('result', args, { metadata: { taskId: args[0], sessionId: args[1] }, output: {} }),
    getHeatmap: (...args) => record('heatmap', args, {}),
  });
  const run = (controller = new AbortController(), updates = [], mode = 'simulation') => flow.compute(
    'Project A', async () => ({ store: payload, buildSimulation: () => payload }),
    () => payload.sessionid, controller.signal, (value) => updates.push(value), mode,
  );
  return { flow, calls, run };
}

function createAutosaveFixture(save) {
  const { flow, calls } = createWorkflow({ save });
  flow.restoreProject('project-a', 'Project A');
  const settings = new GisProjectSettings();
  settings.rename('Project A');
  const field = new FieldDomainStoreService();
  const tasks = new GisProjectTasks({
    field,
    settings,
    catalog: {},
    sync: { registerMapBuildings() {} },
    measurements: { read: () => ({ sceneBuildingMeshes: [], floorHeight: 11, obstacles: [], legacyObservations: [] }) },
    workflow: flow,
    builder: new BaseTaskPayloadBuilder(),
    readEditor: () => ({ sceneName: 'Project A', sessionId: 'fixture', goalMode: 'simulation', planningSettings: null }),
  });
  const editor = { mounted: true, loading: false, editing: true, dragging: false, networkChangePending: false };
  const notices = [];
  const autosave = new GisProjectAutosave({
    tasks,
    workflow: flow,
    readEditor: () => editor,
    readSession: () => ({ userId: 'fixture-user', sessionId: 'fixture' }),
    saved: (...args) => notices.push(args),
    duplicateName: () => notices.push(['duplicate']),
    failed: (error) => notices.push(['failed', error.message]),
  });
  return { autosave, editor, field, tasks, notices, calls, flow, settings };
}

test('F84/F85 history preserves zero thresholds, all solver flags and the selected model through every request', async () => {
  const solverConfig = { maxDepth: 0, reflection: false, refraction: false, diffraction: false };
  const threshold = { rsrp: -105, sinr: 0 };
  const input = { solverConfig, field: { threshold, defaultPathLossModel: { '5g': 27, wifi: -1 } },
    map: { protocol: '5G', gpsBounds: { south: 24.77, west: 121.04, north: 24.78, east: 121.05 } } };
  for (const read of [bundleModule.exports.readGisHistoryListLaunch, bundleModule.exports.readGisHistoryFallback]) {
    const { settings, tasks } = createAutosaveFixture();
    const { meta, committed } = read({ input }, { taskId: 'project-a', taskName: 'Project A' });
    settings.initialize(meta, committed.bbox);
    const prepared = await tasks.prepare();
    const bodies = [buildStoreTaskV2Payload(prepared.store), buildSimulationV2Payload(prepared.buildSimulation()), calculation(prepared.store)];
    for (const { field, solverConfig: solver } of bodies) {
      assert.equal(field.threshold.rsrp, -105);
      assert.equal(field.threshold.sinr, 0);
      assert.deepEqual(solver, solverConfig);
      assert.equal(field.defaultPathLossModel['5g'], 27);
    }
  }
});

test('F116 first edit to a saved result forks once, then manual and automatic saves stay on that version', async () => {
  for (const manual of [false, true]) {
    const { flow, tasks, field, autosave, calls } = createAutosaveFixture();
    const launch = new bundleModule.exports.GisProjectOpen().getLaunch(() => ({
      history: { metadata: { taskId: 'project-a', sessionId: 's', result: 1 } },
    }), 's');
    flow.restoreStoredResult(launch.taskId, launch.sessionId, launch.historyResultAvailable);
    autosave.start(false);
    field.addUe({ x: 2, y: 3, z: 1 });
    assert.equal(flow.planSave(tasks.taskName).action, 'storeAsCopy');
    if (manual) await tasks.save('update', tasks.taskName);
    else await autosave.saveIfChanged();
    assert.equal(tasks.hasChanges, false);
    await autosave.saveIfChanged();
    field.addUe({ x: 4, y: 5, z: 1 });
    await autosave.saveIfChanged();
    assert.deepEqual(calls.map(([, r]) => [r.action, r.taskId]), [['storeAsCopy', ''], ['update', 'copy-c']]);
    assert.equal(flow.hasStoredResult, false);
    assert.equal(flow.projectTaskId, 'copy-c');
  }
});

test('F40 compute marks just the submitted edits saved, avoiding an extra autosave after storing results', async () => {
  const { tasks, flow, calls, field, autosave } = createAutosaveFixture();
  autosave.start(false);
  field.addUe({ x: 2, y: 3, z: 1 });
  const { task } = await flow.compute(tasks.taskName, signal => tasks.prepareForCompute(signal),
    () => 'fixture', new AbortController().signal, () => {});
  await flow.storeResult(task, 'user-a');
  await autosave.saveIfChanged();
  assert.equal(tasks.hasChanges, false);
  assert.equal(flow.hasStoredResult, true);
  assert.equal(calls.filter(([op]) => op === 'save').length, 1);
});

test('F40 failed fork preserves the original, and an old project ID cannot receive the new result', async () => {
  const { flow, calls, run } = createWorkflow({
    save: () => calls.length === 1 ? throwError(() => new Error('offline')) : undefined,
    submit: () => of(body({ taskId: 'project-a' })),
  });
  flow.restoreProject('project-a', 'Project A');
  flow.restoreStoredResult('project-a', 'session-a', true);
  await assert.rejects(run(), /offline/);
  assert.equal(flow.projectTaskId, 'project-a');
  assert.equal(flow.hasStoredResult, true);
  await assert.rejects(run(), /原專案 ID/);
  assert.equal(flow.projectTaskId, 'copy-c');
  assert.equal(flow.hasStoredResult, false);
  assert.deepEqual(calls.map(([op]) => op), ['save', 'save', 'submit']);
});

test('F40 a separate saved result ID must not be reused for the copy or its next run', async () => {
  for (const endpoint of ['save', 'submit']) {
    const { flow, calls, run } = createWorkflow({ [endpoint]: () => of(body({ taskId: 'old-result' })) });
    flow.restoreProject('project-a', 'Project A');
    flow.restoreStoredResult('old-result', 'session-a', true);
    await assert.rejects(run(), /原專案|原結果/);
    assert.deepEqual(calls.map(([op]) => op), endpoint === 'save' ? ['save'] : ['save', 'submit']);
    assert.equal(flow.projectTaskId, endpoint === 'save' ? 'project-a' : 'copy-c');
  }
});

test('F116 queued saves of a project with results create only one new version', async () => {
  const { flow, calls } = createWorkflow();
  flow.restoreProject('project-a', 'Project A');
  flow.restoreStoredResult('project-a', 'session-a', true);
  await Promise.all([flow.save('update', 'Project A', buildSave), flow.save('storeAsCopy', 'Project A', buildSave)]);
  assert.deepEqual(calls.map(([, request]) => [request.action, request.taskId]), [['storeAsCopy', ''], ['update', 'copy-c']]);
});

test('autosave skips clean, dragging, busy views and retries a failed update on the next five-minute tick', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let fail = false;
  const { autosave, editor, field, tasks, calls, notices, settings, flow } = createAutosaveFixture(() =>
    fail ? throwError(() => new Error('save failed')) : undefined);
  const advance = async (duration = 300000) => {
    t.mock.timers.tick(duration);
    await new Promise(setImmediate);
  };
  autosave.start();
  try {
    await advance();
    assert.equal(calls.length, 0);
    editor.dragging = true;
    field.addUe({ x: 1, y: 2, z: 1 });
    await advance(299999);
    assert.equal(calls.length, 0);
    await advance(1);
    assert.equal(calls.length, 0);
    editor.dragging = false;
    await tasks.save('update', tasks.taskName);
    assert.equal(settings.field.height, 11);
    await advance();
    assert.equal(calls.length, 1, 'normalization during manual save is covered by its saved snapshot');
    field.addUe({ x: 3, y: 4, z: 2 });
    for (const [key, blocked, ready] of [
      ['mounted', false, true], ['loading', true, false],
      ['editing', false, true], ['networkChangePending', true, false],
    ]) {
      editor[key] = blocked;
      await advance();
      assert.equal(calls.length, 1, key);
      editor[key] = ready;
    }
    let finishBusy;
    const busy = flow.runEditorOperation('compute', () => new Promise(resolve => { finishBusy = resolve; }));
    await advance();
    assert.equal(calls.length, 1);
    finishBusy();
    await busy;
    fail = true;
    await advance();
    assert.deepEqual(notices, [['failed', 'save failed']]);
    fail = false;
    await advance();
    assert.deepEqual(calls.map(([, request]) => [request.action, request.taskId]), Array(3).fill(['update', 'project-a']));
    assert.deepEqual(notices.at(-1), ['update', 'Project A']);
    await advance();
    assert.equal(calls.length, 3);
  } finally {
    autosave.stop();
  }
});

test('autosave retries the captured edit scene while results are open', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let offline = true;
  const { autosave, editor, field, tasks, calls, notices } = createAutosaveFixture(() =>
    offline ? throwError(() => new Error('offline')) : of(body({ taskId: 'project-a' })));
  const advance = async () => { t.mock.timers.tick(300000); await new Promise(setImmediate); };
  autosave.start();
  try {
    field.addUe({ x: 2, y: 3, z: 1 });
    await autosave.captureBeforeResults(new AbortController().signal);
    editor.editing = false;
    tasks.storePayload = () => { throw new Error('read result scene instead of the edit snapshot'); };
    await advance();
    assert.deepEqual(notices, [['failed', 'offline']]);
    offline = false;
    await advance();
    assert.deepEqual(notices.at(-1), ['update', 'Project A']);
    assert.equal(tasks.hasChanges, false);
    await advance();
    assert.equal(calls.length, 2);
  } finally {
    autosave.stop();
  }
});

test('autosave keeps edits made during a request and stops publishing when the project leaves', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const manualResponse = new Subject();
  const leavingResponse = new Subject();
  let saves = 0;
  const { autosave, field, tasks, calls, notices, flow } = createAutosaveFixture(() =>
    ++saves === 1 ? manualResponse : leavingResponse);
  autosave.start();
  try {
    field.addUe({ x: 1, y: 2, z: 1 });
    const manual = tasks.save('update', tasks.taskName);
    await until(() => manualResponse.observed);
    field.addUe({ x: 6, y: 7, z: 1 });
    manualResponse.next(body({ taskId: 'project-a' }));
    await manual;
    t.mock.timers.tick(300000);
    await until(() => leavingResponse.observed);
    assert.equal(calls.length, 2, 'edits after the manual request still need saving');
    autosave.stop();
    leavingResponse.next(body({ taskId: 'project-a' }));
    await new Promise(setImmediate);
    assert.equal(leavingResponse.observed, false);
    assert.equal(flow.busy, false);
    assert.deepEqual(notices, []);
    t.mock.timers.tick(600000);
    assert.equal(calls.length, 2);
  } finally {
    autosave.stop();
  }
});

test('F40 first run updates the draft and recomputing a saved result switches to a fresh version', async () => {
  for (const mode of ['planning', 'simulation']) {
    const accept = ({ taskId }) => of(body({ taskId }));
    const { flow, calls, run } = createWorkflow({ submit: accept, calculate: accept,
      poll: () => of({ pathLoss: { progress: 100 }, rayTracing: null }),
    });
    flow.restoreProject('project-a', 'Project A');
    const first = await run(undefined, [], mode);
    assert.equal(first.task.taskId, 'project-a');
    await flow.storeResult(first.task, 'user-a');
    assert.equal(flow.hasStoredResult, true);
    const second = await run(undefined, [], mode);
    assert.equal(second.task.taskId, 'copy-c');
    assert.equal(flow.projectTaskId, 'copy-c');
    assert.equal(flow.hasStoredResult, false);
    assert.equal(flow.storedResultTarget('user-a', 'session-a', null), null);
    await run(undefined, [], mode);
    assert.deepEqual(calls.filter(([op]) => op === 'save').map(([, v]) => [v.action, v.taskId]), [
      ['update', 'project-a'], ['storeAsCopy', ''], ['update', 'copy-c'],
    ]);
  }
});

test('create, update, save as, submission, polling and saved result use their own accepted IDs', async () => {
  const { flow, calls } = createWorkflow();
  await flow.save('create', 'Project A', buildSave);
  await flow.save('update', 'Project A', buildSave);
  await flow.save('storeAsNew', 'Project B', buildSave);
  const { task } = await flow.compute('Project B', async () => ({ store: payload, buildSimulation: () => payload }),
    () => payload.sessionid, new AbortController().signal, () => {});
  assert.equal(flow.projectTaskId, 'project-b');
  assert.deepEqual(calls.filter(c => c[0] === 'save').map(([, r]) => [r.action, r.taskId]), [
    ['create', ''], ['update', 'project-a'], ['create', ''], ['update', 'project-b'],
  ]);
  assert.equal(calls.find(c => c[0] === 'submit')[1].taskId, 'project-b');
  assert.deepEqual(calls.filter(c => ['poll', 'result', 'heatmap'].includes(c[0])), [
    ['poll', 'run-d', 'session-a'], ['result', 'run-d', 'session-a'], ['heatmap', 'run-d', 'session-a'],
  ]);
  await flow.storeResult(task, 'user-a');
  assert.deepEqual(calls.at(-1), ['store-result', { taskId: 'run-d', sessionId: 'session-a', taskName: 'Project B', userId: 'user-a' }]);
  assert.equal(flow.projectTaskId, 'project-b');
});

test('GIS editor operations remain exclusive when a cancelled computation finishes late', async () => {
  const { flow } = createWorkflow();
  let finishCompute;
  let finishRead;
  let computeSignal;
  const compute = flow.runEditorOperation('compute', signal => {
    computeSignal = signal;
    return new Promise(resolve => { finishCompute = resolve; });
  });
  await flow.runEditorOperation('save', () => assert.fail('save entered during computation'));
  await flow.runEditorOperation('readResult', () => assert.fail('history entered during computation'));
  assert.equal(flow.isRunning('compute'), true);
  flow.cancelOperation('compute');
  assert.equal(computeSignal.aborted, true);
  const read = flow.runEditorOperation('readResult', () => new Promise(resolve => { finishRead = resolve; }));
  finishCompute();
  await compute;
  assert.equal(flow.isRunning('readResult'), true);
  finishRead();
  await read;
  assert.equal(flow.busy, false);
});

test('save requests are serialized while a delayed create is pending', async () => {
  const heldCreate = new Subject();
  const { flow, calls } = createWorkflow({
    save: (opts) => opts.action === 'create' && opts.taskName === 'Project A' ? heldCreate : undefined,
  });
  const create = flow.save('create', 'Project A', buildSave);
  const secondCreate = flow.save('create', 'Project A', buildSave);
  const saveAs = flow.save('storeAsNew', 'Project B', buildSave);
  await until(() => calls.length === 1);
  assert.equal(calls[0][1].taskId, '');
  heldCreate.next(body({ taskId: 'project-a' }));
  await Promise.all([create, secondCreate, saveAs]);
  assert.deepEqual(calls.map(([, r]) => [r.action, r.taskId]), [
    ['create', ''], ['update', 'project-a'], ['create', ''],
  ]);
  assert.equal(flow.projectTaskId, 'project-b');
});

test('missing and mismatched identifiers never advance to an unrelated operation', async () => {
  for (const action of ['create', 'storeAsNew', 'storeAsCopy']) {
    const { flow, calls, run } = createWorkflow({
      save: (options) => options.action === (action === 'storeAsNew' ? 'create' : action) ? of(body({ result: 1 })) : undefined,
    });
    if (action !== 'create') flow.restoreProject('project-a', 'Project A');
    if (action === 'storeAsCopy') flow.restoreStoredResult('project-a', 'session-a', true);
    await assert.rejects(action === 'storeAsCopy' ? run() : flow.save(action, 'Next', buildSave), /缺少任務 ID/);
    assert.equal(flow.projectTaskId, action === 'create' ? '' : 'project-a');
    assert.equal(calls.length, 1);
  }

  const cases = [
    [{ submit: () => of(body({ result: 1 })) }, /缺少任務 ID/, 'submit'],
    [{ result: () => of({ metadata: { taskId: 'different-job' } }) }, /任務 ID 與模擬任務不符/, 'heatmap'],
    [{ result: () => of({ metadata: { sessionId: 'different-session' } }) }, /sessionId 與模擬任務不符/, 'heatmap'],
  ];
  for (const [overrides, message, lastCall] of cases) {
    const { flow, calls, run } = createWorkflow(overrides);
    flow.restoreProject('project-a', 'Project A');
    await assert.rejects(run(), message);
    assert.equal(calls.at(-1)[0], lastCall);
    assert.equal(flow.projectTaskId, 'project-a');
  }

  const { flow } = createWorkflow({
    save: (options) => of(body(options.taskName === 'Legacy' ? {} : { taskId: 'wrong-project' })),
  });
  flow.restoreProject('project-a', 'Project A');
  await assert.rejects(flow.save('update', 'Wrong', buildSave), /專案 ID 與請求不符/);
  assert.equal((await flow.save('update', 'Legacy', buildSave)).taskId, 'project-a');
});

for (const mode of ['planning', 'simulation']) {
  test(`${mode} reads results and heatmap only after all enabled engines finish`, async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const done = { progress: 100 };
    const bothDone = { pathLoss: done, rayTracing: done };
    for (const replies of [
      [{ pathLoss: done }, { pathLoss: done, rayTracing: { progress: 0 } },
        { pathLoss: done, rayTracing: null }, { pathLoss: done, rayTracing: {} },
        { pathLoss: done, rayTracing: { progress: 70 } }, bothDone],
      [{ pathLoss: { progress: 40 }, rayTracing: done }, bothDone],
      [{ pathLoss: done, rayTracing: null }],
    ]) {
      let polls = 0;
      const { flow, calls, run } = createWorkflow({ poll: () => of(replies[polls++]) });
      flow.restoreProject('project-a', 'Project A');
      const reads = () => calls.filter(([name]) => name === 'result' || name === 'heatmap');
      const updates = [];
      const finished = run(new AbortController(), updates, mode);
      for (const reply of replies.slice(0, -1)) {
        await new Promise(setImmediate);
        assert.deepEqual(reads(), [], 'premature result request after ' + JSON.stringify(reply));
        assert.ok(!updates.includes(100));
        t.mock.timers.tick(3000);
      }
      await finished;
      assert.equal(polls, replies.length);
      assert.equal(updates.at(-1), 100);
      assert.deepEqual(reads(), [['result', 'run-d', 'session-a'], ['heatmap', 'run-d', 'session-a']]);
    }
  });
}

test('a ray tracing failure stops planning and simulation before either result request', async () => {
  for (const mode of ['planning', 'simulation']) {
    const failed = { progress: -1, error: { code: 'RT_ENGINE_ERROR' } };
    const { flow, calls, run } = createWorkflow({ poll: () => of({ pathLoss: { progress: 100 }, rayTracing: failed }) });
    flow.restoreProject('project-a', 'Project A');
    await assert.rejects(run(new AbortController(), [], mode), mode === 'planning' ? /RT_ENGINE_ERROR/ : /射線追蹤.*RT_ENGINE_ERROR/);
    assert.equal(calls.at(-1)[0], 'poll');
  }
});

test('progress retries request timeouts and unreadable legacy progress, and terminates on a gateway timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  let polls = 0;
  const { flow, calls, run } = createWorkflow({
    poll: () => {
      polls++;
      if (polls === 1) return NEVER;
      if (polls === 2) return throwError(() => ({ error: { text: '{"progress":,"index":-1}' } }));
      if (polls === 3) return of({ pathLoss: { progress: 100 }, rayTracing: { progress: 40 } });
      assert.deepEqual(updates, [40]);
      assert.equal(calls.some(c => c[0] === 'result'), false);
      return of({ pathLoss: { progress: 100 }, rayTracing: { progress: 100 } });
    },
  });
  flow.restoreProject('project-a', 'Project A');
  const updates = [];
  const pending = run(new AbortController(), updates);
  await until(() => polls === 1);
  t.mock.timers.tick(10000);
  for (let attempt = 1; attempt < 4; attempt++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(3000);
  }
  await pending;
  assert.deepEqual(updates, [40, 100]);
  assert.ok(calls.filter(c => c[0] === 'poll').every(c => c[1] === 'run-d'));

  const gateway = createWorkflow({ poll: () => throwError(() => ({ status: 504 })) });
  gateway.flow.restoreProject('project-a', 'Project A');
  await assert.rejects(gateway.run(), { status: 504 });
  assert.equal(gateway.calls.at(-1)[0], 'poll');
  assert.equal(gateway.flow.projectTaskId, 'project-a');
});

for (const mode of ['planning', 'simulation']) {
  test(mode + ' accepts completion on poll 201 without resubmitting the job', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    let polls = 0;
    const { flow, calls, run } = createWorkflow({
      poll: () => of({ pathLoss: { progress: 100 }, rayTracing: { progress: ++polls === 201 ? 100 : 0 } }),
    });
    flow.restoreProject('project-a', 'Project A');
    const pending = run(new AbortController(), [], mode);
    for (let i = 1; i <= 200; i++) {
      await new Promise(setImmediate);
      assert.equal(polls, i);
      assert.equal(calls.at(-1)[0], 'poll');
      t.mock.timers.tick(3000);
    }
    await pending;
    assert.equal(polls, 201);
    assert.equal(calls.filter(c => ['calculate', 'submit'].includes(c[0])).length, 1);
    assert.deepEqual(calls.slice(-2).map(c => c[0]), ['result', 'heatmap']);
  });

  test(mode + ' polls immediately and every three seconds for 60 minutes while ray tracing is pending', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const timestamps = [];
    const { flow, calls, run } = createWorkflow({
      poll: () => {
        timestamps.push(Date.now());
        return of({ pathLoss: { progress: 100 }, rayTracing: { progress: 0 } });
      },
    });
    flow.restoreProject('project-a', 'Project A');
    const startedAt = Date.now();
    const finished = run(new AbortController(), [], mode).catch(error => ({ error, time: Date.now() }));
    for (let i = 0; i < 1200; i++) {
      await new Promise(setImmediate);
      assert.equal(timestamps[i], startedAt + i * 3000, mode + ' poll ' + (i + 1));
      t.mock.timers.tick(3000);
    }
    const { error, time } = await finished;
    assert.equal(time, startedAt + 3_600_000);
    assert.match(error.message, /progress polling timeout/);
    assert.match(flow.classifyComputeFailure(error, mode === 'planning').message, /60 分鐘/);
    assert.equal(timestamps.length, 1200);
    assert.equal(calls.at(-1)[0], 'poll');
  });

  test(mode + ' stops an outstanding progress request at the one-hour deadline even after just two polls', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
    const lastRequest = new Subject();
    let polls = 0;
    const { flow, calls, run } = createWorkflow({
      poll: () => ++polls === 1 ? of({ pathLoss: { progress: 40 }, rayTracing: null }) : lastRequest,
    });
    flow.restoreProject('project-a', 'Project A');
    const finished = assert.rejects(run(new AbortController(), [], mode), /progress polling timeout/);
    await new Promise(setImmediate);
    // Resume a suspended tab one second before the deadline.
    t.mock.timers.tick(3_599_000);
    await new Promise(setImmediate);
    assert.ok(lastRequest.observed);
    t.mock.timers.tick(1000);
    assert.equal(lastRequest.observed, false);
    await finished;
    assert.equal(polls, 2);
    assert.equal(calls.at(-1)[0], 'poll');
  });
}

test('planning keeps the same job after a progress gateway timeout at minute ten', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const timestamps = [];
  const { flow, calls, run } = createWorkflow({
    poll: () => {
      timestamps.push(Date.now());
      if (Date.now() === 600_000) return throwError(() => ({ status: 504 }));
      if (Date.now() === 603_000) return throwError(() => ({ status: 408 }));
      return of({ pathLoss: { progress: 100 }, rayTracing: { progress: Date.now() > 603_000 ? 100 : 0 } });
    },
  });
  flow.restoreProject('project-a', 'Project A');
  let failure;
  const pending = run(new AbortController(), [], 'planning').catch(error => {
    failure = flow.classifyComputeFailure(error, true);
  });
  for (let i = 0; i <= 201; i++) {
    await new Promise(setImmediate);
    assert.equal(timestamps[i], i * 3000);
    assert.equal(failure, undefined, 'planning ended at ' + Date.now() + 'ms');
    assert.equal(calls.at(-1)[0], 'poll');
    t.mock.timers.tick(3000);
  }
  await pending;
  assert.equal(timestamps.at(-1), 606_000);
  assert.equal(calls.filter(c => c[0] === 'calculate').length, 1);
  assert.ok(calls.filter(c => c[0] === 'poll').every(c => c[1] === 'run-d'));
  assert.deepEqual(calls.slice(-2).map(c => c[0]), ['result', 'heatmap']);
});

test('a planning engine TIMEOUT stops polling and identifies the backend, not the browser deadline', async () => {
  const { flow, calls, run } = createWorkflow({
    poll: () => of({ pathLoss: { progress: -1, error: { code: 'TIMEOUT', msg: 'computation exceeded its time limit' } }, rayTracing: null }),
  });
  flow.restoreProject('project-a', 'Project A');
  await assert.rejects(run(new AbortController(), [], 'planning'), error => {
    assert.match(flow.classifyComputeFailure(error, true).message ?? '', /後端.*TIMEOUT/);
    return true;
  });
  assert.deepEqual(calls.map(c => c[0]), ['save', 'calculate', 'poll']);
});

test('planning never retries calculate, invalid sessions or result reads on a progress retry policy', async () => {
  for (const [phase, status] of [['calculate', 422], ['poll', 401], ['poll', 404], ['result', 504]]) {
    const { flow, calls, run } = createWorkflow({
      poll: () => of({ pathLoss: { progress: 100 }, rayTracing: null }),
      [phase]: () => throwError(() => ({ status })),
    });
    flow.restoreProject('project-a', 'Project A');
    await assert.rejects(run(new AbortController(), [], 'planning'), { status });
    assert.equal(calls.filter(c => c[0] === phase).length, 1);
  }
});

test('cancellation or editor teardown ignores delayed responses, and retry stays with the new run', async () => {
  const delayed = new Subject();
  let count = 0;
  const { flow, calls, run } = createWorkflow({
    submit: () => ++count === 1 ? delayed : of(body({ taskId: 'new-run' })),
  });
  flow.restoreProject('project-a', 'Project A');
  const controller = new AbortController();
  const first = assert.rejects(run(controller), { name: 'AbortError' });
  await until(() => count === 1);
  controller.abort();
  const second = await run();
  delayed.next(body({ taskId: 'late-run' }));
  await first;
  assert.equal(second.task.taskId, 'new-run');
  assert.deepEqual(calls.filter(c => c[0] === 'poll').map(c => c[1]), ['new-run']);

  const destroyed = createWorkflow({ poll: () => NEVER });
  destroyed.flow.restoreProject('old-project', 'Project A');
  const abandoned = assert.rejects(destroyed.run(), { name: 'AbortError' });
  await until(() => destroyed.calls.some(c => c[0] === 'poll'));
  destroyed.flow.close();
  await abandoned;
  assert.equal(destroyed.calls.at(-1)[0], 'poll');
  const next = createWorkflow();
  await next.flow.save('create', 'New Project', buildSave);
  assert.equal(next.flow.projectTaskId, 'project-a');
  assert.equal(destroyed.flow.projectTaskId, 'old-project');
});

test('a late result cannot be accepted after another project becomes current in the editor', async () => {
  const delayed = new Subject();
  const { flow, calls, run } = createWorkflow({ result: () => delayed });
  flow.restoreProject('project-a', 'Project A');
  const abandoned = assert.rejects(run(), /運算期間專案已變更/);
  await until(() => calls.some(call => call[0] === 'result'));
  await flow.save('storeAsNew', 'Project B', buildSave);
  delayed.next({ metadata: { taskId: 'run-d', sessionId: 'session-a' }, output: {} });
  delayed.complete();
  await abandoned;
  assert.equal(flow.projectTaskId, 'project-b');
});

test('simulation prepares the request pair once and checks the live session before submission', async () => {
  const copy = new Subject();
  const { flow, calls } = createWorkflow({ save: () => copy });
  flow.restoreProject('project-a', 'Project A');
  let activeSession = payload.sessionid;
  let preparations = 0;
  let builtSimulation = 0;
  const run = flow.compute('Project A', async () => {
    preparations++;
    return { store: payload, buildSimulation: () => { builtSimulation++; return payload; } };
  }, () => activeSession, new AbortController().signal, () => {});
  const rejected = assert.rejects(run, /運算期間登入狀態已變更/);
  await until(() => calls.some(call => call[0] === 'save'));
  activeSession = 'session-b';
  copy.next(body({ taskId: 'project-a' }));
  await rejected;
  assert.equal(preparations, 1);
  assert.equal(builtSimulation, 0);
  assert.deepEqual(calls.map(call => call[0]), ['save']);
  assert.equal(flow.projectTaskId, 'project-a');
});


test('GIS project settings preserve the map anchor and restore the confirmed network independently', () => {
  const settings = new GisProjectSettings();
  const other = new GisProjectSettings();
  const bounds = { south: 24.77, west: 121.04, north: 24.78, east: 121.05 };
  settings.initialize({
    networkType: '5G+WiFi', band: 'n257', wifiBand: '5GHz',
    fieldSize: { height: -1 }, cutHeights: [null, 2, ' 4.5 ', '', 6, 10],
    solverConfig: { maxDepth: 5 },
  }, bounds);
  assert.equal(settings.field.band, 'n78');
  assert.equal(settings.field.wifiBand, '5GHz');
  assert.equal(settings.field.height, 3.5);
  assert.equal(settings.field.solverConfig.maxDepth, 5);
  assert.deepEqual(settings.field.cutHeights, ['2', '4.5', '6']);
  assert.deepEqual(settings.map.bbox, bounds);
  assert.notEqual(settings.map.bbox, bounds);
  assert.equal(settings.field.length, settings.map.widthMeters);
  assert.equal(settings.field.width, settings.map.heightMeters);
  assert.ok(Math.abs(settings.field.gpsOriginLat - bounds.south) < 0.000001);
  assert.ok(Math.abs(settings.field.gpsOriginLon - bounds.west) < 0.000001);

  settings.field.gpsOriginLat = 25;
  settings.field.gpsOriginLon = 122;
  settings.markGpsOriginEdited();
  settings.initialize(null, { ...bounds, north: 24.79 });
  assert.deepEqual([settings.field.gpsOriginLat, settings.field.gpsOriginLon], [25, 122]);

  settings.field.defaultPathLossModel['5g'] = 27;
  const confirmedPathLoss = { ...settings.field.defaultPathLossModel };
  const stations = [
    { id: 'station', protocol: '5G' }, { id: 'ap', protocol: 'Wi-Fi' },
  ];
  const earlier = settings.prepareNetworkChange('WiFi', stations);
  const current = settings.prepareNetworkChange('WiFi', stations);
  assert.equal(settings.allowsPlacement('antenna_1'), false);
  assert.deepEqual(current.stationIds, ['station']);
  assert.equal(settings.completeNetworkChange(earlier, true), false);
  assert.equal(settings.field.networkType, 'WiFi');
  assert.equal(settings.completeNetworkChange(current, false), false);
  assert.equal(settings.field.networkType, '5G+WiFi');
  assert.equal(settings.field.band, 'n78');
  assert.deepEqual(settings.field.defaultPathLossModel, confirmedPathLoss);
  assert.equal(settings.allowsPlacement('antenna_1'), true);

  settings.field.networkType = '5G';
  settings.field.band = 'n79';
  settings.field.wifiBand = '';
  const confirmed = settings.prepareNetworkChange('5G', stations);
  assert.deepEqual(confirmed.stationIds, [], 'pure 5G retains existing AP rows');
  settings.field.band = 'n257';
  assert.equal(settings.completeNetworkChange(confirmed, true), true);
  assert.deepEqual([settings.field.networkType, settings.field.band, settings.field.wifiBand], ['5G', 'n79', '']);
  assert.equal(settings.completeNetworkChange(confirmed, true), false);
  assert.equal(other.field.networkType, '5G');
  assert.equal(other.map, null);
});

test('store and simulation payloads use the same detached field data without a scene', () => {
  const settings = {
    projectName: 'Offset field', fieldMapSource: 'gis', networkType: '5G',
    length: 100, width: 80, height: 15, cutHeights: ['2', '', '6'], heatmapGrid: '1x1',
    sinrThreshold: 17, rsrpThreshold: -91, band: 'n78', wifiBand: '5GHz',
    solverConfig: { maxDepth: 5, reflection: false, refraction: true, diffraction: false },
  };
  const field = {
    existingBs: [], candidateBs: [], intelligentPanels: [], candidateRis: [],
    ueList: [], obstacles: [], zones: [], observes: [], subfields: [], regionalDivisions: [],
  };
  const bbox = { south: 24.77, west: 121.04, north: 24.78, east: 121.05 };
  const sceneBuildingMeshes = [{
    name: 'building-historic',
    metadata: { finalLocalForMesh: { x: 20, z: 30 } },
    boundingBox: {
      minimumWorld: { x: -33, y: 2, z: -14 },
      maximumWorld: { x: -27, y: 14, z: -6 },
    },
  }];
  const obstacleList = [{
    name: 'building-historic', position: [20, 30, 2], shape: 0, floorId: 1,
    obstLength: 6, obstWidth: 8, obstHeight: 12,
  }];
  const snapshot = buildGisProjectTaskSnapshot({
    settings, field, sceneName: 'Scene', taskId: 'historic-project', sessionId: 'session-a',
    now: new Date('2026-01-01T00:00:00Z'), meta: { bbox },
    sceneBuildingMeshes, obstacleList, userPlacedObstacles: [], subfieldList: [],
    floorHeight: 15, planningMode: false, onlyRealBsPosition: true, planningSettings: null,
    gpsAnchor: { originLat: 24.77, originLon: 121.04, originAlt: 0 },
  });
  settings.solverConfig.maxDepth = 9;
  field.ueList.push({ x: 30, y: 45, z: 1, rxGain: 0 });
  bbox.north = 24.79;
  sceneBuildingMeshes[0].metadata.finalLocalForMesh.x = 55;
  obstacleList[0].position[0] = 55;
  assert.equal(snapshot.input.taskMeta.taskId, 'historic-project');
  assert.deepEqual(snapshot.input.basicField.ueList, []);
  assert.deepEqual(snapshot.input.basicField.cutHeights, [2, 6]);
  assert.equal(snapshot.input.basicField.solverConfig.maxDepth, 5);
  assert.equal(snapshot.mapContext.gpsBounds.latitudeMax, 24.78);
  assert.equal(snapshot.obstacleList[0].position[0], 20);
  const original = structuredClone(snapshot);
  const prepared = prepareProjectTaskPayloads(snapshot, new BaseTaskPayloadBuilder());
  const simulation = prepared.buildSimulation();
  assert.deepEqual(JSON.parse(simulation.obstacleInfo).slice(0, 6), [20, 30, 2, 6, 8, 12]);
  const storeRequest = buildStoreTaskV2Payload(prepared.store, { action: 'storeAsCopy', taskId: '' });
  const simRequest = buildSimulationV2Payload(simulation, { taskId: 'copy-c' });
  assert.equal(storeRequest.taskId, '');
  assert.equal(simRequest.taskId, 'copy-c');
  assert.deepEqual(storeRequest.map.gpsBounds, simRequest.map.gpsBounds);
  assert.deepEqual(storeRequest.map.height, simRequest.map.height);
  assert.deepEqual(storeRequest.solverConfig, original.input.basicField.solverConfig);
  assert.deepEqual(simRequest.solverConfig, storeRequest.solverConfig);
  assert.deepEqual(snapshot, original);
});

test('GIS snapshot capture registers map data once and detaches the measured obstacle and RIS defaults', async () => {
  const field = new FieldDomainStoreService();
  const panel = field.addIntelligentPanel({ x: 10, y: 12, z: 2, risId: null, profileId: 99 });
  const settings = {
    projectName: 'Measured field', fieldMapSource: 'gis', networkType: '5G',
    length: 100, width: 80, height: 15, cutHeights: ['2'], heatmapGrid: '1x1',
    sinrThreshold: 17, rsrpThreshold: -91, band: 'n78', wifiBand: '5GHz',
    solverConfig: { maxDepth: 5, reflection: false, refraction: true, diffraction: false },
  };
  const originalFootprint = [{ x: 15, z: 20 }, { x: 25, z: 20 }, { x: 25, z: 40 }];
  const position = [20, 30, 2];
  let registrations = 0;
  let measurements = 0;
  const snapshot = await captureGisProjectTaskSnapshot({
    field, catalog: {
      defaultRis: async () => ({ risID: 14, profileID: 18 }),
      firstProfile: () => assert.fail('default profile is already available'),
    },
    readSettings: () => settings,
    readProject: () => ({ meta: null, sceneName: 'Scene', taskId: 'project-A', sessionId: 'fixture',
      planningMode: false, planningSettings: null, gpsAnchor: null }),
    registerMapBuildings: () => {
      registrations++;
      field.addObstacle({ id: 'building-1', shape: 'building', width: 20, length: 10,
        height: 12, metadata: { footprintVertices: originalFootprint } });
    },
    measure: (state, measuredSettings) => {
      measurements++;
      assert.equal(measuredSettings.projectName, settings.projectName);
      assert.equal(state.intelligentPanels[0].profileID, 18);
      return { sceneBuildingMeshes: [], floorHeight: 14, legacyObservations: [],
        obstacles: [{ row: state.obstacles[0], position, footprintPoints: originalFootprint }] };
    },
  });
  assert.equal(registrations, 1);
  assert.equal(measurements, 1);
  assert.equal(snapshot.onlyRealBsPosition, true);
  settings.solverConfig.maxDepth = 7;
  field.updateIntelligentPanel(panel.id, { x: 42 });
  position[0] = 93;
  originalFootprint[0].x = 99;
  assert.equal(snapshot.input.basicField.solverConfig.maxDepth, 5);
  assert.equal(snapshot.input.basicField.intelligentPanels[0].x, 10);
  assert.equal(snapshot.input.basicField.intelligentPanels[0].risID, 14);
  assert.deepEqual(snapshot.obstacleList[0].position, [20, 30, 2]);
  assert.equal(snapshot.obstacleList[0].footprintPoints[0].x, 15);
  assert.equal(snapshot.obstacleList[0].shape, 4);
  assert.equal(snapshot.floorHeight, 14);
});

test('F113 lost writes check the same project once and never automatically repeat a POST', async () => {
  for (const phase of ['calculate','submit','save']) {
    const {flow,calls,run}=createWorkflow({
      [phase]:()=>throwError(()=>({status:phase==='calculate'?504:0})),
      poll:()=>of({pathLoss:{progress:100},rayTracing:null}),
    });
    flow.restoreProject('project-a','Project A');
    const result=await run(new AbortController(),[],phase==='calculate'?'planning':'simulation');
    assert.equal(result.task.taskId,'project-a');
    assert.deepEqual(calls.filter(([op])=>op==='poll'),[['poll','project-a','session-a']]);
    assert.equal(calls.filter(([op])=>op===phase).length,1);
    if(phase==='save') assert.ok(!calls.some(([op])=>op==='submit'));
  }
});
test('F113 a missing progress record cannot confirm rejection or justify replaying a copy', async () => {
  for(const status of [404,500]) {
    const {flow,calls,run}=createWorkflow({submit:()=>throwError(()=>({status:0})),poll:()=>throwError(()=>({status}))});
    flow.restoreProject('project-a','Project A');
    await assert.rejects(run(),e=>flow.classifyComputeFailure(e).kind==='unknown');
    assert.deepEqual(calls.map(([op])=>op),['save','submit','poll']);
  }
  const {flow,calls,run}=createWorkflow({save:()=>throwError(()=>({status:0}))});
  flow.restoreProject('project-a','Project A');
  flow.restoreStoredResult('project-a','session-a',true);
  await assert.rejects(run(),e=>flow.classifyComputeFailure(e).kind==='unknown');
  assert.deepEqual(calls.map(([op])=>op),['save']);
});

// Per-issue boundary cases. These names are also checked in the issue audit.
test('F40 computing a saved version sends its successor ID to the selected engine', async () => {
  for (const mode of ['planning','simulation']) {
    const accept = opts => of(body({taskId:opts.taskId}));
    const {flow, calls, run}=createWorkflow({submit:accept,calculate:accept,poll:()=>of({pathLoss:{progress:100},rayTracing:null})});
    flow.restoreProject('project-a','Project A');
    const first=await run(undefined,[],mode);
    await flow.storeResult(first.task,'user-a');
    const next=await run(undefined,[],mode);
    assert.deepEqual(calls.filter(([op])=>op==='submit'||op==='calculate').map(([op,args])=>[op,args.taskId]),
      ['project-a','copy-c'].map(id=>[mode==='planning'?'calculate':'submit',id]));
    assert.equal(next.task.taskId,'copy-c');
    assert.equal(calls.filter(([op])=>op==='store-result').length,1);
  }
});

test('F79 planning can still complete at 59 minutes 57 seconds', async t=>{
  t.mock.timers.enable({apis:['setInterval','Date']});
  let polls=0;
  const {flow,run,calls}=createWorkflow({poll:()=>of({pathLoss:{progress:100},rayTracing:{progress:++polls===1200?100:50}})});
  flow.restoreProject('project-a','Project A');
  const start=Date.now();
  const pending=run(new AbortController(),[],'planning');
  for(let i=1;i<1200;i++){
    await new Promise(setImmediate);
    assert.equal(polls,i);
    t.mock.timers.tick(3000);
  }
  await pending;
  assert.equal(Date.now()-start,3597000);
  assert.equal(polls,1200);
  assert.equal(calls.filter(([op])=>op==='calculate').length,1);
});

async function reopenDraft(input){
  const {settings,tasks}=createAutosaveFixture();
  const map={protocol:'5G',gpsBounds:{south:24.77,west:121.04,north:24.78,east:121.05}};
  const {meta,committed}=bundleModule.exports.readGisHistoryListLaunch({input:{...input,map}}, {taskId:'project-a',taskName:'Project A'});
  settings.initialize(meta,committed.bbox);
  return tasks.prepare();
}
test('F84 zero SINR and negative RSRP survive a second save and simulation',async()=>{
  const threshold={rsrp:-105,sinr:0};
  const first=await reopenDraft({field:{threshold}});
  const next=await reopenDraft(buildStoreTaskV2Payload(first.store));
  const {field}=buildSimulationV2Payload(next.buildSimulation());
  assert.deepEqual([field.threshold.rsrp,field.threshold.sinr],[-105,0]);
});
test('F85 maxDepth zero survives a second save independently of solver flags',async()=>{
  for(const reflection of [true,false]){
    const solverConfig={maxDepth:0,reflection,refraction:true,diffraction:false};
    const first=await reopenDraft({solverConfig});
    const next=await reopenDraft(buildStoreTaskV2Payload(first.store));
    assert.deepEqual(buildStoreTaskV2Payload(next.store).solverConfig,solverConfig);
  }
});
test('F116 changing an unsimulated draft then autosaving after a result forks exactly once',async()=>{
  const {flow,tasks,field,autosave,calls}=createAutosaveFixture();
  autosave.start(false);
  field.addUe({x:3,y:2,z:1});
  await tasks.save('update',tasks.taskName);
  flow.restoreStoredResult('project-a','fixture',true);
  field.addUe({x:3,y:5,z:1});
  await autosave.saveIfChanged();
  field.addUe({x:3,y:6,z:1});
  await tasks.save('update',tasks.taskName);
  assert.deepEqual(calls.map(([,v])=>[v.action,v.taskId]),[['update','project-a'],['storeAsCopy',''],['update','copy-c']]);
});
