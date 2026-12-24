const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { of, NEVER } = require('rxjs');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const [bundle] = buildSync({
  stdin: {
    contents: [
      "import '@angular/compiler';",
      "export { OsmBuildingParser } from './src/app/utils/osm-building.util';",
      "export { polygonXZAreaAbs } from './src/app/utils/polygon-clip.util';",
      "export { MapGeneratorService } from './src/app/services/map-generator.service';",
      "export { MapPreviewLoad } from './src/app/services/map-preview-load';",
      "export { GisStageModels } from './src/app/features/planner/scene/gis-stage-models';",
      "export { GisSceneRuntime } from './src/app/features/planner/scene/gis-scene-runtime';",
      "export { GisProjectOpen } from './src/app/features/planner/project/gis-project-open';",
      "export { readGisHistoryListLaunch, readGisHistoryFallback, readGisHistoryEntities } from './src/app/features/planner/project/gis-project-history';",
      "export { restoreGisHistoryScene } from './src/app/features/planner/scene/gis-history-scene';",
      "export { FieldDomainStoreService } from './src/app/services/field-domain-store.service';",
      "export { GisFieldSceneSync } from './src/app/features/planner/scene/gis-field-scene-sync';",
      "export { GisObstacleScene } from './src/app/features/planner/scene/gis-obstacle-scene';",
      "export { GisRadioScenePlacement } from './src/app/features/planner/scene/gis-radio-scene-placement';",
      "export { GisSceneEditing } from './src/app/features/planner/scene/gis-scene-editing';",
      "export { GisSceneObjects } from './src/app/features/planner/scene/gis-scene-objects';",
      "export { prepareGisCommittedMap } from './src/app/features/planner/scene/gis-committed-map';",
      "export { MapCoordinateService } from './src/app/services/map-coordinate.service';",
      "export { GlbSceneExportService } from './src/app/services/glb-scene-export.service';",
      "export { prepareSceneMaterialsForGlbExport } from './src/app/utils/glb-export-material.util';",
      "export { NullEngine, Scene, SceneLoader, MeshBuilder, StandardMaterial, PBRMaterial, Texture, VertexBuffer } from '@babylonjs/core';",
    ].join('\n'), resolveDir: root,
  },
  absWorkingDir: root, tsconfigRaw: { compilerOptions: { experimentalDecorators: true, baseUrl: '.' } },
  external: ['rxjs', 'rxjs/operators'], target: 'es2022', platform: 'node', format: 'cjs',
  bundle: true, write: false,
}).outputFiles;
const moduleValue = { exports: {} };
new Function('module','exports','require',bundle.text)(moduleValue,moduleValue.exports,require);
const { OsmBuildingParser, polygonXZAreaAbs, MapGeneratorService, MapPreviewLoad, GisStageModels, GisSceneRuntime, GisProjectOpen, SceneLoader,
  MapCoordinateService, GlbSceneExportService, prepareSceneMaterialsForGlbExport,
  readGisHistoryListLaunch, readGisHistoryFallback, readGisHistoryEntities, restoreGisHistoryScene,
  FieldDomainStoreService, GisFieldSceneSync, GisObstacleScene, GisRadioScenePlacement, GisSceneEditing, GisSceneObjects, prepareGisCommittedMap,
  NullEngine, Scene, MeshBuilder, StandardMaterial, PBRMaterial, Texture, VertexBuffer } = moduleValue.exports;
const bbox = { south: 0, west: 0, north: 10, east: 10 };
const way = (id, points, tags={}) => ({
  type:'way', id, tags:{building:'yes',...tags}, geometry:points.map(([lon,lat])=>({lat,lon})),
});

