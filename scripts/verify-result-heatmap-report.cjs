const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const [bundle] = buildSync({
  stdin: {
    contents: [
      "export { ResultHeatmapData } from './src/app/features/planner/result/result-heatmap-data';",
      "export { buildCoverageGoal } from './src/app/services/result-data.service';",
      "export { GisResultView } from './src/app/features/planner/result/gis-result-view';",
      "export { ReportHeatmapBuilder } from './src/app/features/planner/result/report/report-heatmap.builder';",
      "export { LatestResultRender } from './src/app/features/planner/result/latest-result-render';",
      "export { sampleHeatmapValueAtUv, sampleHeatmapValueAtWorld } from './src/app/features/planner/scene/gis-heatmap-cursor';",
      "export { renderGisBackendHeatmapFrame } from './src/app/features/planner/scene/gis-backend-heatmap-frame';",
      "export { GisResultRays } from './src/app/features/planner/scene/gis-result-rays';",
      "export { readLocalGisHeatmap } from './src/app/features/planner/scene/gis-local-heatmap';",
      "export { MeshBuilder, NullEngine, Scene, Vector3 } from '@babylonjs/core';",
      "export { normalizeCompleteCalcResultResponse, mergeHeatmapIntoCompleteCalcResult } from './src/app/utils/result-payload.util';",
    ].join('\n'),
    resolveDir: root,
  },
  absWorkingDir: root,
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, baseUrl: '.' } },
  target: 'es2022', platform: 'node', format: 'cjs', bundle: true, write: false,
}).outputFiles;
const exported = { exports: {} };
new Function('module', 'exports', 'require', bundle.text)(exported, exported.exports, require);
const { ResultHeatmapData, buildCoverageGoal, GisResultView, ReportHeatmapBuilder, LatestResultRender, sampleHeatmapValueAtUv, sampleHeatmapValueAtWorld,
  normalizeCompleteCalcResultResponse, mergeHeatmapIntoCompleteCalcResult, renderGisBackendHeatmapFrame, GisResultRays,
  readLocalGisHeatmap, MeshBuilder, NullEngine, Scene, Vector3 } = exported.exports;
const overlay = { obstacles: [], existingBs: [], suggestedBs: [], ris: [], ue: [], bsLabel: 'BS' };
const matrix = (value) => ({ 1: [[[value, null], [value + 1, value + 2]], [[value + 10, null], [value + 11, value + 12]]] });

test('preview coverage meets the goal at and above the threshold', () => {
  for (const [coverage, passed] of [[0, false], [94.5, false], [95, true], [95.5, true]]) {
    assert.deepEqual(buildCoverageGoal('preview', coverage, 95), {
      title: 'preview', resultCoveragePct: coverage, thresholdCoveragePct: 95, passed,
    });
  }
});

test('ray path rendering replaces only its own geometry and restores the scene render group', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const rays = new GisResultRays();
  scene.setRenderingAutoClearDepthStencil(1, true, true, false);
  const context = {
    scene, floor: null, origin: { x: 100, z: -20 }, originAltitude: 0, gpsAnchor: null,
    result: { output: { rayTracing: { paths: { items: [{ points: [[20, 30, 2], [25, 40, 3]] }] } } } },
  };
  try {
    rays.show(context);
    const [first] = rays.meshes;
    const material = first.material;
    const path = first.metadata.rayPath;
    assert.deepEqual(path[0].asArray(), [120, 2.35, 10]);
    assert.deepEqual(path.at(-1).asArray(), [125, 3.35, 20]);
    assert.equal(scene.getAutoClearDepthStencilSetup(1).autoClear, false);
    rays.show(context);
    assert.equal(rays.meshes.length, 1);
    assert.equal(first.isDisposed(), true);
    assert.equal(scene.materials.includes(material), false);
    rays.clear();
    rays.clear();
    assert.equal(rays.meshes.length, 0);
    assert.deepEqual(scene.getAutoClearDepthStencilSetup(1), { autoClear: true, depth: true, stencil: false });
  } finally { rays.clear(); scene.dispose(); engine.dispose(); }
});

test('local heatmap uses scene geometry and publishes one consistent raster without a page', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const floor = MeshBuilder.CreateGround('field', { width: 20, height: 20 }, scene);
  floor.position.set(100, 0, 220);
  floor.computeWorldMatrix(true);
  const antenna = MeshBuilder.CreateBox('antenna_owner', {}, scene);
  antenna.position.set(95, 1.05, 215);
  antenna.metadata = { type: 'antenna' };
  antenna.computeWorldMatrix(true);
  try {
    const raster = readLocalGisHeatmap({ floor, mode: 'rsrp', resolution: 'preview', sliceY: 1.05 });
    assert.equal(raster.hoverZ.length, 2);
    assert.ok(raster.hoverZ.every(row => row.length === 2 && row.every(Number.isFinite)));
    assert.equal(raster.hoverZ[0][0], -70);
    assert.equal(raster.unit, 'dBm');
    assert.deepEqual(raster.hoverMeta.min.asArray(), [90, 0, 210]);
    assert.deepEqual(raster.antennaCell.asArray(), [95, 1.05, 215]);
    assert.equal(raster.hoverMeta.sliceY, 1.05);
  } finally { scene.dispose(); engine.dispose(); }
});

