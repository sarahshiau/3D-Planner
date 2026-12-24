// Hermetic coverage of the assertions used by the opt-in integration runners.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { checkHealth } = require('./check-site-services.cjs');
const { checkReadback } = require('./check-gis-readback.cjs');
const { checkMatrices, loadReader, checkPower } = require('./check-pathloss-integration.cjs');

test('Health requires the selected instance, database and Redis. No redirects or URL credentials', async (t) => {
  const body = { testRunId: 'local', status: 'ok', db: 'ok', redis: 'ok' };
  let redirect = false;
  const server = createServer((request, response) => {
    if (redirect) response.writeHead(302, { Location: '/login' });
    response.end(JSON.stringify(body));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  assert.deepEqual(await checkHealth(origin, 'local'), { backend: 'ok', db: 'ok', redis: 'ok' });
  await assert.rejects(checkHealth(origin, 'other'), /Unexpected backend/);
  await assert.rejects(checkHealth(origin.replace('127.', 'user@127.')), /credentials/);
  for (const key of ['db', 'redis', 'status']) {
    body[key] = 'error';
    await assert.rejects(checkHealth(origin), /health check failed/);
    body[key] = 'ok';
  }
  redirect = true;
  await assert.rejects(checkHealth(origin));
});

function sample() {
  const grid = [
    [
      [1, 2],
      [3, null],
      [4, 5],
    ],
  ];
  const map = () => ({ 1: structuredClone(grid) });
  return {
    '5G': { sinrMap: map(), rsrpMap: map(), dlThroughputMap: map(), ulThroughputMap: map() },
    'Wi-Fi': { snrMap: map(), rssiMap: map(), dlThroughputMap: map(), ulThroughputMap: map() },
  };
}

function fixture() {
  const before = sample();
  const args = {
    projectName: 'GISQAabc',
    project: 'id',
    run: 'id',
    network: '5G+WiFi',
    before,
    after: structuredClone(before),
  };
  const task = { id: 'id', group_id: 1, mode: 'simulate', result: 1, protocol: 'multi' };
  const encoded = JSON.stringify(before['5G'].sinrMap[1]);
  const common = { floor_id: 1, dl_throughput_map: encoded, ul_throughput_map: encoded };
  const grids = [
    { ...common, protocol: 'cellular', sinr_map: encoded, rsrp_map: encoded },
    { ...common, protocol: 'wifi', snr_map: encoded, rssi_map: encoded },
  ];
  const events = [];
  const connection = {
    query: async (sql) => events.push(sql),
    execute: async (sql, params) => {
      assert.match(sql, /^SELECT /);
      if (sql.includes('FROM task ')) {
        assert.deepEqual(params, [args.projectName, args.project, args.run]);
        return [[task]];
      }
      assert.match(sql, /FROM output_heatmap WHERE task_id = \?/);
      assert.deepEqual(params, [args.run]);
      return [grids];
    },
    rollback: async () => events.push('rollback'),
    release: () => events.push('release'),
  };
  const run = () => checkReadback({ getConnection: async () => connection }, args);
  return { task, args, grids, events, run };
}

test('Read-only verification covers both protocols, all four metrics and null cells', async () => {
  const f = fixture();
  assert.deepEqual(await f.run(), { layers: 8, cells: 48 });
  assert.deepEqual(f.events, ['START TRANSACTION READ ONLY', 'rollback', 'release']);
});

test('Unrelated project, missing floor, stale cache, damaged SQL and changed metric cannot pass', async () => {
  const outside = fixture();
  outside.args.projectName = 'customer';
  await assert.rejects(outside.run(), /dedicated/);
  assert.deepEqual(outside.events, []);
  for (const damage of [
    (f) => (f.task.id = 'other'),
    (f) => (f.task.result = 0),
    (f) => f.grids.pop(),
    (f) => (f.grids[0].floor_id = 2),
    (f) => (f.args.after['Wi-Fi'].rssiMap[1][0][1][1] = 0),
    (f) => (f.grids[0].ul_throughput_map = '[[[1,2],[3,null],[4,6]]]'),
    (f) => (f.grids[1].snr_map = 'broken'),
  ]) {
    const f = fixture();
    damage(f);
    await assert.rejects(f.run());
    assert.deepEqual(f.events, ['START TRANSACTION READ ONLY', 'rollback', 'release']);
  }
});

const input = () => ({
  map: { length: 15, width: 10, resolution: 5, height: [{ floorId: 1, sliceHeight: [1.5] }] },
  bsList: { defaultBs: [{}] },
});
test('Engine grid [x][y] maps to row y, column x including an asymmetric null cell', () => {
  const output = { heatmap: sample() };
  const reader = loadReader();
  const rows = checkMatrices(reader, input(), output, ['5G', 'Wi-Fi']);
  assert.equal(rows.length, 8);
  assert(rows.every((row) => row.cells === 5));
  class WrongReader {
    selectFrameData() {
      return { matrix: { z: output.heatmap['5G'].sinrMap[1][0] } };
    }
  }
  assert.throws(() => checkMatrices(WrongReader, input(), output, ['5G']), /orientation/);
});
test('F36 detects an engine that treats mW as dBm', async () => {
  const engine = {
    run: async (payload) => {
      const heatmap = sample();
      if (payload.bsList.defaultBs[0].powerUnit === 'mw') heatmap['5G'].rsrpMap[1][0][0][0] = 250;
      return { heatmap };
    },
  };
  await assert.rejects(checkPower(engine, input, '5G', loadReader()), /F36.*conversion/);
});

test('The integration table accounts for every issue exactly once', () => {
  const expected = require('./issue-audit/issues.json')
    .map((row) => row.id)
    .sort();
  const doc = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../docs/handover/live-integration.md'),
    'utf8',
  );
  const ids = doc
    .split(/\r?\n/)
    .filter((line) => line.startsWith('| F'))
    .flatMap((line) => {
      const [, group, scope, evidence] = line.split('|').map((s) => s.trim());
      assert(['實際驗證', '部分驗證', '待環境驗證', '前端案例'].includes(scope) && evidence);
      return group.split('、');
    });
  assert.equal(ids.length, 104);
  assert.deepEqual(ids.sort(), expected);
});

const { verifyDraft, verifyAntennas } = require('./check-history-integration.cjs');

test('F04 moving one AP must also move its second antenna', () => {
  const ap = {
    params: { band: '5G', channel: '36', bandwidth: 20, guardInterval: 0 },
    antenna: [3, 8].map((id, i) => ({
      id,
      modelId: i + 3,
      gain: i + 2,
      angle: { thetaDeg: 21, phiDeg: 328, fixed: true },
      position: { longitude: 121.044 + i / 100000 },
    })),
  };
  const seed = { apList: { defaultAp: [ap] } };
  const after = structuredClone(seed);
  const antennas = after.apList.defaultAp[0].antenna;
  antennas[0].position.longitude += 1 / 101000;
  assert.throws(() => verifyDraft('ap', seed, after), /F04 antenna moved/);
  antennas[1].position.longitude += 1 / 101000;
  verifyDraft('ap', seed, after);
  after.apList.defaultAp[0].params.guardInterval = 1;
  assert.throws(() => verifyDraft('ap', seed, after), /F86\/F92/);
});

test('History preserves zeroes, half-metre cells and terminals without a floor', () => {
  const seed = {
    field: { threshold: { rsrp: -105, sinr: 0 } },
    solverConfig: { maxDepth: 0, reflection: false, refraction: false, diffraction: false },
    map: { resolution: 0.5 },
    ueList: [{ id: 1, floorId: 1 }, { id: 2 }],
  };
  verifyDraft('settings', seed, structuredClone(seed));
  for (const [code, change] of [
    ['F84', (d) => (d.field.threshold.sinr = 5)],
    ['F85', (d) => (d.solverConfig.maxDepth = 3)],
    ['F96', (d) => (d.map.resolution = 4)],
    ['F97', (d) => (d.ueList[1].floorId = 1)],
  ]) {
    const after = structuredClone(seed);
    change(after);
    assert.throws(() => verifyDraft('settings', seed, after), new RegExp(code));
  }
});

test('F87 a copied station cannot lose an antenna or revert to a default model', () => {
  const seed = {
    bsList: {
      defaultBs: [
        {
          antenna: [
            { modelId: 5, gain: 2 },
            { modelId: 1, gain: 0 },
          ],
        },
      ],
    },
  };
  const copy = structuredClone(seed);
  const stations = copy.bsList.defaultBs;
  stations.push(structuredClone(stations[0]));
  verifyAntennas(seed, copy, 2);
  stations[1].antenna[0].modelId = 1;
  assert.throws(() => verifyAntennas(seed, copy, 2), /F87 antenna/);
  stations[1].antenna.shift();
  assert.throws(() => verifyAntennas(seed, copy, 2), /F87 antenna/);
});