test('history list and GIS fallback share map rules and preserve their legacy defaults', () => {
  const gpsBounds = { latitudeMin: 24.7735, latitudeMax: 24.774, longitudeMin: 121.0438, longitudeMax: 121.0443 };
  const row = { taskId: 'list-id', taskName: 'Wi-Fi history' };
  for (const [protocol, networkType, band, wifiBand] of [
    ['5G', '5G', 'n79', ''], ['Wi-Fi', 'WiFi', '', '5GHz'], ['5G + Wi-Fi', '5G+WiFi', 'n79', '5GHz'],
  ]) {
    const detail = {
      metadata: { taskId: 'detail-id', taskName: 'Saved', sessionId: 'history-session' },
      input: { map: { protocol, gpsBounds, length: 91, width: 37, resolution: 2, height: [{ sliceHeight: ['3', 1.05, 0, -2, 5, 9] }] },
        bsList: { defaultBs: [{ params: { band: 'n79' } }] }, apList: { defaultAp: [{ params: { band: '5GHz' } }] } },
    };
    const list = readGisHistoryListLaunch(detail, row);
    const fallback = readGisHistoryFallback(detail);
    assert.equal(list.history.taskId, 'detail-id');
    assert.equal(list.meta.networkType, networkType);
    assert.deepEqual([list.meta.band, list.meta.wifiBand], [band, wifiBand]);
    for (const launch of [list, fallback]) {
      assert.equal(launch.meta.networkType, networkType);
      assert.deepEqual(launch.meta.fieldSize, { length: 91, width: 37, height: 3.5 });
      assert.equal(launch.meta.heatmapGrid, '2x2');
      assert.deepEqual(launch.meta.cutHeights, ['3', '1.05', '5']);
      assert.deepEqual(launch.committed.bbox, { south: 24.7735, west: 121.0438, north: 24.774, east: 121.0443 });
    }
  }
  const missing = { input: { map: { gpsBounds, height: [{ sliceHeight: [] }] }, field: { threshold: { rsrp: -88 } } } };
  const list = readGisHistoryListLaunch(missing, row);
  const fallback = readGisHistoryFallback(missing);
  assert.equal(list.history.taskId, 'list-id');
  assert.equal(list.meta.networkType, 'WiFi');
  assert.deepEqual(list.meta.cutHeights, []);
  assert.equal(fallback.meta.networkType, '5G');
  const legacy = { input: { ...missing.input, mapProtocol: '5G + Wi-Fi' } };
  assert.equal(readGisHistoryListLaunch(legacy, row).meta.networkType, '5G+WiFi');
  assert.equal(readGisHistoryFallback(legacy).meta.networkType, '5G+WiFi');
  assert.deepEqual(fallback.meta.cutHeights, ['1.05']);
  assert.equal(fallback.meta.rsrpThreshold, -88);
  assert.equal(readGisHistoryListLaunch({ input: { map: {} } }, row).committed, null);
  assert.equal(readGisHistoryFallback({ input: { map: {} } }).committed, null);
  const fields = readGisHistoryEntities({ bsList: { candidateBs: { position: [{ coordinate: [1, 2, 3] }] } },
    risList: { candidateRis: [{ position: [4, 5, 6] }] }, field: { subfieldList: null } });
  assert.deepEqual(fields.candidateBs, [{ coordinate: [1, 2, 3] }]);
  assert.deepEqual(fields.candidateRis, [{ position: [4, 5, 6] }]);
  assert.deepEqual(fields.subfieldList, []);
});

test('history restores current and legacy APs with their settings even for a pure 5G map', () => {
  const cellular = { protocol: '5G', position: [3, 4, 2] };
  const legacyAp = { protocol: 'WiFi', position: [9, 8, 3] };
  const ap = { protocol: 'Wi-Fi', position: [6, 7, 3] };
  const input = { map: { protocol: '5G' }, bsList: { defaultBs: [cellular, legacyAp] }, apList: { defaultAp: [ap] } };
  const restored = readGisHistoryEntities(input);
  assert.deepEqual(restored.defaultBs, [cellular]);
  assert.deepEqual(restored.defaultAp, [ap, legacyAp]);
});

