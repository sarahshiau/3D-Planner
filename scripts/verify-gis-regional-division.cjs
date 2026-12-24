const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const [bundle] = buildSync({
  stdin: {
    contents: `
      export { FieldDomainStoreService } from './src/app/services/field-domain-store.service';
      export { serializeGisRegionalDivisions } from './src/app/builders/regional-division-payload.serializer';
      export { validateRegionShape } from './src/app/utils/regional-division-shape.util';
      export { buildStoreTaskV2Payload, buildSimulationV2Payload } from './src/app/builders/store-task-v2.serializer';
    `,
    resolveDir: root,
  },
  absWorkingDir: root,
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, baseUrl: '.' } },
  target: 'es2022',
  platform: 'node',
  format: 'cjs',
  bundle: true,
  write: false,
}).outputFiles;
const bundleModule = { exports: {} };
new Function('module', 'exports', 'require', bundle.text)(bundleModule, bundleModule.exports, require);

const {
  FieldDomainStoreService,
  serializeGisRegionalDivisions,
  validateRegionShape,
  buildStoreTaskV2Payload,
  buildSimulationV2Payload,
} = bundleModule.exports;
const zone = { x: 10, y: 10, length: 8, width: 4, angle: 0 };
const shape = {
  color: '#44aa33',
  vertices: [[6, 8], [14, 8], [10, 12]],
  rotateCenter: [10, 10],
  rotateAngle: 0,
  radius: 0,
};
const options = { fallbackPathLossModelId: 8 };
const paired = (store, row) => store.snapshot.regionalDivisions.find(
  (region) => region.sceneObjectId === String(row.meshId),
);

test('new and historical GIS zones are paired and copied independently', () => {
  const store = new FieldDomainStoreService();
  const snapshots = [];
  const subscription = store.state$.subscribe((state) => snapshots.push(state));
  const created = store.addGisZone({ ...zone, meshId: 1 });
  assert.deepEqual(paired(store, created).vertices, [[6, 8], [14, 8], [14, 12], [6, 12]]);
  const original = store.restoreGisZone({ ...zone, meshId: 2, pathLossModelId: 31 }, shape, 44);
  const copy = store.duplicateGisZone(original, { x: 20, y: 20, meshId: 3 });
  assert.equal(paired(store, original).regionID, 44);
  assert.notEqual(paired(store, copy).regionID, 44);
  assert.equal(paired(store, copy).pathLossModelId, 31);

  store.updateZone(copy.id, { x: 30, y: 40, angle: 90, length: 16, width: 8, pathLossModelId: null });
  assert.deepEqual(paired(store, copy).vertices.map((point) => point.map(Math.round)), [[34, 32], [34, 48], [26, 40]]);
  assert.equal(paired(store, copy).pathLossModelId, null);
  assert.deepEqual(paired(store, original).vertices, shape.vertices);
  store.removeZone(original.id);
  assert.equal(paired(store, original), undefined);
  assert.equal(snapshots.length, 6);
  assert.ok(snapshots.every((state) => state.zones.length === state.regionalDivisions.length));
  subscription.unsubscribe();
});

test('mixed legacy and paired zones send matching regions to both endpoints', () => {
  const store = new FieldDomainStoreService();
  const legacy = store.addZone({ ...zone, meshId: 1, pathLossModelId: -1 });
  const restored = store.restoreGisZone({ ...zone, meshId: 2, pathLossModelId: 31 }, shape, legacy.seq);
  const standalone = store.addRegionalDivision({ ...shape, shapeType: 'polygon', pathLossModelId: 77, visible: true });
  let regions = serializeGisRegionalDivisions(store.snapshot, options);
  assert.equal(new Set(regions.map((region) => region.regionId)).size, 3);
  assert.deepEqual(regions.map((region) => region.pathLossModel.id), [31, 77, -1]);
  assert.deepEqual(regions.map(region => region.shape.id), [1, 1, 0]);

  store.removeZone(restored.id);
  regions = serializeGisRegionalDivisions(store.snapshot, options);
  assert.deepEqual(regions.map((region) => region.regionId), [standalone.regionID, legacy.seq]);
  const input = { taskName: 'GIS zone fixture', field: { regionalDivision: regions } };
  assert.deepEqual(buildStoreTaskV2Payload(input).field.regionalDivision, buildSimulationV2Payload(input).field.regionalDivision);
});

