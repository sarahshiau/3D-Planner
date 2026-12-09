const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const bbox = { south: 24.7735, west: 121.0438, north: 24.779, east: 121.0495 };
const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpX8AAAAASUVORK5CYII=', 'base64');
const columns = 18;
const buildingCount = columns * 12;
const boxCount = 48;
const heatmapSize = 64;
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg' };

function makeBuildings() {
  return { elements: Array.from({ length: buildingCount }, (_, index) => ({
    type: 'way', id: index + 1, tags: { building: 'yes', height: String(6 + index % 21) },
    geometry: [[0, 0], [.54, 0], [.54, .57], [.33, .57], [.33, .8], [0, .8], [0, 0]].map(([x, y]) => ({
      lon: bbox.west + (index % columns + x + .2) / (columns + 1) * (bbox.east - bbox.west),
      lat: bbox.south + (Math.floor(index / columns) + y + .2) / 13 * (bbox.north - bbox.south),
    })),
  })) };
}

function serve(dist) {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), `Missing Angular build at ${dist}`);
  const server = http.createServer((request, response) => {
    const file = path.resolve(dist, '.' + new URL(request.url, 'http://localhost').pathname);
    if (file !== dist && !file.startsWith(dist + path.sep)) return response.writeHead(404).end();
    const target = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html');
    response.setHeader('Content-Type', mime[path.extname(target)] ?? 'application/octet-stream');
    fs.createReadStream(target).pipe(response);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function measure(browser, dist) {
  const server = await serve(dist);
  const origin = `http://127.0.0.1:${server.address().port}`;
  const page = await browser.newPage({ viewport: { width: 1024, height: 720 } });
  await installGisEditorAccess(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem('son_auth_state', JSON.stringify({
    userId: 'large-gis-fixture', sessionId: 'fixture',
    license: { enable_add_delete: 1, enable_cellular: 1, enable_wifi: 1, enable_multi: 1 },
  })));
  const buildings = makeBuildings();
  let project = 0;
  await page.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.hostname === 'tile.openstreetmap.org') return route.fulfill({ headers, contentType: 'image/png', body: tile });
    const json = url.pathname.endsWith('/interpreter') ? buildings
      : url.pathname === '/api/storeTask' ? { taskId: `fixture-${++project}` }
      : url.pathname.startsWith('/api/history/') ? { history: [] } : {};
    return route.fulfill({ status: 200, headers, json });
  });
  try {
    await page.goto(origin + '/project/new');
    const samples = [];
    for (let run = 1; run <= 3; run++) {
      await page.waitForSelector('app-new-project');
      await page.evaluate(({ bbox, run }) => {
        const newProject = window.ng.getComponent(document.querySelector('app-new-project'));
        newProject.draft.setProjectMeta({
          projectName: 'Large GIS sample', fieldMapSource: 'gis', networkType: '5G', band: 'n78',
          fieldSize: { length: 590, width: 610, height: 26 }, cutHeights: ['1.05'],
        });
        newProject.onCommittedFromPicker({ provider: 'osm', zoom: 17, committedAtISO: `2026-01-0${run}T00:00:00Z`, bbox });
      }, { bbox, run });
      await page.waitForFunction(run => {
        const editor = window.__editScene;
        return editor?.floorMesh && !editor.loading && editor.storedTaskId === `fixture-${run}`;
      }, run);
      const sample = await page.evaluate(async ({ boxCount, heatmapSize }) => {
        const editor = window.__editScene;
        const { scene, engine } = editor;
        const buildings = editor.fieldDomainStore.snapshot.obstacles.length;
        const round = value => Math.round(value * 100) / 100;
        const p95 = samples => round([...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1]);
        const frame = () => new Promise(resolve => scene.onAfterRenderObservable.addOnce(() => resolve(performance.now())));
        for (let index = 0; index < boxCount; index++) {
          const point = window.__gisTestCoordinates.worldPoint([48 + index % 12 * 28, 50 + Math.floor(index / 12) * 40, 0]);
          editor.spawnObstaclePrimitiveAt('box', point, 'ground');
        }
        for (let index = 0; index < 12; index++) await frame();
        let lastFrame = await frame();
        const frameIntervals = [];
        for (let index = 0; index < 48; index++) {
          const now = await frame();
          frameIntervals.push(now - lastFrame);
          lastFrame = now;
        }

        const row = editor.fieldDomainStore.snapshot.obstacles.at(-1);
        const owner = editor.sceneObjectRegistry.get(row.id).ownerNode;
        editor.selectionVisuals.bindMove(owner);
        const drag = editor.selectionVisuals.gestures.moveBehavior;
        let writes = 0;
        const subscription = editor.fieldDomainStore.state$.subscribe(() => writes++);
        const dragTimes = [];
        for (let index = 0; index < 25; index++) {
          drag.onDragStartObservable.notifyObservers({});
          const target = owner.getAbsolutePosition().clone();
          target.x += index % 2 ? -1 : 1;
          owner.setAbsolutePosition(target);
          owner.computeWorldMatrix(true);
          const before = performance.now();
          drag.onDragEndObservable.notifyObservers({});
          dragTimes.push(performance.now() - before);
        }
        subscription.unsubscribe();
        editor.selectionVisuals.gestures.detachMove();

        const beforeCapture = performance.now();
        await editor.projectTasks.storePayload();
        const snapshotMs = round(performance.now() - beforeCapture);
        const grid = offset => ({ 1: Array.from({ length: heatmapSize }, (_, y) =>
          Array.from({ length: heatmapSize }, (_, x) => [offset + (x + y) % 24, null])) });
        await editor.resultScene.activate({
          metadata: { taskId: 'fixture-result', sessionId: 'fixture', result: 1 },
          input: { map: { length: heatmapSize, width: heatmapSize, resolution: 1 }, zValue: '[1.05]' },
          heatmap: { pathLoss: { '5G': { sinrMap: grid(2), rsrpMap: grid(-90) } } },
        }, { taskId: 'fixture-result', sessionId: 'fixture', taskName: 'Large GIS fixture' },
        editor.fieldSettingsState.networkType, editor.taskWorkflow.signal);
        const visibleHeatmap = () => !!editor.heatmapPlane?.isEnabled() && !!editor.heatmapPresentation.hoverZ?.length;
        if (!visibleHeatmap()) throw Error('Large GIS fixture did not render SINR');
        const beforeSwitch = performance.now();
        editor.onHeatmapModeChange('rsrp');
        await editor.resultScene.whenIdle();
        await frame();
        if (!visibleHeatmap() || editor.heatmapCurrentMode !== 'rsrp') throw Error('Large GIS fixture did not render RSRP');
        const switchMs = round(performance.now() - beforeSwitch);
        const resources = () => ({
          scenes: engine.scenes.length, meshes: scene.meshes.length, geometries: scene.geometries.length,
          materials: scene.materials.length, textures: scene.textures.length,
          // Babylon retains observers pending deferred removal in this array.
          scenePointers: scene.onPointerObservable.observers.filter(observer => !observer._willBeUnregistered).length,
        });
        const active = resources();
        await editor.router.navigate(['/project/new']);
        return { buildings, writes: writes - 1, frameP95Ms: p95(frameIntervals), dragP95Ms: p95(dragTimes),
          snapshotMs, switchMs, active, afterExit: resources(), disposed: scene.isDisposed };
      }, { boxCount, heatmapSize });
      assert.equal(sample.buildings, buildingCount);
      assert.equal(sample.writes, 25);
      assert.equal(sample.disposed, true);
      assert.ok(Object.values(sample.afterExit).every(value => value === 0), JSON.stringify(sample.afterExit));
      samples.push(sample);
    }
    assert.deepEqual(errors, []);
    for (const sample of samples.slice(1)) {
      assert.deepEqual(sample.active, samples[0].active, `Resource counts differ between identical entries for ${dist}`);
    }
    return samples;
  } finally {
    await page.close();
    server.close();
  }
}

async function main() {
  const roots = process.argv.slice(2);
  if (!roots.length) roots.push(path.resolve(__dirname, '../dist/digital-twin-ui'));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_EXECUTABLE || undefined, headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    for (const root of roots) {
      const samples = await measure(browser, path.resolve(root));
      console.log(JSON.stringify({ build: root, buildingCount, boxCount, heatmapSize, samples }));
    }
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