test('an aborted history restore does not apply scene or field changes after a model arrives', async () => {
  const controller = new AbortController();
  let finishModel;
  const restore = restoreGisHistoryScene(readGisHistoryEntities({ apList: { defaultAp: [{ position: [8, 9, 2] }] } }), {
    models: { ensure: model => {
      assert.equal(model, 'das');
      return new Promise(resolve => { finishModel = resolve; });
    } },
    sync: { setPaused: () => assert.fail('abandoned restore attempted to change field synchronization') },
    radio: { placeWifiAccessPoint: () => assert.fail('abandoned restore attempted to add a mesh') },
  }, controller.signal);
  controller.abort();
  finishModel();
  await assert.rejects(restore, { name: 'AbortError' });
});

test('F89 history rotates raw 2D vertices once and leaves final or legacy 3D outlines untouched', async () => {
  const before = [[80, 40], [120, 40], [120, 60], [80, 60]];
  const after = [[87.6795, 31.3397], [122.3205, 51.3397], [112.3205, 68.6603], [77.6795, 48.6603]];
  for (const flag of [false, true, undefined]) {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const field = new FieldDomainStoreService();
    const objects = new GisSceneObjects();
    const origin = { x: 0, z: 0 };
    const location = { scene, floor: null, origin };
    const obstacles = new GisObstacleScene(field, objects, () => ({ ...location, origin: () => origin }));
    const sync = new GisFieldSceneSync(field, objects, obstacles);
    const shape = { id: 0, rotateCenter: [100, 50], rotateAngle: 30, radius: 0,
      verticesRotated: flag, vertices: flag === false ? before : after };
    try {
      const entities = readGisHistoryEntities({ field: {
        regionalDivision: [{ regionId: 2, shape }], subfieldList: [{ subfieldId: 7, shape }],
      } });
      await restoreGisHistoryScene(entities, { location, field, objects, obstacles, sync }, new AbortController().signal);
      for (const row of [field.snapshot.regionalDivisions[0], field.snapshot.subfields[0]]) {
        assert.deepEqual(row.vertices.map(v => v.map(n => +n.toFixed(4))), after);
        assert.equal(row.rotateAngle, 30);
        assert.deepEqual(row.rotateCenter, [100, 50]);
      }
    } finally { sync.close(); scene.dispose(); engine.dispose(); }
  }
});

test('historical obstacles and candidate markers use the same scene placement and registry as editing', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const field = new FieldDomainStoreService();
  const objects = new GisSceneObjects();
  const origin = { x: 100, z: -20 };
  const location = { scene, floor: null, origin };
  const obstacles = new GisObstacleScene(field, objects, () => ({ ...location, origin: () => origin }));
  const editing = new GisSceneEditing(field, objects, obstacles);
  const sync = new GisFieldSceneSync(field, objects, obstacles);
  const radio = new GisRadioScenePlacement(field, objects);
  const outline = [
    { x: 7, z: 4 }, { x: 13, z: 4 }, { x: 13, z: 6 },
    { x: 11, z: 6 }, { x: 11, z: 12 }, { x: 7, z: 12 },
  ];
  const entities = readGisHistoryEntities({
    obstacleList: [
      { name: 'historic-building', shape: 4, position: [10, 8, 2], obstHeight: 4,
        obstWidth: 6, obstLength: 8, footprintPoints: outline },
      { name: 'historic-box', shape: 0, position: [21, 12, 1], obstHeight: 3, obstWidth: 7, obstLength: 8 },
    ],
    risList: { candidateRis: [{ position: [15, 18, 1], risID: 20, profileID: 22 }] },
  });
  try {
    const context = { location, field, objects, obstacles, radio, editing, sync, models: null,
      gpsAnchor: null, band: 'n78', wifiBand: '5GHz',
      getAntenna: () => assert.fail('no existing radios'), getDefaultRis: () => assert.fail('no existing RIS'),
      antennaPlaced: () => assert.fail('no antenna placed') };
    assert.equal(await restoreGisHistoryScene(entities, context, new AbortController().signal), true);
    sync.project(field.snapshot, { ...location, activeOwner: null, beforeRemove: () => assert.fail('unexpected removal') });
    const building = objects.get('historic-building').ownerNode;
    assert.equal(building.getBoundingInfo().boundingBox.minimumWorld.y, 2);
    assert.equal(building.getBoundingInfo().boundingBox.maximumWorld.y, 6);
    assert.deepEqual(building.metadata.footprintVertices, outline.map(point => ({ x: point.x + 100, z: point.z - 20 })));
    assert.equal(editing.rowFor(objects.get('historic-box').ownerNode).id, 'historic-box');
    const candidate = field.snapshot.candidateRis[0];
    assert.equal(candidate.risId, 20);
    assert.equal(candidate.profileId, 22);
    assert.deepEqual([candidate.x, candidate.y, candidate.z], [15, 18, 1]);
    assert.equal(objects.get(candidate.id).ownerNode.metadata.type, 'ris_placeable');
  } finally { sync.close(); scene.dispose(); engine.dispose(); }
});

