const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const [bundle] = buildSync({
  stdin: {
    contents: [
      "export { FieldDomainStoreService } from './src/app/services/field-domain-store.service';",
      "export { fieldRows, findFieldRow, fieldRowForSceneNode } from './src/app/utils/field-scene-identity.util';",
      "export { sceneToFieldPosition, fieldToScenePosition } from './src/app/utils/field-coordinate.util';",
      "export { applyFieldScenePose, readFieldScenePose, fieldScenePosePatch } from './src/app/features/planner/scene/field-scene-pose';",
      "export { GisSceneObjects } from './src/app/features/planner/scene/gis-scene-objects';",
      "export { GisAntennaLabels } from './src/app/features/planner/scene/gis-antenna-labels';",
      "export { createGisReportSceneContext } from './src/app/features/planner/scene/report-scene-capture';",
      "export { GisSceneEditing } from './src/app/features/planner/scene/gis-scene-editing';",
      "export { GisFieldSceneSync } from './src/app/features/planner/scene/gis-field-scene-sync';",
      "export { GisObstacleScene } from './src/app/features/planner/scene/gis-obstacle-scene';",
      "export { GisSceneTaskMeasurements } from './src/app/features/planner/scene/gis-scene-task-measurements';",
      "export { GisSceneSelection } from './src/app/features/planner/scene/gis-scene-selection';",
      "export { GisSceneRuntime } from './src/app/features/planner/scene/gis-scene-runtime';",
      "export { GlbFieldSceneSync, bindGlbOwnerToFieldRow } from './src/app/features/planner/glb/glb-field-scene-sync';",
      "export { GlbObjectInteraction } from './src/app/features/planner/glb/glb-object-interaction';",
      "export { GlbPreview } from './src/app/features/planner/glb/glb-preview';",
      "export { GlbProjectSettings } from './src/app/features/planner/glb/glb-project-settings';",
      "export { NullEngine, Scene, MeshBuilder, FreeCamera, Vector3 } from '@babylonjs/core';",
    ].join('\n'),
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
  FieldDomainStoreService, fieldRows, findFieldRow, fieldRowForSceneNode,
  sceneToFieldPosition, fieldToScenePosition,
  applyFieldScenePose, readFieldScenePose, fieldScenePosePatch,
  GisSceneObjects, GisSceneEditing, GisFieldSceneSync, GisObstacleScene, GisSceneSelection, GisSceneTaskMeasurements,
  GisAntennaLabels, GisSceneRuntime, createGisReportSceneContext,
  GlbFieldSceneSync, GlbObjectInteraction, GlbPreview, GlbProjectSettings, bindGlbOwnerToFieldRow,
  NullEngine, Scene, MeshBuilder, FreeCamera, Vector3,
} = bundleModule.exports;

test('historical AP identifiers survive reload and a copy or edit uses its own parameters', () => {
  const field = new FieldDomainStoreService();
  const saved = { id: 8, txPower: 19, antenna: [{ id: 2, modelId: 74 }] };
  const original = field.addExistingBs({ objectName: 'das_antenna', x: 3, y: 7, z: 2, txPower: 19, restoredAp: saved }, 8);
  const clone = field.duplicateExistingBs(original, { x: 4, y: 8, z: 2, ownerMeshId: 30, objectName: 'das_antenna' });
  assert.equal(original.id, 'das_antenna_008');
  assert.equal(clone.id, 'das_antenna_009');
  assert.equal(clone.restoredAp, undefined);
  field.updateExistingBs(original.id, { txPower: 19 });
  assert.equal(field.snapshot.existingBs[0].restoredAp, saved);
  field.updateExistingBs(original.id, { txPower: 24 });
  assert.equal(field.snapshot.existingBs[0].txPower, 24);
  const updated = field.snapshot.existingBs[0].restoredAp;
  assert.notEqual(updated, saved);
  assert.equal(updated.txPower, 24);
  assert.deepEqual(updated.antenna, saved.antenna);
  assert.equal(saved.txPower, 19);
  assert.equal(original.restoredAp, saved);
});

test('scene presentation projects the hovered label and restores report object visibility', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const origin = { x: 0, z: 0 };
    const floor = MeshBuilder.CreateGround('floor', { width: 20, height: 20 }, scene);
    const camera = new FreeCamera('camera', new Vector3(0, 6, -12), scene);
    camera.setTarget(new Vector3(0, 1, 0));
    const owner = MeshBuilder.CreateBox('station', {}, scene);
    owner.position.y = 1;
    const overlay = MeshBuilder.CreateGround('heatmapDebug', {}, scene);
    const temporary = MeshBuilder.CreateGround('reportHeatmapPlane', {}, scene);
    const objects = new GisSceneObjects();
    objects.register('station_a', 'existingBs', owner, owner);
    const obstacleScene = new GisObstacleScene(new FieldDomainStoreService(), objects, () => ({ scene, floor, origin: () => origin }));
    const labels = new GisAntennaLabels(objects, obstacleScene);
    labels.register(owner);
    labels.register(owner);
    labels.hover(owner.uniqueId);
    scene.render();
    labels.update(scene, [{ id: 'station_a', seq: 9 }]);
    assert.equal(labels.labels.length, 1);
    const [label] = labels.labels;
    assert.equal(label.title, '基站9');
    assert.equal(label.visible, true);
    assert.ok(Number.isFinite(label.screenX) && Number.isFinite(label.screenY));
    assert.match(label.positionText, /Z 1\.00/);
    labels.hover(null);
    labels.update(scene, []);
    assert.equal(label.screenX, null);

    const filters = { showTerminals: true, showAntennas: false, showObstacles: true, showObserveZones: true, showCustomRegions: true };
    objects.applyViewFilters(filters);
    const capture = createGisReportSceneContext({
      scene, floor, objects, width: 20, height: 20, obstacles: [{ startHeight: 1, height: 6 }],
      readFilters: () => filters, liveOverlays: () => [null, overlay],
    });
    assert.equal(capture.maxObstacleTop, 7);
    assert.deepEqual([...capture.excludeLiveMeshes()], [overlay]);
    assert.equal(capture.excludeLiveMeshes().has(temporary), false);
    assert.equal(owner.isEnabled(), false);
    const restore = capture.forceObjectsVisible();
    assert.equal(owner.isEnabled(), true);
    restore();
    assert.equal(owner.isEnabled(), false);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('GIS floor height uses the physical Wi-Fi AP top and still includes other geometry', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const field = new FieldDomainStoreService();
    const objects = new GisSceneObjects();
    const origin = { x: 0, z: 0 };
    const obstacles = new GisObstacleScene(field, objects, () => ({ scene, floor: null, origin: () => origin }));
    const measurements = new GisSceneTaskMeasurements(obstacles, objects, () => ({ scene, floor: null, origin }));
    const floorHeight = () => measurements.read(field.snapshot, { length: 20, width: 20, height: 15 }).floorHeight;
    const group = MeshBuilder.CreateBox('group', { size: 0.01 }, scene);
    const owner = MeshBuilder.CreateBox('AP owner', { size: 0.01 }, scene);
    owner.parent = group;
    owner.position.y = 2;
    const model = MeshBuilder.CreateBox('AP model', { height: 0.6 }, scene);
    model.position.y = 0.3;
    model.parent = owner;
    const ap = field.addExistingBs({ x: 0, y: 0, z: 2, protocol: 'WiFi', ownerMeshId: owner.uniqueId });
    objects.register(ap.id, ap.category, owner, model, 'antenna', 'das_antenna');
    owner.scaling.setAll(10);
    assert.equal(floorHeight(), 2.6);

    const sibling = MeshBuilder.CreateBox('other geometry', { height: 2 }, scene);
    sibling.parent = group;
    sibling.position.y = 5;
    assert.equal(floorHeight(), 6);
    field.updateExistingBs(ap.id, { z: NaN });
    assert.equal(floorHeight(), 6);
    field.updateExistingBs(ap.id, { z: 8 });
    assert.equal(floorHeight(), 8.6);
    field.addExistingBs({ x: 1, y: 1, z: 10, objectName: 'das_antenna' });
    assert.equal(floorHeight(), 10.6);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

test('building panel and scene edits share the same footprint and publish one update', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const field = new FieldDomainStoreService();
  const objects = new GisSceneObjects();
  const origin = { x: 100, z: -20 };
  const obstacles = new GisObstacleScene(field, objects, () => ({ scene, floor: null, origin: () => origin }));
  const editing = new GisSceneEditing(field, objects, obstacles);
  const sync = new GisFieldSceneSync(field, objects, obstacles);
  const outline = [
    { x: 107, z: -16 }, { x: 113, z: -16 }, { x: 113, z: -14 },
    { x: 111, z: -14 }, { x: 111, z: -8 }, { x: 107, z: -8 },
  ];
  const building = obstacles.createPolygonBuilding('concave OSM building', outline, 4, 2);
  building.metadata.type = 'building';
  const row = field.addObstacle({
    shape: 'building', x: 10, y: 8, startHeight: 2, height: 4, length: 6, width: 8,
    meshId: building.uniqueId, ownerMeshId: building.uniqueId,
  });
  objects.register(row.id, row.category, building, building, 'building');
  const neighbor = field.addObstacle({ shape: 'box', x: 34, y: 8, startHeight: 0 });
  let changes = 0;
  const sub = field.state$.subscribe(() => { changes++; });
  try {
    sync.connect(() => ({ scene, origin, activeOwner: null, beforeRemove: () => assert.fail('unrelated removal') }));
    field.updateObstacleGeometry(row.id, { startHeight: 3, height: 6 });
    const limits = building.getBoundingInfo().boundingBox;
    assert.equal(limits.minimumWorld.y, 3);
    assert.equal(limits.maximumWorld.y, 9);
    assert.equal(changes, 2);
    assert.deepEqual(building.metadata.footprintVertices, outline);
    building.position.x += 2;
    building.position.z -= 3;
    building.computeWorldMatrix(true);
    sync.write(() => editing.commitTransform(building, scene, origin, 'position'));
    sync.write(() => editing.commitTransform(building, scene, origin, 'position'));
    assert.equal(changes, 3);
    const moved = field.snapshot.obstacles.find(item => item.id === row.id);
    assert.deepEqual(moved.position, { x: 12, y: 5, z: 3 });
    assert.deepEqual(building.metadata.footprintVertices, outline.map(point => ({ x: point.x + 2, z: point.z - 3 })));
    assert.equal(objects.get(row.id).ownerNode, building);
    assert.equal(field.snapshot.obstacles.find(item => item.id === neighbor.id), neighbor);

    const measurements = new GisSceneTaskMeasurements(obstacles, objects, () => ({ scene, floor: null, origin }));
    const taskScene = measurements.read(field.snapshot, { length: 0, width: 0, height: 15 }, undefined);
    assert.equal(taskScene.floorHeight, 9);
    assert.equal(taskScene.sceneBuildingMeshes.length, 1);
    assert.deepEqual(taskScene.obstacles[0].position, [12, 5, 3]);
    assert.deepEqual(taskScene.obstacles[0].footprintPoints, outline.map(point => ({ x: point.x - 98, z: point.z + 17 })));
  } finally { sub.unsubscribe(); sync.close(); scene.dispose(); engine.dispose(); }
});

test('copying a building from its child publishes one independent field row and shifted footprint', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const store = new FieldDomainStoreService();
  const registry = new GisSceneObjects();
  const building = MeshBuilder.CreateBox('building', { width: 6, height: 4, depth: 8 }, scene);
  building.position.set(110, 4, -12);
  const picked = MeshBuilder.CreateBox('building trim', { size: 1 }, scene);
  picked.parent = building;
  const outline = [{ x: 107, z: -16 }, { x: 113, z: -16 }, { x: 113, z: -8 }, { x: 107, z: -8 }];
  building.metadata = { type: 'building', footprintVertices: outline, footprintSpace: 'scene-world' };
  const source = store.addObstacle({
    shape: 'building', meshId: building.uniqueId, ownerMeshId: building.uniqueId,
    x: 10, y: 8, startHeight: 2, height: 4, length: 6, width: 8,
    metadata: { footprintVertices: outline, footprintSpace: 'scene-world' },
  });
  const neighbor = store.addObstacle({ shape: 'box', x: 30, y: 22, startHeight: 0 });
  registry.register(source.id, 'obstacle', building, building, 'building');
  const obstacles = new GisObstacleScene(store, registry, () => ({ scene, floor: null, origin: () => ({ x: 100, z: -20 }) }));
  const editing = new GisSceneEditing(store, registry, obstacles);
  const changes = [];
  const sub = store.state$.subscribe(value => changes.push(value));
  try {
    const result = editing.duplicate(picked, { scene, origin: { x: 100, z: -20 }, sceneScale: 100, cameraYaw: 0 });
    assert.equal(changes.length, 2, 'one mutation after the initial snapshot');
    assert.notEqual(result.row.id, source.id);
    assert.notEqual(result.owner.uniqueId, building.uniqueId);
    assert.equal(result.row.ownerMeshId, result.owner.uniqueId);
    assert.equal(registry.get(result.row.id).ownerNode, result.owner);
    assert.deepEqual(result.row.position, { x: 14, y: 8, z: 2 });
    const translated = outline.map(point => ({ x: point.x + 4, z: point.z }));
    assert.deepEqual(result.row.metadata.footprintVertices, translated);
    assert.deepEqual(result.owner.metadata.footprintVertices, translated);
    assert.deepEqual(source.metadata.footprintVertices, outline);
    assert.deepEqual(building.metadata.footprintVertices, outline);
    assert.equal(store.snapshot.obstacles.find(row => row.id === neighbor.id), neighbor);
    const released = [];
    assert.equal(editing.remove(result.owner.getChildMeshes(false)[0], scene, owner => released.push(owner)), true);
    assert.deepEqual(released, [result.owner]);
    assert.equal(changes.length, 3, 'one mutation removes the clone');
    assert.equal(registry.has(result.row.id), false);
    assert.equal(result.owner.isDisposed(), true);
    assert.equal(building.isDisposed(), false);
    assert.deepEqual(store.snapshot.obstacles, [source, neighbor]);
  } finally { sub.unsubscribe(); scene.dispose(); engine.dispose(); }
});

test('GIS field projection connects once and skips echo during a scene write', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const field = new FieldDomainStoreService();
  const objects = new GisSceneObjects();
  const owner = MeshBuilder.CreateBox('terminal', {}, scene);
  owner.metadata = { type: 'terminal' };
  const row = field.addUe({ x: 3, y: 5, z: 2, ownerMeshId: owner.uniqueId });
  field.addObstacle({ x: 10, y: 12, startHeight: 0 });
  objects.register(row.id, row.category, owner, owner);
  const origin = { x: 100, z: 200 };
  const obstacles = new GisObstacleScene(field, objects, () => ({ scene, floor: null, origin: () => origin }));
  const sync = new GisFieldSceneSync(field, objects, obstacles);
  let projections = 0;
  const context = {
    scene, origin, activeOwner: null,
    beforeRemove: () => assert.fail('no object was removed'),
  };
  try {
    const current = () => { projections++; return context; };
    sync.connect(current);
    sync.connect(current);
    assert.deepEqual(owner.getAbsolutePosition().asArray(), [103, 2, 205]);
    assert.equal(projections, 1);
    field.updateRadioPose(row, { x: 6 });
    assert.deepEqual(owner.getAbsolutePosition().asArray(), [106, 2, 205]);
    assert.equal(projections, 2);
    owner.setAbsolutePosition(new Vector3(109, 2, 205));
    sync.write(() => field.updateRadioPose(field.snapshot.ueList[0], { x: 8 }));
    assert.equal(field.snapshot.ueList[0].x, 8);
    assert.deepEqual(owner.getAbsolutePosition().asArray(), [109, 2, 205], 'the synchronous field emission is not projected back to the scene');
    sync.close();
    field.updateRadioPose(field.snapshot.ueList[0], { x: 9 });
    assert.equal(projections, 3);
  } finally { sync.close(); scene.dispose(); engine.dispose(); }
});

test('GLB field synchronization owns projection, commits and deletion without a page', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const field = new FieldDomainStoreService();
  const runtime = { scene };
  const disposed = [];
  const interaction = new GlbObjectInteraction(runtime, {
    canvas: () => assert.fail('projection should not use the canvas'),
    commit: () => assert.fail('projection should not emit a gesture'),
    isCylinder: () => false,
  });
  const sync = new GlbFieldSceneSync(runtime, field, interaction, owner => disposed.push(owner));
  const owner = MeshBuilder.CreateBox('terminal', {}, scene);
  const child = MeshBuilder.CreateBox('phone model', {}, scene);
  child.parent = owner;
  owner.metadata = { glbmapEditable: true, glbmapOwnerId: owner.uniqueId };
  const row = field.addUe({ x: 3, y: 5, z: 2, ownerMeshId: owner.uniqueId, meshId: child.uniqueId });
  bindGlbOwnerToFieldRow(owner, row);
  const neighbor = field.addUe({ x: 40, y: 50, z: 3 });
  const writes = [];
  const observer = field.state$.subscribe(state => writes.push(state));
  let projections = 0;
  const isEditing = () => { projections++; return true; };
  try {
    sync.connect(isEditing);
    sync.connect(isEditing);
    assert.equal(sync.findSceneOwnerByRowId(row.id), owner);
    assert.equal(interaction.resolveOwner(child), owner);
    field.updateRadioPose(row, { x: 6, y: 8, z: 4 });
    assert.deepEqual(owner.getAbsolutePosition().asArray(), [6, 4, 8]);
    assert.equal(projections, 3, 'two initial reads followed by one live projection');

    owner.setAbsolutePosition(new Vector3(9, 5, 10));
    sync.commitOwner(owner);
    sync.commitOwner(owner);
    assert.equal(writes.length, 3, 'initial state, panel update, and one scene write');
    assert.deepEqual(field.snapshot.ueList.map(item => [item.id, item.x, item.y, item.z]),
      [[row.id, 9, 10, 5], [neighbor.id, 40, 50, 3]]);

    sync.deleteOwner(child);
    sync.deleteOwner(child);
    assert.deepEqual(disposed, [owner]);
    assert.deepEqual(field.snapshot.ueList, [neighbor]);
    assert.equal(writes.length, 4);
    assert.ok(owner.isDisposed() && child.isDisposed());
    sync.close();
    field.updateRadioPose(neighbor, { x: 41 });
    assert.equal(projections, 5, 'closed projection stopped observing the field');
  } finally { observer.unsubscribe(); sync.close(); scene.dispose(); engine.dispose(); }
});