test('cursor samples the displayed world extent with the baked image orientation and preserves coverage IDs', () => {
  const bounds = { min: { x: 100, z: -20 }, max: { x: 140, z: 60 }, nx: 2, nz: 2, plotlyReverseY: true };
  const z = [[10, 20], [30, 40]];
  assert.equal(sampleHeatmapValueAtWorld(bounds, z, 120, 20).value, 25);
  assert.equal(sampleHeatmapValueAtWorld(bounds, z, 99, 0), null);
  assert.equal(sampleHeatmapValueAtUv({ ...bounds, textureFlipV: true }, z, 0, 0, 'nearest').value, 30);
  assert.equal(sampleHeatmapValueAtUv(bounds, [[null, 1], [3, 4]], 0, 0, 'nearest'), null);
});
function result() {
  return mergeHeatmapIntoCompleteCalcResult(normalizeCompleteCalcResultResponse({
    input: { map: { length: 2, width: 2, resolution: 1, height: [{ sliceHeight: [1.05, 3] }] } },
    output: { pathLoss: { '5G': {}, 'Wi-Fi': {} } },
  }), { pathLoss: {
    '5G': { sinrMap: matrix(5), rsrpMap: matrix(-100) },
    'Wi-Fi': { snrMap: matrix(20), rssiMap: matrix(-80) },
  } });
}

test('GIS result activation replaces the snapshot and resets the selection without accepting an old activation', () => {
  const view = new GisResultView();
  const first = result();
  const firstActivation = view.activate(first, 'WiFi');
  assert.equal(view.result, first);
  assert.equal(view.protocol, 'Wi-Fi');
  assert.equal(view.slice, 1.05);
  view.selectMode('rsrp');
  assert.equal(view.setManualRange({ min: -105, max: -80 }), true);
  assert.deepEqual(view.frameOptions('rsrp').range, { min: -105, max: -80 });
  assert.equal(view.selectProtocol('unknown'), false);
  assert.equal(view.selectProtocol('5G'), true);
  assert.deepEqual(view.bannerRange, { min: -140, max: -40 });
  view.selectMode('coverage');
  assert.deepEqual(view.bannerRange, { min: 0, max: 1 });
  view.selectEngine('rayTracing');
  assert.equal(view.mode, 'sinr');

  const second = result();
  const nextActivation = view.activate(second, '5G+WiFi');
  assert.equal(view.isCurrent(firstActivation), false);
  assert.equal(view.isCurrent(nextActivation), true);
  assert.equal(view.result, second);
  assert.equal(view.engine, 'pathLoss');
  assert.equal(view.protocol, '5G');
  assert.deepEqual(view.frameOptions('sinr').range, { min: 0, max: 28.9 });
  view.invalidate();
  assert.equal(view.isCurrent(nextActivation), false);
});

test('rendered frame binds the PNG, cursor extent and strongest marker to one selection', async () => {
  const source = result();
  const selection = new ResultHeatmapData({ protocol: '5G', engine: 'pathLoss', sliceHeight: 3 });
  const min = new Vector3(100, 0, 200), max = new Vector3(102, 0, 202);
  let current = true;
  const request = {
    result: source, mode: 'sinr', selection, options: { threshold: 'rsrp_minus_90' }, min, max,
    firstBaseStation: { x: 1.5, y: 0.5 }, isCurrent: () => current,
    draw: async (matrix, nx, nz, range, raster) => {
      assert.deepEqual(matrix, [[15, 16], [null, 17]]);
      assert.deepEqual([nx, nz, range.zmin, range.zmax, raster.worldWidth, raster.worldDepth], [2, 2, 15, 17, 2, 2]);
      return true;
    },
    exportPng: async () => 'fixture-png',
  };
  const frame = await renderGisBackendHeatmapFrame(request);
  assert.equal(frame.imageBase64, 'fixture-png');
  assert.equal(frame.hoverMeta.plotlyReverseY, true);
  assert.equal(frame.hoverMeta.min.x, 100);
  assert.deepEqual(frame.strongest.asArray(), [101.5, 3, 201.5]);
  assert.equal(await renderGisBackendHeatmapFrame({ ...request, exportPng: async () => {
    current = false;
    return 'late-png';
  } }), null);
});