test('committed map buildings register their original mesh once before capture', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const field = new FieldDomainStoreService();
  const objects = new GisSceneObjects();
  const root = MeshBuilder.CreateBox('committed-buildings', {}, scene);
  const ground = MeshBuilder.CreateGround('committed-ground', { width: 60, height: 60 }, scene);
  ground.isPickable = false;
  root.isVisible = false;
  const origin = { x: 100, z: -20 };
  const obstacles = new GisObstacleScene(field, objects, () => ({ scene, floor: null, buildingsRoot: root, origin: () => origin }));
  const sync = new GisFieldSceneSync(field, objects, obstacles);
  const building = obstacles.createPolygonBuilding('building_way/88',
    [{ x: 107, z: -16 }, { x: 113, z: -16 }, { x: 113, z: -8 }, { x: 107, z: -8 }], 5, 2);
  Object.assign(building.metadata, { type: 'osm_building', osmId: 'way/88', baseHeightM: 5 });
  building.isPickable = false;
  try {
    prepareGisCommittedMap({ ground, buildingsRoot: root });
    assert.equal(ground.isPickable, true);
    assert.equal(ground.metadata.stageBase, 'committed');
    assert.equal(building.isPickable, true);
    assert.equal(building.metadata.type, 'building');
    assert.equal(building.metadata.originalType, 'osm_building');
    assert.equal(building.metadata.attenuationDB, 0);
    sync.registerMapBuildings();
    const [row] = field.snapshot.obstacles;
    assert.equal(row.metadata.osmId, 'way/88');
    assert.deepEqual([row.x, row.y, row.startHeight, row.height], [10, 8, 2, 5]);
    assert.equal(objects.get(row.id).ownerNode, building);
    sync.registerMapBuildings();
    assert.deepEqual(field.snapshot.obstacles, [row]);
  } finally { sync.close(); scene.dispose(); engine.dispose(); }
});

test('GIS opens a captured launch once and releases only the assets belonging to a superseded attempt', async () => {
  const project = new GisProjectOpen();
  const draft = { meta: { projectName: 'First' }, committed: { bbox: { ...bbox } }, history: null };
  const launch = project.getLaunch(() => draft, 'session-a');
  draft.meta.projectName = 'Second';
  draft.committed.bbox.west = 12;
  assert.strictEqual(project.getLaunch(() => assert.fail('retry read a different draft'), 'session-b'), launch);
  assert.equal(launch.meta.projectName, 'First');
  assert.deepEqual(launch.committed.bbox, bbox);
  assert.equal(launch.sessionId, 'session-a');

  const released = [];
  const mounted = [];
  const ready = [];
  let loadPrevious;
  let previousSignal;
  const pipeline = label => ({
    isSceneCurrent: () => true,
    reset() {},
    release: assets => released.push(assets.label),
    mount: async assets => { mounted.push(assets.label); },
    ready: () => ready.push(label),
    failed: error => assert.fail(String(error)),
  });
  const previous = project.open({ ...pipeline('previous'), load: signal => {
    previousSignal = signal;
    return new Promise(resolve => { loadPrevious = resolve; });
  } });
  const current = { ground: {}, label: 'current' };
  await project.open({ ...pipeline('current'), load: async () => current });
  loadPrevious({ ground: {}, label: 'previous' });
  await previous;
  assert.ok(previousSignal.aborted);
  assert.deepEqual(mounted, ['current']);
  assert.deepEqual(ready, ['current']);
  assert.deepEqual(released, ['previous']);
  assert.strictEqual(project.assets, current);
  project.cancel();
  assert.deepEqual(released, ['previous', 'current']);
});