test('GLB project settings select model bounds or declared dimensions without a scene', () => {
  const native = new GlbProjectSettings();
  native.applyNativeSize({ x: 81.125, y: 9.5, z: 35.215 });
  assert.deepEqual(native.defaultFieldSize, { length: 81.13, width: 35.22, height: 9.5 });
  assert.deepEqual([native.state.length, native.state.width, native.state.height], [81.13, 35.22, 9.5]);
  assert.equal(native.placementScale, 1);

  const project = new GlbProjectSettings();
  project.applyDraft({
    projectName: ' Draft GLB ', networkType: '5G + Wi-Fi', band: ' n78 ', wifiBand: ' 5GHz ',
    fieldSize: { length: 25, width: 20, height: 5 },
  });
  project.applyNativeSize({ x: 50, y: 4, z: 30 });
  assert.deepEqual(project.defaultFieldSize, { length: 25, width: 20, height: 5 });
  assert.deepEqual(
    [project.state.projectName, project.state.networkType, project.state.band, project.state.wifiBand],
    ['Draft GLB', '5G+WiFi', 'n78', '5GHz'],
  );
  assert.equal(project.placementScale, 2);
  project.state.length = 30;
  assert.equal(project.placementScale, 2, 'editing the form keeps the current model scale');
  assert.equal(project.defaultFieldSize.length, 25);
  assert.equal(project.resolveDefaultPathLossModelId({ pathLossModelId: 24 }), 24);
  assert.equal(project.resolveDefaultPathLossModelId({}), 12);
});