test('live and report matrices keep protocol, height, null cells and coverage thresholds consistent', () => {
  const source = result(), untouched = structuredClone(source);
  const report = new ReportHeatmapBuilder({ length: 2, width: 2, sliceHeight: 1.05 });
  const sets = report.build(source, ['5G', 'Wi-Fi'], false, () => overlay);
  for (const protocol of ['5G', 'Wi-Fi']) {
    for (const sliceHeight of [1.05, 3]) {
      const data = new ResultHeatmapData({ protocol, engine: 'pathLoss', sliceHeight });
      const raw = data.getBackendHeatmapSourceByMode(source, 'sinr');
      const live = data.extractBackendHeatmapMatrix(raw, source);
      const pdf = sets.find(set => set.protocol === protocol).groups
        .find(group => group.mode === 'sinr').layers.find(layer => layer.sliceHeight === sliceHeight);
      assert.deepEqual(live.z, pdf.z);
      assert.equal(live.z[1][0], null);
      assert.equal(live.z[0][0], (protocol === '5G' ? 5 : 20) + (sliceHeight === 3 ? 10 : 0));
      assert.deepEqual([live.width, live.height, live.sliceY], [2, 2, sliceHeight]);
      const coverage = data.buildCoverageHeatmapMatrix(source, 'rsrp_minus_90');
      assert.equal(coverage.z[0][0], protocol === 'Wi-Fi' || sliceHeight === 3 ? 1 : 0);
      assert.equal(coverage.z[1][0], null);
    }
  }
  assert.deepEqual(source, untouched);
  const missing = new ResultHeatmapData({ protocol: 'Wi-Fi', engine: 'pathLoss', sliceHeight: 1.05 });
  assert.equal(missing.getBackendHeatmapSourceByMode({ '5GOutput': source['5GOutput'] }, 'sinr'), null);
  assert.deepEqual(report.build({}, ['Wi-Fi'], false, () => overlay), []);
});

test('latest render serializes one host, skips intermediate requests and rejects late commits', async () => {
  const renderer = new LatestResultRender();
  let finish;
  const committed = [], started = [];
  const first = renderer.render(async current => {
    started.push('old');
    await new Promise(resolve => { finish = resolve; });
    if (current()) committed.push('old');
    return current();
  });
  await Promise.resolve();
  const intermediate = renderer.render(async () => { started.push('intermediate'); return true; });
  const latest = renderer.render(async current => { started.push('latest'); if (current()) committed.push('latest'); return true; });
  finish();
  assert.deepEqual(await Promise.all([first, intermediate, latest]), [false, false, true]);
  assert.deepEqual(started, ['old', 'latest']);
  assert.deepEqual(committed, ['latest']);

  const abandoned = renderer.render(async current => {
    renderer.invalidate();
    assert.equal(current(), false);
    return false;
  });
  assert.equal(await abandoned, false);
});

test('live frame data selects protocol, engine, slice and coverage styling independently of an editor', () => {
  const source = result();
  source.heatmap.rayTracing = {
    radioMap: { sinr: { values: matrix(40)[1], title: 'SINR', unit: 'dB' } },
  };
  const options = { threshold: 'rsrp_minus_90', range: { min: 2, max: 25 } };
  const wifi = new ResultHeatmapData({ protocol: 'Wi-Fi', engine: 'pathLoss', sliceHeight: 3 });
  const frame = wifi.selectFrameData(source, 'sinr', options);
  assert.equal(frame.matrix.z[0][0], 30);
  assert.deepEqual(frame.range, options.range);
  assert.equal(wifi.selectFrameData(source, 'coverage', options).range.max, 1);
  assert.equal(wifi.selectFrameData(source, 'ul_rate', options), null);
  const ray = new ResultHeatmapData({ protocol: 'Wi-Fi', engine: 'rayTracing', sliceHeight: 1.05 });
  assert.equal(ray.selectFrameData(source, 'sinr', options).matrix.z[0][0], 40);
});

test('the frame queue owns cache hits and prevents replaced results from publishing or caching', async () => {
  const queue = new LatestResultRender();
  const frames = new Map();
  const cache = { get: key => frames.get(key), cache: (key, frame) => frames.set(key, frame) };
  const published = [], loads = [];
  let finishOld;
  let result = 'old-result';
  const request = (owner, key, produce) => queue.renderFrame({
    key, cache, isCurrent: () => owner === result,
    hide() {},
    show: (frame, cached) => { published.push([frame, cached]); return true; },
    draw: async () => { loads.push(key); return produce(); },
  });
  const old = request(result, 'old', () => new Promise(resolve => { finishOld = resolve; }));
  await Promise.resolve();
  result = 'current-result';
  const current = request(result, 'new', () => 'latest PNG');
  finishOld('old PNG');
  assert.deepEqual(await Promise.all([old, current]), [false, true]);
  assert.deepEqual([...frames], [['new', 'latest PNG']]);
  assert.equal(await request(result, 'new', () => assert.fail('cached frame was redrawn')), true);
  assert.deepEqual(published, [['latest PNG', false], ['latest PNG', true]]);
  assert.deepEqual(loads, ['old', 'new']);
});