test('the stage shares template loads and releases active and late model containers', async () => {
  const requests = [];
  const disposed = [];
  const original = SceneLoader.LoadAssetContainerAsync;
  SceneLoader.LoadAssetContainerAsync = () => new Promise(resolve => requests.push(resolve));
  const scene = { isDisposed: false };
  const old = new GisStageModels(scene);
  const current = new GisStageModels(scene);
  try {
    const first = old.ensure('das');
    assert.equal(first, old.ensure('das'));
    old.dispose();
    const second = current.ensure('das');
    assert.equal(requests.length, 2);
    const container = { dispose: () => disposed.push('current') };
    requests[0]({ dispose: () => disposed.push('late') });
    await first;
    assert.equal(old.container('das'), null);
    requests[1](container);
    await second;
    assert.equal(current.container('das'), container);
    current.dispose();
    assert.deepEqual(disposed, ['late', 'current']);
  } finally {
    SceneLoader.LoadAssetContainerAsync = original;
    old.dispose();
    current.dispose();
  }
});

test('a GIS route mounts once and releases resize, pointer, frame, scene and engine work together', () => {
  const frames = new Map();
  let nextFrame = 0;
  const window = Object.assign(new EventTarget(), {
    requestAnimationFrame(callback) { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame(frame) { frames.delete(frame); },
  });
  const canvas = { ownerDocument: { defaultView: window }, clientWidth: 400, clientHeight: 200 };
  const host = { clientWidth: 400, clientHeight: 200 };
  const events = { models: 0, rays: 0, labels: 0, pointer: 0, resize: 0, disposed: 0 };
  const lifecycle = [];
  const existingBs = [{ id: 'station' }];
  const engine = new NullEngine();
  engine.resize = () => { events.resize++; };
  engine.onDisposeObservable.add(() => { events.disposed++; lifecycle.push('engine'); });
  const runtime = new GisSceneRuntime(() => engine);
  runtime.prepareEditor({
    field: { snapshot: { existingBs } },
    editing: { applyModelVisibilityScale(scene) { assert.equal(scene, runtime.scene); events.models++; } },
    rays: { resize() { events.rays++; } },
    labels: {
      update(scene, rows) { assert.equal(scene, runtime.scene); assert.equal(rows, existingBs); events.labels++; },
      clear() { lifecycle.push('labels'); },
    },
    result: { clear() { lifecycle.push('result'); } },
    selection: {
      ensureHighlightLayer() { lifecycle.push('highlight'); }, dispose() { lifecycle.push('selection'); },
      fieldProjection: () => null, gestures: { activeOwner: null },
    },
    sync: {
      connect(project, transforming) { assert.equal(project(), null); assert.equal(transforming(), false); },
      close() { lifecycle.push('sync'); },
    },
    diagnostics: { clearOverlays() { lifecycle.push('overlays'); }, close() { lifecycle.push('diagnostics'); } },
    placement: { cancel() { lifecycle.push('placement'); } },
    radio: { closeCatalog() { lifecycle.push('catalog'); } },
    measurements: { reset() { lifecycle.push('measurements'); } },
    objects: { clear() { lifecycle.push('registry'); } },
  });
  const pointer = () => events.pointer++;
  const mountCanvas = () => lifecycle.push('canvas');
  try {
    const scene = runtime.mount(canvas, host, pointer, mountCanvas);
    assert.equal(runtime.mount(canvas, host, pointer, mountCanvas), scene);
    assert.equal(engine.activeRenderLoops.length, 1);
    assert.equal(frames.size, 1);
    scene.onPointerObservable.notifyObservers({});
    scene.onBeforeRenderObservable.notifyObservers(scene);
    const [resize] = frames.values();
    frames.clear();
    resize();
    assert.deepEqual(events, { models: 1, rays: 1, labels: 1, pointer: 1, resize: 1, disposed: 0 });
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    assert.equal(frames.size, 1);
    runtime.afterFrame(() => assert.fail('closed editor received a queued frame'));
    const late = [...frames.values()];
    runtime.resetEditor();
    assert.deepEqual(lifecycle, ['highlight', 'canvas', 'overlays', 'measurements', 'placement']);
    lifecycle.length = 0;
    runtime.close(() => { assert.equal(scene.isDisposed, false); lifecycle.push('project'); });
    runtime.close(() => lifecycle.push('duplicate project release'));
    late.forEach(callback => callback());
    window.dispatchEvent(new Event('resize'));
    assert.equal(frames.size, 0);
    assert.equal(engine.activeRenderLoops.length, 0);
    assert.equal(scene.isDisposed, true);
    assert.deepEqual(events, { models: 1, rays: 1, labels: 1, pointer: 1, resize: 1, disposed: 1 });
    assert.deepEqual(lifecycle, [
      'result', 'sync', 'catalog', 'overlays', 'measurements', 'placement', 'selection', 'project',
      'labels', 'diagnostics', 'engine', 'registry',
    ]);
  } finally {
    runtime.close();
  }
});

test('OSM definitions retain clipping, missing height fallback and a concave footprint',()=>{
  const parser=new OsmBuildingParser((lat,lon)=>({x:lon,z:lat}));
  const rectangle=[[-2,2],[5,2],[5,8],[-2,8],[-2,2]];
  const concave=[[1,1],[9,1],[9,3],[3,3],[3,9],[1,9],[1,1]];
  const data={elements:[
    way(1,rectangle,{height:'7.5'}),
    way(2,concave,{'building:levels':3}),
    way(3,[[6,6],[8,6],[8,8],[6,8],[6,6]]),
    way(4,[[20,20],[21,20],[21,21],[20,21]]),
    way(5,[[1,1],[1,1],[1,1]]),
    way(6,[[2,2],[4,2],[4,4],[2,4]],{height:Infinity,'building:levels':'2'}),
    way(7,[[-2,1],[8,1],[8,3],[3,3],[3,9],[-2,9]],{'building:levels':'4'}),
  ]};
  const before=structuredClone(data);
  const result=parser.parse(data,bbox);
  assert.deepEqual(result.map(item=>[item.osmId,item.baseHeightM]),[['way/1',7.5],['way/2',9],['way/3',12],['way/6',6],['way/7',12]]);
  assert.equal(polygonXZAreaAbs(result[0].footprintVertices),30);
  assert.equal(polygonXZAreaAbs(result[1].footprintVertices),28);
  assert.equal(result[1].footprintVertices.length,6);
  assert.equal(polygonXZAreaAbs(result[4].footprintVertices),34);
  assert.ok(result.every(item=>item.footprintVertices.every(p=>p.x>=0&&p.x<=10&&p.z>=0&&p.z<=10)));
  assert.deepEqual(data,before);
});

test('building meshes keep a ground-level base and metadata for historical obstacle payloads',()=>{
  const engine=new NullEngine();
  const scene=new Scene(engine);
  try{
    const coord={convertToVector3:(lat,lon)=>({x:lon,z:lat})};
    const generator=new MapGeneratorService({},coord);
    const meshes=generator.generateBuildings(scene,{elements:[way(1,[[1,1],[8,1],[8,3],[3,3],[3,8],[1,8]],{height:'8'})]},bbox);
    assert.equal(meshes.length,1);
    const mesh=meshes[0];
    mesh.computeWorldMatrix(true);
    const bounds=mesh.getBoundingInfo().boundingBox;
    assert.ok(Math.abs(bounds.minimumWorld.y)<1e-6);
    assert.ok(Math.abs(bounds.maximumWorld.y-8)<1e-6);
    assert.equal(mesh.metadata.type,'osm_building');
    assert.equal(mesh.metadata.footprintVertices.length,6);
    mesh.scaling.y=2;
    mesh.computeWorldMatrix(true);
    assert.ok(Math.abs(mesh.getBoundingInfo().boundingBox.minimumWorld.y)<1e-6);
  }finally{scene.dispose();engine.dispose();}
});

test('cancelled previews dispose delayed assets and the newest preview owns its resources',async()=>{
  const load=new MapPreviewLoad(), disposed=[];
  let finish;
  const pending=new Promise(resolve=>finish=resolve);
  let call=0;
  const preview={
    generate:async(_scene,_bounds,_zoom,options)=>{
      call++;
      if(call===1){assert.equal(options.signal.aborted,false);return pending;}
      return {id:'new'};
    },
    disposeAssets:assets=>disposed.push(assets.id),
  };
  const first=load.load(preview,{}, {},18);
  const second=await load.load(preview,{}, {},18);
  finish({id:'old'});
  assert.equal(await first,null);
  assert.equal(second.id,'new');
  load.clear();
  assert.deepEqual(disposed,['old','new']);
});

test('Overpass retries a timeout on the same endpoint and stops after cancellation',async(t)=>{
  t.mock.timers.enable({apis:['setInterval','setTimeout','Date']});
  const calls=[];
  const generator=new MapGeneratorService({post:url=>{calls.push(url);return calls.length===1?NEVER:of({elements:[]})} },{});
  const pending=generator.getOSMData({south:24,west:121,north:24.001,east:121.001});
  t.mock.timers.tick(15000);
  assert.deepEqual(await pending,{elements:[]});
  assert.deepEqual(calls,['/api/interpreter','/api/interpreter']);
  t.mock.timers.reset();

  const abort=new AbortController();
  const cancelled=new MapGeneratorService({post:()=>NEVER},{});
  const work=assert.rejects(cancelled.getOSMData({south:24,west:121,north:24.001,east:121.001},abort.signal),{name:'AbortError'});
  abort.abort();
  await work;
});

test('export restores shared building geometry, vertex colors, materials and textures on failure',async()=>{
  const engine=new NullEngine(),scene=new Scene(engine);
  scene.whenReadyAsync=async()=>undefined;
  try{
    const first=MeshBuilder.CreateBox('building_1',{},scene);
    const material=new StandardMaterial('building_shared',scene);
    first.material=material;first.metadata={type:'osm_building'};
    const second=first.clone('building_2');
    const textured=MeshBuilder.CreateBox('textured',{},scene);
    const texture=new Texture(null,scene);
    textured.material=new StandardMaterial('textured-material',scene);
    textured.material.diffuseTexture=texture;
    const before=scene.meshes.map(mesh=>({mesh,geometry:mesh.geometry,material:mesh.material,colors:mesh.getVerticesData(VertexBuffer.ColorKind),use:mesh.useVertexColors}));
    const materialCount=scene.materials.length,geometryCount=scene.geometries.length;
    const exporter=new GlbSceneExportService();
    exporter.serialize=async()=>{
      assert.notEqual(first.material,material);
      assert.notEqual(first.geometry,second.geometry);
      throw Error('fixture exporter failure');
    };
    await assert.rejects(exporter.export(scene,'fixture',()=>true),/fixture exporter failure/);
    for(const row of before){
      assert.equal(row.mesh.material,row.material);
      assert.equal(row.mesh.geometry,row.geometry);
      assert.deepEqual(row.mesh.getVerticesData(VertexBuffer.ColorKind),row.colors);
      assert.equal(row.mesh.useVertexColors,row.use);
    }
    assert.equal(textured.material.diffuseTexture,texture);
    assert.equal(scene.materials.length,materialCount);
    assert.equal(scene.geometries.length,geometryCount);

    const failed=MeshBuilder.CreateBox('prepare-failure',{},scene);
    failed.material=new PBRMaterial('bad-material',scene);
    failed.material.clone=()=>{throw Error('material preparation failure');};
    await assert.rejects(exporter.export(scene,'fixture',()=>true),/material preparation failure/);
    assert.equal(first.material,material);
    assert.equal(first.geometry,second.geometry);
    assert.equal(first.getVerticesData(VertexBuffer.ColorKind),null);
    assert.equal(textured.material.diffuseTexture,texture);
  }finally{scene.dispose();engine.dispose();}
});