test('GLB preview reads and publishes only the active project without a page', async () => {
  const preview = new GlbPreview();
  const field = new FieldDomainStoreService();
  const settings = new GlbProjectSettings();
  settings.applyNativeSize({ x: 40, y: 5, z: 20 });
  assert.equal(preview.hasBaseStation(field.snapshot), false);
  field.addCandidateBs({ x: 6, y: 4, z: 2 });
  assert.equal(preview.hasBaseStation(field.snapshot), true);
  for (let index = 0; index < 20; index++) field.addUe({ x: index + 1, y: 2, z: 1.2 });

  const unexpectedRead = () => assert.fail('a retired preview must not read or publish');
  const abandoned = new GlbPreview();
  const oldModel = abandoned.run(() => false, unexpectedRead, unexpectedRead);
  const retired = preview.run(() => true, unexpectedRead, unexpectedRead);
  const results = [];
  let reads = 0;
  const active = preview.run(
    () => true,
    () => {
      reads++;
      return { state: field.snapshot, settings: settings.state, sliceHeight: 1.75 };
    },
    (result) => results.push(result),
  );
  await Promise.all([oldModel, retired, active]);
  assert.equal(reads, 1);
  assert.equal(results.length, 1);
  const [result] = results;
  assert.deepEqual(result.meta.siteSizeM, { length: 40, width: 20, height: 5 });
  assert.equal(result.meta.sliceHeightM, 1.75);
  assert.deepEqual(result.meta.goal, {
    title: 'GLB 匯入場域結果預覽', resultCoveragePct: 94.5, thresholdCoveragePct: 95, passed: false,
  });
  assert.deepEqual(result.analysis.ueAnalysis, { totalUe: 20, coveredUe: 19, coveragePct: 95, avgThroughputMbps: 95.4 });
  assert.equal(result.bsSubmission.installableCount, 1);
});