test('regional shape numbers, perimeter order, coordinates, circle radius and rotation follow the compute contract', () => {
  const rectangle = [[0, 0], [6, 0], [6, 4], [0, 4]];
  const triangle = rectangle.slice(0, 3);
  const trapezoid = [[0, 0], [6, 0], [5, 4], [1, 4]];
  for (const [id, points] of [[0, rectangle], [0, trapezoid], [1, triangle], [3, trapezoid]]) {
    for (const vertices of [points, [...points].reverse()]) assert.equal(validateRegionShape(31, { id, vertices }), id);
  }
  const circle = { id: 2, vertices: [[2, 3]], radius: 4, rotateAngle: 10, rotateCenter: [1, 2] };
  assert.equal(validateRegionShape(31, circle), 2);
  for (const [bad, reason] of [
    [{ id: 0, vertices: triangle }, /4 個頂點/],
    [{ id: 0, vertices: [rectangle[0], rectangle[2], rectangle[1], rectangle[3]] }, /交叉/],
    [{ id: 3, vertices: [[0, 0], [6, 0], [1, 1], [0, 4]] }, /向內凹/],
    [{ id: 1, vertices: [[0, 0], [1, 1], [2, 2]] }, /共線/],
    [{ id: 3, vertices: [rectangle[0], rectangle[1], rectangle[2], rectangle[0]] }, /重複/],
    [{ ...circle, radius: 0 }, /半徑/], [{ ...circle, radius: Infinity }, /半徑/],
    [{ ...circle, rotateCenter: undefined }, /旋轉中心/], [{ ...circle, rotateAngle: '10' }, /角度/],
    [{ ...circle, vertices: [] }, /圓心/], [{ ...circle, id: '2' }, /形狀編號/],
    [{ ...circle, id: 9 }, /形狀編號/], [{ ...circle, vertices: [[2, NaN]] }, /座標/],
    [{ ...circle, rotateCenter: { latitude: 24, longitude: 121 } }, /座標系統/],
  ]) assert.throws(() => validateRegionShape(31, bad), reason);
  const draft = { field: { regionalDivision: [{ regionId: 31, shape: { ...circle, id: '2' } }] } };
  assert.throws(() => buildSimulationV2Payload(draft), /形狀編號/);
});

test('a historical circle retains its radius and separate pivot through a move, copy and resize', () => {
  const store = new FieldDomainStoreService();
  const row = store.restoreGisZone({ x: 10, y: 12, width: 8, length: 8, angle: 0, meshId: 3 },
    { ...shape, shapeType: 'circle', vertices: [[10, 12]], radius: 4, rotateCenter: [8, 12] }, 22);
  const copy = store.duplicateGisZone(row, { x: 20, y: 22, meshId: 4 });
  store.updateZone(copy.id, { width: 12 });
  const [original, resized] = serializeGisRegionalDivisions(store.snapshot, options);
  assert.deepEqual(original.shape, { id: 2, verticesRotated: true, vertices: [[10, 12]], radius: 4, rotateAngle: 0, rotateCenter: [8, 12] });
  assert.deepEqual(resized.shape, { id: 2, verticesRotated: true, vertices: [[20, 22]], radius: 6, rotateAngle: 0, rotateCenter: [17, 22] });
});

test('F93 only a missing model uses the field fallback', () => {
  const store = new FieldDomainStoreService();
  store.addZone({ ...zone, meshId: 11, pathLossModelId: null });
  store.addZone({ ...zone, meshId: 12, pathLossModelId: -1 });
  assert.deepEqual(serializeGisRegionalDivisions(store.snapshot, options).map(r=>r.pathLossModel.id),[8,-1]);
});
