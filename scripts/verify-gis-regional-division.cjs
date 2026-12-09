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
  assert.deepEqual(regions.map((region) => region.pathLossModel.id), [31, 77, 8]);

  store.removeZone(restored.id);
  regions = serializeGisRegionalDivisions(store.snapshot, options);
  assert.deepEqual(regions.map((region) => region.regionId), [standalone.regionID, legacy.seq]);
  const input = { taskName: 'GIS zone fixture', field: { regionalDivision: regions } };
  assert.deepEqual(buildStoreTaskV2Payload(input).field.regionalDivision, buildSimulationV2Payload(input).field.regionalDivision);
});