test('GIS placement registers field positions and mesh identities for obstacles and regions', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const field = new FieldDomainStoreService();
  const objects = new GisSceneObjects();
  const placement = { scene, origin: { x: 100, z: 200 }, point: new Vector3(102, 3, 207), surface: 'building' };
  const obstacles = new GisObstacleScene(field, objects, () => ({ scene, floor: null, origin: () => placement.origin }));
  const editing = new GisSceneEditing(field, objects, obstacles);
  try {
    const obstacle = editing.placePrimitive('box', placement, 2);
    assert.deepEqual(obstacle.row.position, { x: 2, y: 7, z: 3 });
    assert.equal(obstacle.owner.metadata.placedOn, 'building');
    assert.equal(objects.get(obstacle.row.id).ownerNode, obstacle.owner);
    assert.equal(obstacle.row.height, 20);
    assert.equal(obstacle.owner.material.diffuseColor.toHexString().toLowerCase(), '#73805c');
    for (const [mode, category] of [['observeZone', 'observe'], ['customZone', 'zone']]) {
      const region = editing.placeRegion(mode, placement);
      assert.equal(region.row.category, category);
      assert.equal(region.row.meshId, region.owner.uniqueId);
      assert.equal(objects.get(region.row.id).ownerNode, region.owner);
      assert.equal(region.owner.metadata.type, mode);
    }
  } finally { scene.dispose(); engine.dispose(); }
});

test('GIS selection tracks the owner of a child and releases its own scene resources', () => {
  const engine = new NullEngine({ stencil: true });
  const scene = new Scene(engine);
  const floor = MeshBuilder.CreateGround('ground', { width: 10, height: 10 }, scene);
  const owner = MeshBuilder.CreateBox('owner', {}, scene);
  const child = MeshBuilder.CreateBox('child', {}, scene);
  const neighbor = MeshBuilder.CreateBox('neighbor', {}, scene);
  child.parent = owner;
  const registry = new GisSceneObjects();
  const field = new FieldDomainStoreService();
  const origin = () => ({ x: 0, z: 0 });
  const obstacles = new GisObstacleScene(field, registry, () => ({ scene, floor, origin }));
  const runtime = new GisSceneRuntime();
  registry.register('owner-row', 'obstacle', owner, owner);
  const selection = new GisSceneSelection({
    scene: () => scene, floor: () => floor, heatmap: () => null,
    registeredOwner: node => registry.resolveOwner(scene, node),
  }, {
    runtime: () => runtime, canEdit: () => true, origin,
    objects: registry, obstacles, editing: new GisSceneEditing(field, registry, obstacles),
    fieldSync: new GisFieldSceneSync(field, registry, obstacles),
    clearPanelSelection: () => {}, clearAntennaHover: () => {},
  });
  try {
    assert.equal(selection.resolveOwner(floor), null);
    assert.equal(selection.resolveOwner(child), owner);
    selection.pin(child);
    selection.hover(neighbor);
    assert.equal(selection.pinnedId, owner.uniqueId);
    assert.equal(selection.hoveredId, neighbor.uniqueId);
    assert.equal(scene.effectLayers.length, 1);
    selection.forget(owner);
    assert.equal(selection.pinnedId, null);
    assert.equal(selection.hoveredId, neighbor.uniqueId);
    selection.dispose();
    assert.equal(scene.effectLayers.length, 0);
    assert.ok(!owner.isDisposed() && !neighbor.isDisposed());
    owner.metadata.type = 'obstacle';
    neighbor.metadata = { type: 'terminal' };
    scene.activeCamera = new FreeCamera('camera', Vector3.Zero(), scene);
    scene.multiPickWithRay = () => [{ pickedMesh: child, distance: 1 }, { pickedMesh: neighbor, distance: 2 }];
    assert.equal(selection.pickOwner(), neighbor);
  } finally { selection.dispose(); scene.dispose(); engine.dispose(); }
});

test('a GIS radio pose update keeps the target RIS coordinate pair consistent in one write', () => {
  const store = new FieldDomainStoreService();
  const target = store.addIntelligentPanel({ x: 5, y: 6, z: 7, position: { x: 5, y: 6, z: 7 } });
  const neighbor = store.addIntelligentPanel({ x: 11, y: 12, z: 13, position: { x: 11, y: 12, z: 13 } });
  let writes = 0;
  const sub = store.state$.subscribe(() => { writes += 1; });
  try {
    store.updateRadioPose(target, { x: 8 });
    const changed = store.snapshot.intelligentPanels.find(row => row.id === target.id);
    assert.deepEqual([changed.x, changed.y, changed.z], [8, 6, 7]);
    assert.deepEqual(changed.position, { x: 8, y: 6, z: 7 });
    assert.equal(store.snapshot.intelligentPanels.find(row => row.id === neighbor.id), neighbor);
    store.updateRadioPose(changed, { x: 8 });
    assert.equal(writes, 2);
  } finally { sub.unsubscribe(); }
});

test('registry binds detached hierarchies, updates historical IDs and deletes only the owned hierarchy', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const registry = new GisSceneObjects();
    const owner = MeshBuilder.CreateBox('owner', {}, scene);
    const root = MeshBuilder.CreateBox('root', {}, scene);
    const child = MeshBuilder.CreateBox('child', {}, scene);
    const other = MeshBuilder.CreateBox('neighbor', {}, scene);
    child.parent = root;
    registry.register('new', 'obstacle', owner, root);
    registry.register('neighbor', 'obstacle', other, other);
    child.metadata.fieldRowId = 'neighbor';
    assert.equal(registry.resolveOwner(scene, child), owner);
    registry.rename('new', 'historical-22');
    assert.equal(child.metadata.fieldRowId, 'historical-22');
    assert.equal(registry.has('new'), false);
    const copy = registry.clone(owner, 5, 0);
    assert.notEqual(copy.uniqueId, owner.uniqueId);
    assert.deepEqual(copy.getAbsolutePosition().asArray(), [5, 0, 0]);
    assert.equal(copy.getChildMeshes(false).length, 2);
    const entry = registry.take('historical-22');
    registry.remove(entry.ownerNode, entry.rootMesh);
    assert.ok(owner.isDisposed() && root.isDisposed() && child.isDisposed());
    assert.ok(!other.isDisposed() && !copy.isDisposed());
  } finally { scene.dispose(); engine.dispose(); }
});

test('scene rows reserve unique IDs and resolve the physical mesh before legacy metadata', () => {
  const store = new FieldDomainStoreService();
  const additions = [
    'addObstacle', 'addExistingBs', 'addIntelligentPanel', 'addCandidateBs',
    'addCandidateRis', 'addUe', 'addZone', 'addObserve',
  ];
  const rows = additions.map((method, i) => store[method]({
    x: 12, y: 34, z: 5, length: 2, width: 4, height: 3,
    ownerMeshId: 100 + i, meshId: 200 + i, objectName: 'shared_tag',
  }));
  assert.equal(new Set(rows.map((row) => row.id)).size, additions.length);
  assert.equal([...fieldRows(store.snapshot)].length, additions.length);
  const legacy = store.addObstacle({ objectName: 'legacy' });

  for (const row of rows) {
    assert.equal(findFieldRow(store.snapshot, row.id, row.category).id, row.id);
    assert.equal(fieldRowForSceneNode(store.snapshot, row.ownerMeshId, legacy.id).id, row.id);
    assert.equal(fieldRowForSceneNode(store.snapshot, row.meshId, legacy.id).id, row.id);
  }
  assert.equal(fieldRowForSceneNode(store.snapshot, 999, legacy.id).id, legacy.id);
  assert.equal(fieldRowForSceneNode(store.snapshot, 999, rows[0].id), undefined);

  store.removeFieldRow(rows[1]);
  assert.deepEqual([...fieldRows(store.snapshot)].map(row => row.id).sort(),
    [...rows.filter(row => row !== rows[1]), legacy].map(row => row.id).sort());
});

test('restoring historical obstacle IDs preserves active rows and advances their sequence', () => {
  const store = new FieldDomainStoreService();
  const obstacle = store.addObstacle({ objectName: 'box', meshId: 11 });
  const existingBs = store.addExistingBs({ objectName: 'box', meshId: 12 });
  const restored = store.restoreObstacle({ ...obstacle, id: 'legacy_wall_1000' }, obstacle.id);
  assert.equal(restored.id, 'legacy_wall_1000');
  assert.equal(findFieldRow(store.snapshot, obstacle.id), undefined);
  assert.equal(fieldRowForSceneNode(store.snapshot, 11).id, restored.id);
  assert.equal(store.addObstacle({ objectName: 'legacy_wall' }).id, 'legacy_wall_1001');

  const conflicting = store.restoreObstacle({ ...obstacle, id: existingBs.id, meshId: 13 });
  assert.notEqual(conflicting.id, existingBs.id);
  assert.equal(findFieldRow(store.snapshot, existingBs.id).category, 'existingBs');
  assert.equal(fieldRowForSceneNode(store.snapshot, 13).id, conflicting.id);

  const anotherProject = new FieldDomainStoreService();
  assert.equal([...fieldRows(anotherProject.snapshot)].length, 0);
  assert.equal(anotherProject.addObstacle({ objectName: 'legacy_wall' }).id, 'legacy_wall_001');
});

test('Babylon and field coordinates round-trip with an offset origin and nonzero height', () => {
  const world = { x: -176, y: 3, z: 411 };
  const origin = { x: -200, z: 300 };
  const field = sceneToFieldPosition(world, origin);
  assert.deepEqual(field, { x: 24, y: 111, z: 3 });
  assert.deepEqual(fieldToScenePosition(field, origin), world);
  assert.deepEqual(fieldToScenePosition(sceneToFieldPosition(world)), world);
});

test('a GIS terminal round-trips world position under a parent without echoing a field edit', async () => {
  const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine.js');
  const { Scene } = await import('@babylonjs/core/scene.js');
  const { TransformNode } = await import('@babylonjs/core/Meshes/transformNode.js');
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const origin = { x: -200, z: 300 };
    const store = new FieldDomainStoreService();
    const parent = new TransformNode('parent', scene);
    parent.position.set(10, 4, 5);
    parent.rotation.y = Math.PI / 2;
    const owner = new TransformNode('terminal', scene);
    owner.parent = parent;
    const row = store.addUe({ x: 24, y: 111, z: 3, ownerMeshId: owner.uniqueId });
    const before = store.snapshot;
    applyFieldScenePose(owner, row, origin);
    assert.deepEqual(owner.getAbsolutePosition().asArray(), [-176, 3, 411]);
    assert.deepEqual(readFieldScenePose(owner, origin), { x: 24, y: 111, z: 3, angle: 0 });
    assert.equal(fieldScenePosePatch(row, owner, origin), null);
    assert.equal(store.snapshot, before);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});

