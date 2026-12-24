const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fullProtocolRequestBaselines = {
  '5G': { count: 8, digest: '8785770ab89bd9c68c4e9d9d89321febbcca2b592cf27bbbd5bc412ad7448237' },
  'WiFi': { count: 8, digest: '33ac526821672dd54ad954834a2a8531ab3193f5aac24d91012775cfc53dcfbc' },
  '5G+WiFi': { count: 8, digest: '2ef87462dc2203590a5ca43bff5bb512333f6ceab1627db32dd0155c0ec45604' },
};
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseline = require('../docs/handover/gis-task-workflow-baseline.json');

const dist = path.resolve(__dirname, process.env.PLANNER_BROWSER_DIST || '../dist/digital-twin-ui');
const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpX8AAAAASUVORK5CYII=', 'base64');
const mediaTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary',
};
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = path.resolve(dist, '.' + url.pathname);
  if (file !== dist && !file.startsWith(dist + path.sep)) return response.writeHead(404).end();
  const actual = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mediaTypes[path.extname(actual)] ?? 'application/octet-stream');
  fs.createReadStream(actual).pipe(response);
});

async function browserFixture(browser, origin, { enableRis = false, enableRayTracing = false, fixedRequestTime = false } = {}) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    ...(fixedRequestTime ? { timezoneId: 'Asia/Taipei' } : {}),
  });
  if (fixedRequestTime) await page.clock.setFixedTime(new Date('2026-12-03T02:00:00.000Z'));
  await installGisEditorAccess(page);
  const requests = [], errors = [];
  const settings = { createId: 'project-A', copyId: 'copy-C', jobId: 'job-D', percent: null, hold: null, holdCopy: null, buildings: [] };
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(({ enableRis, enableRayTracing }) => localStorage.setItem('son_auth_state', JSON.stringify({
    userId: 'gis-test', sessionId: 'fixture',
    license: {
      enable_add_delete: 1, enable_ris: Number(enableRis), enable_ray_tracing: Number(enableRayTracing),
      enable_cellular: 1, enable_wifi: 1, enable_multi: 1,
    },
  })), { enableRis, enableRayTracing });
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const endpoint = url.pathname;
    if (url.origin === origin && !endpoint.startsWith('/api/') && !endpoint.startsWith('/tile/')) return route.continue();
    const headers = {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': '*',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (endpoint.startsWith('/tile/')) return route.fulfill({ contentType: 'image/png', headers, body: tile });
    const body = req.method() === 'POST' ? req.postDataJSON() : undefined;
    let json = {};
    let status = 200;
    if (endpoint.endsWith('/interpreter')) json = { elements: settings.buildings };
    if (endpoint.startsWith('/api/history/')) json = { history: settings.history ?? [] };
    if (endpoint.startsWith('/api/historyDetail/')) json = settings.storedResult ?? {};
    if (endpoint.startsWith('/api/taskNameGroupList/')) {
      requests.push({ endpoint });
      if (settings.holdTaskNames) await settings.holdTaskNames;
      status = settings.taskNamesStatus ?? 200;
      json = { taskNameGroupList: (settings.taskNames ?? []).map(taskName => ({ taskName })) };
    }
    if (settings.deviceCatalog && endpoint.startsWith('/api/getAntenna/')) {
      json = settings.antennas ?? [{ antennaID: 21, antennaName: 'Fixture antenna', antennaType: 'omnidirectional', property: 'default' }];
    }
    if (settings.deviceCatalog && endpoint.startsWith('/api/getRis/')) {
      json = settings.risCatalog ?? [{ id: 71, risName: 'Fixture RIS A' }, { id: 81, risName: 'Fixture RIS B' }];
    }
    if (settings.deviceCatalog && endpoint.startsWith('/api/getRisProfiles/')) {
      const risId = Number(endpoint.split('/')[3]);
      json = [{ profileID: risId + 1, profileName: `Fixture profile ${risId + 1}` }];
    }
    if (settings.materials && endpoint.startsWith('/api/getObstacle/')) json = settings.materials;
    if (settings.pathLossModels && endpoint.startsWith('/api/getPathLossModel/')) json = settings.pathLossModels;
    if (endpoint === '/api/storeTask') {
      const ids = { create: settings.createId, update: body.taskId, storeAsNew: body.taskId, storeAsCopy: settings.copyId };
      json = ids[body.action] ? { taskId: ids[body.action] } : {};
      requests.push({ endpoint, body });
      if (body.action === 'storeAsCopy' && settings.holdCopy) await settings.holdCopy;
      if (body.action === 'update') {
        if (settings.holdUpdate) await settings.holdUpdate;
        status = settings.updateStatus ?? 200;
      }
    } else if (endpoint === '/api/simulation' || endpoint === '/api/calculate') {
      json = settings.jobId ? { taskid: settings.jobId } : {};
      if (endpoint === '/api/calculate' && settings.calculateError) {
        status = settings.calculateError.status;
        json = settings.calculateError.body;
      }
      requests.push({ endpoint, body });
    } else if (/^\/api\/(progress|completeCalcResult|getHeatmap)\//.test(endpoint)) {
      requests.push({ endpoint });
      if (endpoint.startsWith('/api/progress/')) {
        const hold = settings.hold;
        if (hold) await hold;
        status = settings.progressStatus ?? 200;
        json = settings.percent ?? { pathLoss: { progress: 100 }, rayTracing: null };
      }
      if (endpoint.startsWith('/api/completeCalcResult/')) {
        const [, , , taskId, sessionId] = endpoint.split('/');
        const input = requests.findLast(item => ['/api/simulation', '/api/calculate'].includes(item.endpoint))?.body;
        json = { metadata: { taskId, sessionId }, ...(input ? { input } : {}), output: settings.output ?? {} };
      }
    } else if (endpoint === '/api/storeResult') {
      requests.push({ endpoint, body });
      if (settings.holdStoreResult) await settings.holdStoreResult;
      status = settings.storeResultStatus ?? 200;
      json = { msg: settings.storeResultMessage ?? 'saved' };
    }
    try {
      await route.fulfill({ status, headers, json });
    } catch (error) {
      if (!page.isClosed() && !/closed|Invalid InterceptionId/.test(String(error))) throw error;
    } finally {
      if (endpoint === '/api/storeResult') settings.onStoreResultSettled?.();
    }
  });
  return { page, requests, settings, errors };
}

async function openEditor(page, origin, networkType, projectName = 'GIS Fixture', previousId = '', fixture = {}) {
  if (!previousId) await page.goto(origin + '/project/new');
  await page.waitForSelector('app-new-project');
  await page.evaluate(({ networkType, projectName, fixture }) => {
    const editor = window.ng.getComponent(document.querySelector('app-new-project'));
    editor.draft.setProjectMeta({
      projectName, networkType, fieldMapSource: 'gis', band: 'n78', wifiBand: '5GHz',
      fieldSize: { length: 250, width: 250, height: 15 },
      ...fixture.settings,
    });
    if (fixture.history) editor.draft.setHistoryDetailDraft(fixture.history);
    editor.onCommittedFromPicker({
      provider: 'osm', zoom: 17, committedAtISO: new Date().toISOString(),
      bbox: fixture.bbox ?? { south: 24.7735, west: 121.0438, north: 24.7757, east: 121.0462 },
    });
  }, { networkType, projectName, fixture });
  await page.waitForFunction((previousId) => {
    const editor = window.__editScene;
    return document.querySelector('app-edit-scene') && editor?.floorMesh && !editor.loading && !editor.loadingError
      && editor.storedTaskId && editor.storedTaskId !== previousId;
  }, previousId, { timeout: 30000 });
}

function projectRequest(body) {
  return JSON.parse(JSON.stringify({
    action: body.action, taskId: body.taskId, taskName: body.taskName, sessionId: body.sessionId,
    protocol: body.map?.protocol, coordinateType: body.map?.coordinateType, solverConfig: body.solverConfig,
    bsList: body.bsList, apList: body.apList, risList: body.risList, ueList: body.ueList,
    regionalDivision: body.field?.regionalDivision, subfieldList: body.field?.subfieldList,
  }));
}

async function placeBaseStation(page) {
  await page.evaluate(async () => {
    const editor = window.__editScene;
    const point = window.__gisTestCoordinates.worldPoint([24, 36, 2]);
    if (editor.fieldSettingsState.networkType === 'WiFi') {
      await editor.sceneRuntime.models.ensure('das');
      editor.spawnDasAntennaAt(point, 'ground');
    } else {
      editor.spawnStandardAntennaProceduralAt(point, 'ground', true);
    }
  });
}

function fullRequestDigest(requests) {
  const json = JSON.stringify(requests, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value,
  );
  return createHash('sha256').update(json).digest('hex');
}

async function verifyWifiApFloorHeight(browser, origin) {
  const { page, requests, errors } = await browserFixture(browser, origin, { fixedRequestTime: true });
  try {
    await openEditor(page, origin, 'WiFi');
    await placeBaseStation(page);
    const cases = [];
    for (const distance of [5, 350]) {
      for (const afterRender of [false, true]) {
        const first = requests.length;
        const displayedHeight = await page.evaluate(async ({ distance, afterRender }) => {
          const editor = window.__editScene;
          const scene = editor.scene;
          const camera = scene.activeCamera;
          const row = editor.fieldDomainStore.snapshot.existingBs[0];
          const owner = scene.getMeshByUniqueId(row.ownerMeshId);
          const moveCamera = metres => {
            camera.position.copyFrom(owner.getAbsolutePosition());
            camera.position.z -= metres;
            camera.setTarget(owner.getAbsolutePosition());
            camera.getViewMatrix(true);
          };
          // Start at the opposite distance so both sides of the render boundary are observable.
          moveCamera(distance === 5 ? 350 : 5);
          scene.render();
          moveCamera(distance);
          if (afterRender) scene.render();
          const top = owner.getHierarchyBoundingVectors(true).max.y;
          const height = top - owner.getAbsolutePosition().y;
          await editor.onStartCompute();
          if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
          editor.onBackToEditMode();
          return height;
        }, { distance, afterRender });
        const pair = requests.slice(first).filter(item => item.body);
        assert.deepEqual(pair.map(item => [item.endpoint, item.body.action]), [
          ['/api/storeTask', 'update'], ['/api/simulation', undefined],
        ]);
        const enlarged = afterRender ? distance === 350 : distance === 5;
        assert.ok(enlarged ? displayedHeight > 0.9 : Math.abs(displayedHeight - 0.6) < 0.001,
          'camera distance ' + distance + ', afterRender=' + afterRender + ', displayed height=' + displayedHeight);
        cases.push(pair);
      }
    }
    const heights = cases.map(pair => pair.map(({ body }) => body.map.floorInfo[0].floorHeight));
    assert.deepEqual(heights, [[2.6, 2.6], [2.6, 2.6], [2.6, 2.6], [2.6, 2.6]],
      'near then far, before and after rendering: update and simulation must use the physical AP top');
    for (const pair of cases) {
      for (const { body } of pair) assert.equal(body.apList.defaultAp[0].position.heightM, 2);
      assert.deepEqual(pair, cases[0], 'all request fields are independent of camera distance and render timing');
    }
    assert.deepEqual(errors, []);
    console.log('GIS Wi-Fi AP: near/far before/after render, all four update/simulation pairs use 2.6 m');
  } finally {
    await page.close();
  }
}

async function verifyProtocols(browser, origin) {
  for (const fixture of baseline) {
    const { page, requests, errors, settings } = await browserFixture(browser, origin, { fixedRequestTime: true });
    try {
      await openEditor(page, origin, fixture.networkType);
      settings.createId = 'project-B';
      const afterCompute = await page.evaluate(async () => {
        const editor = window.__editScene;
        await editor.executeStoreTask('update');
        await editor.executeStoreTask('storeAsNew', 'GIS Renamed');
        // The historical API fixture captures empty radio lists. Actual scene eligibility is tested separately.
        const measurements = editor.sceneTaskMeasurements;
        const hasStation = measurements.hasSimulationAntenna;
        measurements.hasSimulationAntenna = () => true;
        try { await editor.onStartCompute(); }
        finally { measurements.hasSimulationAntenna = hasStation; }
        if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
        return { id: editor.storedTaskId, result: editor.displayedResultTask, progress: editor.computeProgressPercent };
      });
      await page.locator('app-banner').getByRole('button', { name: '儲存結果', exact: true }).click();
      const saveResult = page.locator('.planner-modal-card').filter({ hasText: '是否儲存運算結果？' });
      await saveResult.getByRole('button', { name: '確定', exact: true }).click();
      const success = page.locator('.planner-modal-card.type-success');
      await success.getByText('運算結果儲存成功。', { exact: true }).waitFor();
      await success.getByRole('button', { name: '確定', exact: true }).click();
      await success.waitFor({ state: 'hidden' });
      assert.equal(afterCompute.id, 'project-B');
      assert.equal(afterCompute.result.taskId, 'job-D');
      assert.equal(afterCompute.progress, 100);
      const actualBodies = requests.filter(item => item.body && item.endpoint !== '/api/storeResult');
      assert.deepEqual(actualBodies.map(item => projectRequest(item.body)),
        fixture.exchanges.filter(item => item.request).map(item => item.request));
      for (const endpoint of ['progress', 'completeCalcResult', 'getHeatmap']) {
        assert.ok(requests.some(item => item.endpoint === '/api/' + endpoint + '/job-D/fixture'));
      }
      assert.deepEqual(requests.find(item => item.endpoint === '/api/storeResult').body, {
        taskId: 'job-D', sessionId: 'fixture', userId: 'gis-test', taskName: 'GIS Renamed',
      });
      settings.jobId = 'job-E';
      await page.evaluate(async (protocol) => {
        const editor = window.__editScene;
        editor.onBackToEditMode();
        const position = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 2]);
        if (protocol.includes('5G')) editor.spawnStandardAntennaProceduralAt(position(20, 30), 'ground', true);
        if (protocol.includes('WiFi')) {
          await editor.sceneRuntime.models.ensure('das');
          editor.spawnDasAntennaAt(position(40, 55), 'ground');
        }
        await editor.executeStoreTask('update');
        await editor.onStartCompute();
        if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
      }, fixture.networkType);
      const subsequentUpdate = requests.findLast(item => item.body?.action === 'update');
      assert.equal(subsequentUpdate.body.taskId, 'copy-C');
      assert.deepEqual(requests.filter(r => r.endpoint === '/api/storeTask').slice(-2)
        .map(r => [r.body.action, r.body.taskId]), [['storeAsCopy', ''], ['update', 'copy-C']]);
      assert.equal(await page.evaluate(() => window.__editScene.storedTaskId), 'copy-C');
      for (const body of [subsequentUpdate.body, requests.findLast(item => item.endpoint === '/api/simulation').body]) {
        assert.equal(body.bsList.defaultBs.length, fixture.networkType.includes('5G') ? 1 : 0);
        assert.equal(body.apList.defaultAp.length, fixture.networkType.includes('WiFi') ? 1 : 0);
      }
      assert.deepEqual(errors, []);
      const fullRequests = requests.filter(item => item.endpoint === '/api/storeTask' || item.endpoint === '/api/simulation');
      assert.deepEqual({ count: fullRequests.length, digest: fullRequestDigest(fullRequests) }, fullProtocolRequestBaselines[fixture.networkType]);
      console.log('Full JSON request parity, radio rows and ID routing passed:', fixture.networkType, fullRequests.length);
    } finally {
      await page.close();
    }
  }
}

async function verifySwitchAndRetry(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin);
  await openEditor(page, origin, '5G');
  await placeBaseStation(page);
  settings.jobId = null;
  await page.evaluate(() => window.__editScene.onStartCompute());
  assert.equal(await page.evaluate(() => window.__editScene.storedTaskId), 'project-A');
  const loadingError = page.locator('.loading-error');
  const retry = page.getByRole('button', { name: '再試一次', exact: true });
  await loadingError.getByText('模擬回應缺少任務 ID', { exact: true }).waitFor();
  assert.equal(requests.some(item => item.endpoint.includes('/api/progress/')), false);

  for (const [status, message] of [
    [504, '運算逾時，請再試一次'],
    [500, '運算失敗，請再試一次'],
  ]) {
    settings.jobId = `failed-job-${status}`;
    settings.progressStatus = status;
    await retry.click();
    await loadingError.getByText(message, { exact: true }).waitFor();
    assert.ok(requests.some(item => item.endpoint === `/api/progress/failed-job-${status}/fixture`));
  }
  assert.equal(requests.some(item => /^\/api\/(completeCalcResult|getHeatmap)\//.test(item.endpoint)), false);
  settings.progressStatus = 200;

  let finishOldPoll;
  settings.jobId = 'abandoned-job';
  settings.hold = new Promise(resolve => { finishOldPoll = resolve; });
  const waitingForRetry = page.waitForRequest(request => request.url().includes('/api/progress/abandoned-job/'));
  await retry.click();
  await waitingForRetry;
  const compute = page.locator('.editor-project-toolbar .toolbar-btn--primary');
  assert.equal(await compute.isDisabled(), true);
  assert.equal(await compute.getAttribute('title'), '目前有作業進行中');
  await page.getByRole('button', { name: '取消', exact: true }).click();
  assert.equal(await page.getByText('運算中...', { exact: true }).count(), 0);
  assert.equal(await compute.isEnabled(), true);

  let finishSwitchedPoll;
  settings.jobId = 'switch-job';
  settings.hold = new Promise(resolve => { finishSwitchedPoll = resolve; });
  const waitingForPoll = page.waitForRequest(request => request.url().includes('/api/progress/switch-job/'));
  await page.evaluate(() => { void window.__editScene.onStartCompute(); });
  await waitingForPoll;
  await page.evaluate(async () => {
    window.previousEditor = window.__editScene;
    await window.__editScene.router.navigate(['/project/new']);
  });
  settings.createId = 'new-project';
  settings.hold = null;
  await openEditor(page, origin, 'WiFi', 'Different project', 'project-A');
  await placeBaseStation(page);
  finishOldPoll();
  finishSwitchedPoll();

  settings.jobId = 'fresh-job';
  settings.copyId = 'fresh-copy';
  await page.evaluate(() => window.__editScene.onStartCompute());
  const ids = await page.evaluate(() => ({
    oldProject: window.previousEditor.storedTaskId, oldResult: window.previousEditor.displayedResultTask,
    newProject: window.__editScene.storedTaskId, newResult: window.__editScene.displayedResultTask?.taskId,
  }));
  assert.deepEqual(ids, { oldProject: 'project-A', oldResult: null, newProject: 'new-project', newResult: 'fresh-job' });
  assert.ok(requests.every(item => !/^\/api\/(completeCalcResult|getHeatmap)\/(abandoned-job|switch-job)\//.test(item.endpoint)));
  assert.ok(requests.some(item => item.endpoint === '/api/completeCalcResult/fresh-job/fixture'));
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Missing ID, timeout and general failure messages, cancel/retry and project switching passed');
}

async function verifySnapshotDuringSave(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin);
  let releaseSave;
  try {
    settings.buildings = [{
      type: 'way', id: 201, tags: { building: 'yes', height: '9' },
      geometry: [
        [24.774, 121.0444], [24.774, 121.0448], [24.7742, 121.0448],
        [24.7742, 121.0446], [24.7744, 121.0446], [24.7744, 121.0444],
        [24.774, 121.0444],
      ].map(([lat, lon]) => ({ lat, lon })),
    }];
    await openEditor(page, origin, '5G');
    await page.evaluate(() => {
      const editor = window.__editScene;
      const position = window.__gisTestCoordinates.worldPoint([20, 30, 2]);
      editor.spawnStandardAntennaProceduralAt(position, 'ground', true);
      editor.spawnRegionBoxAt('observeZone', window.__gisTestCoordinates.worldPoint([78, 92, 0]), 'ground');
    });
    settings.holdUpdate = new Promise(resolve => { releaseSave = resolve; });
    const saveRequested = page.waitForRequest(request => request.url().endsWith('/api/storeTask')
      && request.method() === 'POST' && request.postDataJSON().action === 'update');
    await page.evaluate(() => { window.pendingCompute = window.__editScene.onStartCompute(); });
    const originalDraft = (await saveRequested).postDataJSON();
    assert.equal(originalDraft.bsList.defaultBs.length, 1);
    assert.equal(originalDraft.field.subfieldList.length, 1);
    assert.equal(originalDraft.solverConfig.maxDepth, 3);
    const originalBuilding = originalDraft.obstacleList.find(item => item.shape === 4);
    assert.equal(originalBuilding.footprintPoints.length, 6);
    assert.equal(originalBuilding.position.heightM, 0);
    assert.equal(originalBuilding.obstHeight, 9);
    await page.evaluate(() => {
      const editor = window.__editScene;
      const position = window.__gisTestCoordinates.worldPoint([45, 60, 2]);
      editor.spawnStandardAntennaProceduralAt(position, 'ground', true);
      const observe = editor.fieldDomainStore.snapshot.observes[0];
      editor.fieldDomainStore.updateObserve(observe.id, { x: observe.x + 8, y: observe.y + 3 });
      const building = editor.fieldDomainStore.snapshot.obstacles.find(row => row.metadata?.osmId === 'way/201');
      if (!building) throw Error('fixture is missing the OSM building');
      editor.fieldDomainStore.updateObstacleGeometry(building.id, {
        x: building.x + 5, y: building.y + 2, startHeight: 2, height: 12,
      });
      editor.fieldSettingsState.solverConfig = { maxDepth: 5, reflection: false, refraction: true, diffraction: false };
    });
    assert.equal(requests.some(item => item.endpoint === '/api/simulation'), false);
    releaseSave();
    await page.evaluate(() => window.pendingCompute);

    const firstRun = requests.find(item => item.endpoint === '/api/simulation')?.body;
    assert.deepEqual(firstRun?.solverConfig, originalDraft.solverConfig);
    assert.deepEqual(firstRun?.bsList, originalDraft.bsList);
    assert.deepEqual(firstRun?.field.subfieldList, originalDraft.field.subfieldList);
    assert.deepEqual(firstRun?.obstacleList, originalDraft.obstacleList);

    settings.copyId = 'next-copy';
    settings.jobId = 'next-job';
    await page.evaluate(async () => {
      const editor = window.__editScene;
      editor.onBackToEditMode();
      await editor.onStartCompute();
      if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
    });
    const nextDraft = requests.findLast(item => item.body?.action === 'update').body;
    const nextRun = requests.findLast(item => item.endpoint === '/api/simulation').body;
    assert.equal(nextDraft.bsList.defaultBs.length, 2);
    assert.equal(nextDraft.solverConfig.maxDepth, 5);
    assert.deepEqual(nextRun.bsList, nextDraft.bsList);
    assert.deepEqual(nextRun.solverConfig, nextDraft.solverConfig);
    assert.deepEqual(nextRun.field.subfieldList, nextDraft.field.subfieldList);
    assert.deepEqual(nextRun.obstacleList, nextDraft.obstacleList);
    const editedBuilding = nextDraft.obstacleList.find(item => item.name === originalBuilding.name);
    assert.equal(editedBuilding.position.heightM, 2);
    assert.equal(editedBuilding.obstHeight, 12);
    assert.equal(editedBuilding.footprintPoints.length, 6);
    assert.notDeepEqual(editedBuilding.footprintPoints, originalBuilding.footprintPoints);
    assert.equal(nextDraft.field.subfieldList.length, 1);
    assert.equal(nextDraft.field.subfieldList[0].subfieldId, originalDraft.field.subfieldList[0].subfieldId);
    assert.notDeepEqual(nextDraft.field.subfieldList[0].shape.rotateCenter, originalDraft.field.subfieldList[0].shape.rotateCenter);
    assert.deepEqual(errors, []);
    console.log('Simulation keeps the submitted snapshot during a delayed response and sees field and building edits on the next run');
  } finally {
    releaseSave?.();
    await page.close();
  }
}

async function verifyExistingRisProperties(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin, { enableRis: true });
  const original = [[50, 35, 40, 2, 19], [60, 65, 70, 3, -11]];
  const modified = [[50, 42, 45, 3.5, 47], original[1]];
  try {
    await openEditor(page, origin, '5G');
    await placeBaseStation(page);
    await page.evaluate(async rows => {
      const editor = window.__editScene;
      const store = editor.fieldDomainStore;
      for (const [risId, x, y, z, angle] of rows) {
        await editor.spawnRISAt(window.__gisTestCoordinates.worldPoint([x, y, z]), 'ground');
        const row = store.snapshot.intelligentPanels.at(-1);
        store.updateIntelligentPanel(row.id, {
          risID: risId, profileID: risId + 1, x, y, z, angle, position: { x, y, z }, insHorizontal: 13, insVertical: 7,
        });
      }
      const builder = editor.baseTaskPayloadBuilder;
      const build = builder.build;
      window.risPayloadSnapshots = [];
      builder.build = input => {
        window.risPayloadSnapshots.push(input.basicField.intelligentPanels.map(({ risID, x, y, z, angle }) => [risID, x, y, z, angle]));
        return build.call(builder, input);
      };
      window.risFieldWrites = 0;
      store.state$.subscribe(() => window.risFieldWrites++);
      await editor.executeStoreTask('update');
    }, original);
    const originalRis = requests.findLast(item => item.body?.action === 'update').body.risList.defaultRis;
    assert.deepEqual(originalRis.map(row => row.modelId), [50, 60]);

    const menu = page.locator('.floating-menu');
    const properties = menu.locator('.properties-panel');
    const field = page.locator('app-edit-field-panel');
    const fieldToggle = page.locator('app-right-sidebar button[title="場域設定"]');
    const risSection = field.getByRole('button', { name: /既有智慧反射面板位置/ });
    const fieldCards = field.locator('.simple-item').filter({ hasText: /^智慧反射面板 / });
    const readField = () => fieldCards.evaluateAll(cards => cards.map(card =>
      Array.from(card.querySelectorAll('input[type="number"]'), input => Number(input.value)),
    ));
    const readPose = () => page.evaluate(() => {
      const editor = window.__editScene;
      const rows = editor.fieldDomainStore.snapshot.intelligentPanels;
      return {
        field: rows.map(({ risID, x, y, z, angle }) => [risID, x, y, z, angle]),
        scene: rows.map(row => {
          const owner = editor.sceneObjectRegistry.get(row.id).ownerNode;
          owner.computeWorldMatrix(true);
          return [...owner.getAbsolutePosition().asArray(), owner.rotation.y * 180 / Math.PI];
        }),
        writes: window.risFieldWrites,
      };
    });

    for (const [action, key] of [['取消', 'cancel'], ['✕', 'dismiss'], ['確定', 'confirm']]) {
      const confirmed = action === '確定';
      const expected = confirmed ? modified : original;
      const [, x, y, z, angle] = modified[0];
      await page.evaluate(() => {
        const editor = window.__editScene;
        if (!editor.isEditMode()) editor.onBackToEditMode();
      });
      await fieldToggle.click();
      await risSection.click();
      const before = await readPose();
      assert.deepEqual(await readField(), original.map(row => row.slice(1)));
      await page.evaluate(() => {
        const editor = window.__editScene;
        const { scene, fieldDomainStore: store } = editor;
        const [target] = store.snapshot.intelligentPanels;
        const owner = editor.sceneObjectRegistry.get(target.id).ownerNode;
        const pickedMesh = owner.getChildMeshes(false).find(mesh => mesh.getTotalVertices() > 0);
        const pick = scene.pick;
        const multiPick = scene.multiPickWithRay;
        const canvas = editor.renderCanvas.nativeElement;
        const bounds = canvas.getBoundingClientRect();
        const pointer = (receiver, type) => receiver.dispatchEvent(new PointerEvent(type, {
          pointerId: 92, pointerType: 'mouse', button: 2, clientX: bounds.left + 32, clientY: bounds.top + 24,
          bubbles: true, cancelable: true,
        }));
        try {
          scene.pick = () => ({ hit: true, pickedMesh });
          scene.multiPickWithRay = () => [{ hit: true, pickedMesh, distance: 1 }];
          pointer(canvas, 'pointerdown');
          pointer(window, 'pointerup');
        } finally {
          scene.pick = pick;
          scene.multiPickWithRay = multiPick;
        }
      });
      await menu.getByText('物件大小/位置設定', { exact: true }).click();
      for (const [axis, value] of Object.entries({ X: x, Y: y, Z: z })) {
        await properties.getByRole('spinbutton', { name: axis, exact: true }).fill(String(value));
      }
      await properties.locator('input.property-input').fill(String(angle));
      const edited = await readPose();
      assert.deepEqual(edited.field, modified);
      const sceneDelta = [x - original[0][1], z - original[0][3], y - original[0][2], angle - original[0][4]];
      for (const [axis, delta] of sceneDelta.entries()) {
        assert.ok(Math.abs(edited.scene[0][axis] - before.scene[0][axis] - delta) < 0.0001);
      }
      assert.deepEqual(edited.scene[1], before.scene[1]);
      assert.equal(edited.writes - before.writes, 4, 'each changed coordinate or angle writes once');
      assert.deepEqual(await readField(), modified.map(row => row.slice(1)));
      await menu.getByRole('button', { name: action, exact: true }).click();
      await properties.waitFor({ state: 'hidden' });
      const settled = await readPose();
      assert.deepEqual(settled.field, expected, `${action} restores or retains the target field pose`);
      assert.deepEqual(settled.scene, confirmed ? edited.scene : before.scene, `${action} restores or retains the target scene pose`);
      assert.equal(settled.writes - edited.writes, confirmed ? 0 : 1, `${action} writes back the target at most once`);
      assert.deepEqual(await readField(), expected.map(row => row.slice(1)));
      await fieldToggle.click();

      settings.copyId = `ris-${key}-copy`;
      settings.jobId = `ris-${key}-job`;
      const start = requests.length;
      const snapshots = await page.evaluate(async () => {
        const editor = window.__editScene;
        window.risPayloadSnapshots.length = 0;
        await editor.executeStoreTask('update');
        await editor.onStartCompute();
        if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
        return window.risPayloadSnapshots;
      });
      assert.deepEqual(snapshots, [expected, expected], `${action} restores or retains the RIS pose in both operation snapshots`);
      const payloads = requests.slice(start).filter(item => item.endpoint === '/api/storeTask' || item.endpoint === '/api/simulation');
      assert.deepEqual(payloads.map(({ endpoint, body }) => body.action ?? endpoint), ['update', 'update', '/api/simulation']);
      const savedRis = payloads[0].body.risList.defaultRis;
      if (!confirmed) {
        assert.deepEqual(savedRis, originalRis);
      } else {
        assert.deepEqual(savedRis.map(row => row.modelId), [50, 60]);
        assert.deepEqual(savedRis[1], originalRis[1]);
        const { position, angle: savedAngle, ...unchanged } = savedRis[0];
        assert.deepEqual(savedAngle, { phiDeg: 313, thetaDeg: 97 });
        assert.deepEqual({ ...unchanged, position: originalRis[0].position, angle: originalRis[0].angle }, originalRis[0]);
        assert.equal(position.heightM, modified[0][3]);
        assert.ok(position.latitude > originalRis[0].position.latitude);
        assert.ok(position.longitude > originalRis[0].position.longitude);
      }
      for (const { body } of payloads.slice(1)) {
        assert.deepEqual(body.risList.defaultRis, savedRis);
      }
    }
    assert.deepEqual(errors, []);
    console.log('Existing GIS RIS cancel, dismiss, and confirm preserve the intended scene and field poses, write counts, snapshots, and task requests');
  } finally {
    await page.close();
  }
}

async function verifyFddSettings(browser, origin) {
  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  settings.deviceCatalog = true;
  settings.antennas = [
    { antennaID: 31, antennaName: 'OfficeAP', protocol: 'Wi-Fi' },
    { antennaID: 21, antennaName: 'WifiLab', protocol: '5G' },
  ].map(a => ({ ...a, antennaType: 'omnidirectional', property: 'default' }));
  const station = {
    id: 19, protocol: '5G', position: [40, 50, 5], txPower: 0.25, powerUnit: 'watt',
    params: { band: 'n1', duplex: { isFdd: true, isTdd: false, fddParam: {
      dl: { frequency: 2110, bandwidth: 5, scs: 15 }, ul: { frequency: 1980, scs: 30, bandwidth: 10 },
    } } },
    antenna: [{ id: 4, modelId: 21, gain: 7, position: [40, 50, 5], dlFrequency: 2110, ulFrequency: 1980 }],
  };
  const history = {
    metadata: { taskId: 'fdd', taskName: 'FDD', sessionId: 'fixture', result: 0 },
    input: { map: { protocol: '5G', length: 240, width: 130 }, bsList: { defaultBs: [station] }, obstacleList: [] },
  };
  try {
    await openEditor(page, origin, '5G', 'FDD', '', { history, settings: { band: 'n1' } });
    await page.evaluate(() => {
      const editor = window.__editScene;
      editor.openExistingBsSettings(editor.fieldDomainStore.snapshot.existingBs[0]);
    });
    const modal = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
    const input = name => modal.locator('[formcontrolname="' + name + '"]');
    const confirm = modal.getByRole('button', { name: '確定', exact: true });
    await input('antennaId').getByRole('option', { name: 'WifiLab' }).waitFor({ state: 'attached' });
    assert.equal(await input('antennaId').getByRole('option', { name: 'OfficeAP' }).count(), 0);
    assert.equal(await input('txPower').inputValue(), '250');
    assert.equal(await input('centerFrequency').inputValue(), '2110');
    assert.equal(await input('ulFrequency').inputValue(), '1980');
    await input('ulFrequency').fill('2110');
    await confirm.click();
    await modal.locator('[role="alert"]').filter({ hasText: '1920' }).waitFor();
    await input('centerFrequency').fill('2145');
    await input('ulFrequency').fill('1955');
    await confirm.click();
    await modal.waitFor({ state: 'hidden' });
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    const saved = requests.findLast(item => item.body?.action === 'update').body.bsList.defaultBs[0];
    const { dl, ul } = saved.params.duplex.fddParam;
    assert.deepEqual([saved.params.band, saved.txPower, saved.powerUnit], ['n1', 250, 'mw']);
    assert.deepEqual([dl.frequency, dl.scs, dl.bandwidth, ul.frequency, ul.scs, ul.bandwidth], [2145, 15, 5, 1955, 30, 10]);
    const [antenna] = saved.antenna;
    assert.deepEqual([antenna.id, antenna.modelId, antenna.gain, antenna.dlFrequency, antenna.ulFrequency], [4, 21, 7, 2145, 1955]);
    assert.deepEqual(errors, []);
    console.log('PASS historical n1 FDD, invalid uplink, unit conversion, protocol filter and stored antenna settings');
  } finally {
    await page.close();
  }
}

async function verifyDeviceSettings(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin, { enableRis: true });
  settings.deviceCatalog = true;
  settings.risCatalog = [
    { id: 0, risName: 'Invalid' }, { risName: 'Missing' },
    { id: 71, risName: 'Fixture RIS A' }, { id: 81, risName: 'Fixture RIS B' },
  ];
  const profileOwners = [];
  page.on('request', req => {
    const owner = new URL(req.url()).pathname.match(/^\/api\/getRisProfiles\/([^/]+)\//);
    if (owner) profileOwners.push(owner[1]);
  });
  const modal = name => page.locator(`app-${name}-settings-modal .modal-overlay`);
  const field = (dialog, name) => dialog.locator(`[formcontrolname="${name}"]`);
  const close = (dialog, name) => dialog.getByRole('button', { name, exact: true }).click();
  const read = (list, id) => page.evaluate(({ list, id }) => window.__editScene.fieldDomainStore.snapshot[list].find(row => row.id === id), { list, id });
  const open = async (list, id, action, dialog) => {
    await page.evaluate(({ list, id, action }) => {
      const editor = window.__editScene;
      const row = editor.fieldDomainStore.snapshot[list].find(row => row.id === id);
      editor.clearCurrentSelection();
      editor.onFieldCardSelect({ kind: row.category, sectionId: list, rowId: id });
      const selected = editor.sceneObjectRegistry.get(id);
      editor.selectionVisuals.selectedMesh = selected.rootMesh ?? selected.ownerNode;
      editor.onMenuAction(action);
    }, { list, id, action });
    await dialog.waitFor();
  };
  const save = async () => {
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    return requests.findLast(item => item.body?.action === 'update').body;
  };
  try {
    await openEditor(page, origin, '5G');
    await page.evaluate(() => window.__editScene.handleRightPanelChange('task'));
    await page.locator('app-edit-task-panel').getByText('以整體場域為主進行規劃', { exact: true }).click();
    await page.locator('app-right-sidebar .rs-icon-btn.active').click();
    const ids = await page.evaluate(async () => {
      const editor = window.__editScene;
      const at = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 2]);
      editor.spawnStandardAntennaProceduralAt(at(30, 40), 'ground', true);
      editor.spawnBaseStationPlaceableMarkerAt(at(45, 55), 'ground');
      await editor.spawnRISAt(at(65, 70), 'ground');
      editor.spawnRisPlaceableMarkerAt(at(80, 85), 'ground');
      const store = editor.fieldDomainStore.snapshot;
      return Object.fromEntries(['existingBs', 'candidateBs', 'intelligentPanels', 'candidateRis'].map(key => [key, store[key][0].id]));
    });
    const bs = modal('existing-bs');
    const original = await read('existingBs', ids.existingBs);
    await open('existingBs', ids.existingBs, 'bsParams', bs);
    await field(bs, 'antennaId').getByRole('option', { name: 'Fixture antenna' }).waitFor({ state: 'attached' });
    await field(bs, 'txPower').fill('37');
    await close(bs, '取消');
    assert.deepEqual(await read('existingBs', ids.existingBs), original);
    await open('existingBs', ids.existingBs, 'bsParams', bs);
    await field(bs, 'txPower').fill('37');
    await close(bs, '確定');
    await bs.waitFor({ state: 'hidden' });
    const savedBs = await read('existingBs', ids.existingBs);
    assert.deepEqual([savedBs.txPower, savedBs.radioConfig.txPower], [37, 37]);
    const beforeDraft = await save();

    const antenna = modal('antenna');
    await open('existingBs', ids.existingBs, 'antennaParams', antenna);
    await field(antenna, 'gain').fill('17');
    await close(antenna, '確定');
    await open('existingBs', ids.existingBs, 'antennaParams', antenna);
    assert.equal(await field(antenna, 'gain').inputValue(), '17');
    await field(antenna, 'gain').fill('29');
    await close(antenna, '取消');
    await open('existingBs', ids.existingBs, 'antennaParams', antenna);
    assert.equal(await field(antenna, 'gain').inputValue(), '17');
    await close(antenna, '取消');
    assert.equal((await read('existingBs', ids.existingBs)).txPower, savedBs.txPower);
    const first = (await save()).bsList.defaultBs[0].antenna[0];
    assert.deepEqual(first, { ...beforeDraft.bsList.defaultBs[0].antenna[0], gain: 17 });
    await open('existingBs', ids.existingBs, 'addAntenna', antenna);
    await field(antenna, 'gain').fill('12');
    await antenna.locator('input[value=custom]').check();
    await antenna.locator('#antenna-theta').fill('16');
    await antenna.locator('#antenna-phi').fill('337');
    await close(antenna, '確定');
    await open('existingBs', ids.existingBs, 'antennaParams', antenna);
    await antenna.locator('select:not([formcontrolname])').selectOption('2');
    assert.equal(await antenna.locator('#antenna-theta').inputValue(), '16');
    await field(antenna, 'gain').fill('14');
    await close(antenna, '確定');
    const editedList = (await save()).bsList.defaultBs[0].antenna;
    assert.deepEqual(editedList[0], first);
    assert.equal(editedList[1].gain, 14);
    assert.deepEqual(editedList[1].angle, { thetaDeg: 16, phiDeg: 337, fixed: true });
    await open('candidateBs', ids.candidateBs, 'antennaParams', antenna);
    await field(antenna, 'installation').selectOption({ label: '吸頂' });
    await close(antenna, '確定');
    assert.equal((await read('candidateBs', ids.candidateBs)).installation, 'Ceiling');

    const ris = modal('intelligent-panel');
    for (const list of ['intelligentPanels', 'candidateRis']) {
      await open(list, ids[list], 'risParams', ris);
      const models = field(ris, 'risId');
      await models.locator('option').filter({ hasText: 'Fixture RIS B' }).waitFor({ state: 'attached' });
      assert.deepEqual((await models.locator('option:not([disabled])').allTextContents()).map(s => s.trim()),
        ['Fixture RIS A', 'Fixture RIS B'], 'F31 only valid RIS ids are selectable');
      await field(ris, 'risId').selectOption({ label: 'Fixture RIS B' });
      if (list === 'intelligentPanels') {
        await field(ris, 'profileId').selectOption({ label: 'Fixture profile 82' });
        await field(ris, 'installHorizontalAngle').fill('12');
        await field(ris, 'installVerticalAngle').fill('8');
      } else {
        await page.waitForFunction(() => window.ng.getComponent(document.querySelector('app-intelligent-panel-settings-modal')).form.get('profileId').value === 82);
        await field(ris, 'installation').selectOption({ label: '吸頂' });
      }
      await close(ris, '確定');
      const row = await read(list, ids[list]);
      assert.deepEqual([row.risID, row.risId, row.profileID, row.profileId], [81, 81, 82, 82]);
      if (list === 'intelligentPanels') {
        assert.deepEqual([row.insHorizontal, row.installHorizontalAngle, row.insVertical, row.installVerticalAngle], [12, 12, 8, 8]);
      } else {
        assert.equal(row.installation, 'Ceiling');
      }
    }
    const saved = await save();
    assert.deepEqual(saved.risList.defaultRis.map(row => [row.modelId, row.profileId, row.angle.phiDeg, row.angle.thetaDeg]), [[81, 82, 348, 98]]);
    assert.deepEqual(errors, []);
    assert.equal(saved.risList.candidateRis[0].angle.thetaDeg, 180);
    assert.ok(profileOwners.includes('81'));
    assert.ok(profileOwners.every(id => ['71', '81'].includes(id)), 'never request a profile for a placeholder id');
    console.log('GIS device dialogs persist antenna edits and selected RIS models, profiles and angles');
  } finally {
    await page.close();
  }
}

async function openFieldNetworkSelect(page) {
  const field = page.locator('app-edit-field-panel');
  await field.waitFor();
  const network = field.locator('.field-line').filter({ has: page.getByText('網路種類', { exact: true }) }).locator('select');
  if (!(await network.isVisible())) {
    await field.getByRole('button', { name: /場域基本資訊/ }).click();
  }
  return network;
}

async function verifyConfirmedRequirements(browser, origin) {
  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  const longName = '戶外全向天線－' + '北區研究園區'.repeat(20) + '終點';
  const names = ['短天線', longName];
  settings.deviceCatalog = true;
  settings.antennas = names.map((antennaName, i) => ({
    antennaName, antennaID: 21 + i, antennaType: 'omnidirectional', property: 'default', protocol: '5G',
  }));
  const station = { id: 19, protocol: '5G', position: { latitude: 24.7741, longitude: 121.0443, heightM: 17 },
    antenna: [{ position: { coordinate: { latitude: 24.7746, longitude: 121.0451, heightM: 29 } } }, { id: 22 }] };
  const ap = { id: 8, floorId: 3, position: [70, 80, 3], color: ['#348901'],
    params: { txPower: 17, wifiProtocol: '802.11ax', channel: '44' },
    antenna: [{ id: 2, modelId: 55, floorId: 3, installation: 'Hanging',
      position: { latitude: 24.77412, longitude: 121.04456, heightM: 7 }, gain: 14, dlFrequency: 5220, ulFrequency: 5220 }] };
  const legacyAp = { id: 7, protocol: 'wi-fi', position: [40, 50, 6], params: { txPower: 13, channel: '36' } };
  const history = {
    metadata: { taskId: 'legacy-radio', taskName: '歷史無線場域', sessionId: 'fixture', result: 1 },
    result: 1,
    input: { isSimulation: true, map: { protocol: '5G', length: 240, width: 130 },
      bsList: { defaultBs: [station, legacyAp] }, apList: { defaultAp: [ap] } },
    output: { pathLoss: { '5g': { chosenBsList: { defaultBs: [station, legacyAp] }, chosenApList: { defaultAp: [ap] },
      ueCon: { perBsUeConnection: [2, 3] }, ueTpt: { dlTptIndividualBs: [15, 24] },
      ueConnection: { ueConnectionPerAp: [99] }, ueThroughput: { perAp: { dl: [999] } } }, wifi: {} } },
  };
  settings.storedResult = history;
  const sidebar = page.locator('app-right-sidebar');
  const panelButton = title => sidebar.locator('button[title="' + title + '"]');
  try {
    await openEditor(page, origin, '5G', '歷史無線場域', '', { history });
    const radioState = () => page.evaluate(() => {
      const c = window.__editScene;
      return c.fieldDomainStore.snapshot.existingBs.map(row => ({
        id: row.id, ap: row.protocol === 'Wi-Fi', visible: c.sceneObjectRegistry.get(row.id).ownerNode.isEnabled(),
        tx: row.txPower, channel: row.wifiChannel,
      }));
    });
    const radios = await radioState();
    assert.deepEqual(radios.map(row => [row.ap, row.visible]), [[false, true], [true, false], [true, false]]);
    assert.equal(radios[0].id, 'antenna_019');
    const bar = page.locator('app-top-bar');
    await bar.getByRole('button', { name: 'menu', exact: true }).click();
    await bar.getByRole('button', { name: '天線管理', exact: true }).click();
    const manager = bar.locator('app-antenna-manage-modal');
    for (const name of names) {
      const label = manager.locator('.antenna-name').filter({ hasText: name });
      await label.hover();
      assert.equal(await label.getAttribute('title'), name);
      assert.deepEqual(await label.evaluate(el => [el.textContent.trim(), getComputedStyle(el).textOverflow, el.scrollWidth > el.clientWidth]),
        [name, 'ellipsis', name === longName]);
    }
    assert.equal(await manager.getByText('全向', { exact: true }).count(), 2);
    await manager.locator('.close-btn').click();
    await bar.locator('app-topbar-panel').getByRole('button', { name: 'close', exact: true }).click();

    await panelButton('場域設定').click();
    const field = page.locator('app-edit-field-panel');
    const network = await openFieldNetworkSelect(page);
    const dimensions = field.locator('.field-size-item');
    assert.deepEqual(await dimensions.locator('.field-size-tag').allTextContents(), ['長', '寬']);
    for (const row of await dimensions.all()) assert.match(await row.innerText(), /[\d.]+\s*公尺/);
    await field.getByRole('button', { name: /場域內既有基站與天線位置/ }).click();
    assert.equal(await field.locator('.simple-item').count(), 1);
    await field.locator('.simple-item .settings-btn').click();
    const modal = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
    const antennas = modal.locator('select[formcontrolname="antennaId"]');
    for (const name of [longName, names[0]]) {
      await antennas.selectOption({ label: name });
      await antennas.hover();
      assert.equal(await antennas.getAttribute('title'), name);
      assert.equal(await antennas.locator('option:checked').getAttribute('title'), name);
      const clipped = await antennas.evaluate(el => {
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = getComputedStyle(el).font;
        return [getComputedStyle(el).textOverflow, ctx.measureText(el.selectedOptions[0].textContent.trim()).width > el.clientWidth];
      });
      assert.deepEqual(clipped, ['ellipsis', name === longName]);
    }
    await modal.getByRole('button', { name: '取消', exact: true }).click();
    await network.selectOption({ label: '5G + Wi-Fi' });
    assert.deepEqual(await radioState(), radios.map(row => ({ ...row, visible: true })));
    await network.selectOption({ label: '5G' });
    assert.deepEqual(await radioState(), radios);
    await panelButton('場域設定').click();

    await page.evaluate(() => {
      const c = window.__editScene;
      c.spawnObstaclePrimitiveAt('sphere', window.__gisTestCoordinates.worldPoint([80, 90, 0]), 'ground');
      c.setCoordInputMode('relative');
    });
    await page.getByRole('button', { name: '運算結果', exact: true }).click();
    await page.locator('app-banner').getByRole('button', { name: '儲存結果', exact: true }).waitFor();
    const distribution = page.locator('app-banner select').filter({ has: page.locator('option[value="sinr"]') });
    assert.deepEqual(await distribution.locator('option').allTextContents(),
      ['訊號品質', '訊號覆蓋圖', '訊號強度', '上行傳輸速率', '下行傳輸速率']);
    await panelButton('場域物件').click();
    const cards = sidebar.locator('.object-card');
    await cards.first().waitFor();
    assert.equal(await cards.count(), 1);
    const positions = await cards.locator('.info-item').evaluateAll(items => items
      .map(el => [el.querySelector('.label').textContent.trim(), el.querySelector('.value').textContent.trim()])
      .filter(([label]) => label.endsWith('位置')));
    assert.deepEqual(positions, [
      ['基站位置', '經緯度 24.77410, 121.04430'], ['天線 1 位置', '經緯度 24.77460, 121.04510'],
      ['天線 22 位置', '經緯度 24.77410, 121.04430'],
    ]);
    assert.deepEqual(await page.evaluate(() => window.__editScene.resultProtocolOptions), ['5G']);
    const performance = await sidebar.evaluate(el => window.ng.getComponent(el).data.bsTptList());
    assert.deepEqual(performance.map(row => [row.ueCount, row.totalDl]), [[2, '15 Mbps']]);
    assert.deepEqual(await radioState(), radios);
    await panelButton('場域設定').click();
    const size = sidebar.locator('.info-item').filter({ has: page.getByText('場域尺寸', { exact: true }) });
    assert.equal((await size.locator('.value').innerText()).trim(), '長 240 公尺 × 寬 130 公尺');
    const hoverObject = kind => page.evaluate(kind => {
      const c = window.__editScene;
      const scene = c.scene;
      const id = kind === 'obstacle' ? c.fieldDomainStore.snapshot.obstacles.at(-1).id : c.fieldDomainStore.snapshot.existingBs[0].id;
      const entry = c.sceneObjectRegistry.get(id);
      const role = { bs: 'pole', antenna: 'panel' }[kind];
      const mesh = role ? entry.ownerNode.getChildMeshes(false).find(m => m.metadata?.role === role) : entry.ownerNode;
      const original = scene.pick;
      try {
        scene.pick = (_x, _y, accepts) => ({ hit: true, pickedMesh: accepts(mesh) ? mesh : null });
        scene.onPointerObservable.notifyObservers({ type: 4, event: new PointerEvent('pointermove', { clientX: 480, clientY: 340 }) });
        return [c.heatmapTooltip().visible, c.heatmapTooltip().tooltipKind];
      } finally { scene.pick = original; }
    }, kind);
    for (const [kind, expected] of [['bs', positions.slice(0, 1)], ['antenna', positions.slice(1)]]) {
      assert.deepEqual(await hoverObject(kind), [true, kind]);
      const tooltipPositions = await page.locator('.heatmap-tooltip .tooltip-row').evaluateAll(rows => rows
        .map(row => [row.querySelector('.label').textContent.trim(), row.querySelector('.value').textContent.trim()])
        .filter(([, value]) => value.includes('經緯度')));
      assert.deepEqual(tooltipPositions, expected);
    }
    assert.equal((await hoverObject('obstacle'))[0], false);
    await page.locator('.heatmap-tooltip').waitFor({ state: 'hidden' });
    await page.evaluate(() => window.__editScene.onBackToEditMode());
    await page.getByRole('button', { name: '開始運算', exact: true }).click();
    await page.locator('app-banner').getByRole('button', { name: '儲存結果', exact: true }).waitFor();
    const saved = requests.findLast(req => req.endpoint === '/api/storeTask').body;
    assert.deepEqual([saved.action, saved.taskId], ['storeAsCopy', '']);
    assert.deepEqual(saved.apList.defaultAp.map(row => row.id), [8, 7]);
    const retained = saved.apList.defaultAp[0];
    assert.deepEqual([retained.floorId, retained.color], [3, ap.color]);
    assert.deepEqual(retained.antenna[0], { ...ap.antenna[0], angle: { thetaDeg: 0, phiDeg: 0, fixed: false } });
    assert.deepEqual(saved.apList.defaultAp.map(row => [row.params.channel, row.params.txPower ?? row.txPower]).sort(),
      [['36', 13], ['44', 17]]);
    const simulation = requests.findLast(req => req.endpoint === '/api/simulation').body;
    assert.equal(simulation.taskId, 'copy-C');
    assert.deepEqual(simulation.apList.defaultAp, []);
    assert.deepEqual(await radioState(), radios);
    assert.deepEqual(errors, []);
    console.log('PASS historical 5G visibility and retention, station and antenna GPS, obstacle hover, antenna labels and field dimensions');
  } finally {
    await page.close();
  }
}

async function verifyGisNetworkPlacement(browser, origin, enableRis) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin, { enableRis });
  settings.buildings = [{
    type: 'way', id: 240, tags: { building: 'yes', height: '9' },
    geometry: [
      [24.774, 121.0444], [24.774, 121.0448], [24.7744, 121.0448], [24.7744, 121.0444], [24.774, 121.0444],
    ].map(([lat, lon]) => ({ lat, lon })),
  }];
  const tool = name => page.locator('.leftsidepatal-btn').filter({ has: page.getByText(name, { exact: true }) });
  const right = name => page.locator(`app-right-sidebar button[title="${name}"]`);
  const fiveG = tool('5G基站');
  const wifi = tool('Wi-Fi 無線基地台（AP）');
  const ris = tool('智慧反射面板');
  const candidateBs = tool('可放置基站位置');
  const candidateRis = tool('可放置RIS位置');
  const stationState = () => page.evaluate(() => {
    const editor = window.__editScene;
    const { existingBs, candidateBs, candidateRis } = editor.fieldDomainStore.snapshot;
    const candidateIds = [...candidateBs, ...candidateRis].map(row => row.id);
    return {
      network: editor.fieldSettingsState.networkType,
      stations: existingBs.map(row => {
        const { ownerNode } = editor.sceneObjectRegistry.get(row.id);
        const surface = ownerNode.metadata.placedOn ?? ownerNode.getChildMeshes(false).find(mesh => mesh.metadata?.placedOn)?.metadata.placedOn;
        return { id: row.id, owner: ownerNode.uniqueId, surface, height: row.z, visible: ownerNode.isEnabled() };
      }),
      candidateIds,
      visibleCandidateIds: candidateIds.filter(id => {
        const owner = editor.sceneObjectRegistry.get(id)?.ownerNode;
        return owner && !owner.isDisposed();
      }),
    };
  });
  const hit = surface => page.evaluate(surface => {
    const editor = window.__editScene;
    const { scene, floorMesh } = editor;
    const pickedMesh = surface === 'building' ? scene.meshes.find(mesh => mesh.metadata?.type === 'building') : floorMesh;
    if (!pickedMesh) throw Error(`Missing ${surface} for the placement fixture`);
    pickedMesh.computeWorldMatrix(true);
    const bounds = pickedMesh.getBoundingInfo().boundingBox;
    const pickedPoint = surface === 'building' ? bounds.centerWorld.clone() : window.__gisTestCoordinates.worldPoint([23, 47, 0]);
    if (surface === 'building') pickedPoint.y = bounds.maximumWorld.y;
    const originalPick = scene.pick;
    try {
      scene.pick = () => ({ hit: true, pickedMesh, pickedPoint });
      scene.onPointerObservable.notifyObservers({ type: 1, event: new PointerEvent('pointerdown', { button: 0 }), pickInfo: null });
    } finally {
      scene.pick = originalPick;
    }
    return pickedPoint.y;
  }, surface);

  try {
    await openEditor(page, origin, '5G+WiFi');
    await page.locator('app-left-sidebar button[title="通訊元件"]').click();
    await fiveG.waitFor();
    await wifi.waitFor();
    assert.equal(await ris.count(), Number(enableRis));
    assert.equal(await candidateBs.count(), 0);
    assert.equal(await candidateRis.count(), 0);

    if (!enableRis) {
      await right('規劃目標').click();
      await page.locator('app-edit-task-panel').getByText('以整體場域為主進行規劃', { exact: true }).click();
      await candidateBs.waitFor();
      assert.equal(await candidateRis.count(), 0);
      assert.equal(await ris.count(), 0);
      assert.deepEqual(errors, []);
      console.log('GIS hides both RIS tools without the RIS license, including in planning mode');
      return;
    }

    await fiveG.click();
    assert.equal(await fiveG.evaluate(button => button.classList.contains('active')), true);
    await fiveG.click();
    assert.equal(await fiveG.evaluate(button => button.classList.contains('active')), false);
    await hit('ground');
    assert.equal((await stationState()).stations.length, 0);
    await fiveG.click();
    await hit('ground');
    await page.waitForFunction(() => window.__editScene.fieldDomainStore.snapshot.existingBs.length === 1);
    await hit('ground');
    assert.equal((await stationState()).stations.length, 1);
    await wifi.click();
    assert.ok(await hit('building') > 0);
    await page.waitForFunction(() => window.__editScene.fieldDomainStore.snapshot.existingBs.length === 2);
    const original = await stationState();
    assert.deepEqual(original.stations.map(station => station.surface), ['ground', 'building']);
    assert.ok(original.stations[1].height > original.stations[0].height);

    await fiveG.click();
    await right('場域設定').click();
    const network = await openFieldNetworkSelect(page);
    const change = page.locator('.planner-modal-card').filter({ hasText: '座 5G 基站並保留 AP' });
    await page.evaluate(() => { window.__editScene.fieldSettingsState.defaultPathLossModel = { '5g': 27, wifi: 28 }; });
    await network.selectOption({ label: 'Wi-Fi' });
    await change.getByRole('button', { name: '取消', exact: true }).click();
    await page.waitForFunction(() => window.__editScene.fieldSettingsState.networkType === '5G+WiFi');
    assert.deepEqual(await page.evaluate(() => window.__editScene.fieldSettingsState.defaultPathLossModel), { '5g': 27, wifi: 28 });
    assert.deepEqual(await stationState(), original);
    assert.equal(await fiveG.evaluate(button => button.classList.contains('active')), true);
    await network.selectOption({ label: 'Wi-Fi' });
    await change.getByRole('button', { name: '確定', exact: true }).click();
    await page.waitForFunction(() => window.__editScene.fieldDomainStore.snapshot.existingBs.length === 1);
    assert.deepEqual(await stationState(), { ...original, network: 'WiFi', stations: [original.stations[1]] });
    assert.equal(await fiveG.count(), 0);
    await wifi.waitFor();
    assert.equal(await page.locator('.leftsidepatal-btn.active').count(), 0);

    await network.selectOption({ label: '5G + Wi-Fi' });
    await fiveG.waitFor();
    assert.equal(await change.count(), 0, 'a switch to dual mode keeps all compatible devices without prompting');
    await fiveG.click();
    await hit('ground');
    await page.waitForFunction(() => window.__editScene.fieldDomainStore.snapshot.existingBs.length === 2);
    const dual = await stationState();
    assert.equal(dual.network, '5G+WiFi');
    assert.deepEqual(dual.stations[0], original.stations[1]);
    await wifi.click();
    await network.selectOption({ label: '5G' });
    await wifi.waitFor({ state: 'detached' });
    assert.equal(await change.count(), 0);
    assert.deepEqual(await stationState(), { ...dual, network: '5G', stations: [{ ...dual.stations[0], visible: false }, dual.stations[1]] });
    const listedStations = () => page.locator('app-edit-field-panel').evaluate(element =>
      window.ng.getComponent(element).existingBsList.map(row => row.id));
    assert.deepEqual(await listedStations(), [dual.stations[1].id]);
    assert.equal(await wifi.count(), 0);
    assert.equal(await page.locator('.leftsidepatal-btn.active').count(), 0);
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    const saved5G = requests.findLast(item => item.endpoint === '/api/storeTask' && item.body.action === 'update')?.body;
    assert.equal(saved5G.bsList.defaultBs.length, 1);
    assert.equal(saved5G.apList.defaultAp.length, 1);
    await network.selectOption({ label: '5G + Wi-Fi' });
    await wifi.waitFor();
    assert.deepEqual(await stationState(), dual, 'switching back restores the same AP mesh, height and identity');
    assert.deepEqual(await listedStations(), dual.stations.map(row => row.id));

    await right('規劃目標').click();
    const task = page.locator('app-edit-task-panel');
    const planning = task.getByText('以整體場域為主進行規劃', { exact: true });
    await planning.click();
    for (const candidate of [candidateBs, candidateRis]) {
      await candidate.click();
      await hit('ground');
    }
    const planned = await stationState();
    assert.equal(planned.candidateIds.length, 2);
    assert.deepEqual(planned.visibleCandidateIds, planned.candidateIds);
    await candidateRis.click();
    const simulation = task.getByText('進行現有場域訊號模擬', { exact: true });
    const removeCandidates = page.locator('.planner-modal-card').filter({ hasText: '是否繼續執行' });
    await simulation.click();
    await removeCandidates.getByRole('button', { name: '取消', exact: true }).click();
    await removeCandidates.waitFor({ state: 'hidden' });
    assert.deepEqual(await stationState(), planned);
    assert.equal(await candidateRis.evaluate(button => button.classList.contains('active')), true);
    await simulation.click();
    await removeCandidates.getByRole('button', { name: '確定', exact: true }).click();
    await page.waitForFunction(() => window.__editScene.goalMode === 'simulation');
    assert.deepEqual(await stationState(), { ...planned, visibleCandidateIds: [] });
    assert.equal(await candidateBs.count(), 0);
    assert.equal(await candidateRis.count(), 0);
    await planning.click();
    await candidateRis.waitFor();
    assert.deepEqual(await stationState(), { ...planned, visibleCandidateIds: [] });
    assert.deepEqual(errors, []);
    console.log('GIS placement buttons toggle and consume a click, and confirmed network and goal changes preserve compatible objects');
  } finally {
    await page.close();
  }
}

async function verifyRightSidebarPanels(browser, origin) {
  const { page, errors } = await browserFixture(browser, origin);
  try {
    await openEditor(page, origin, '5G');
    const sidebar = page.locator('app-right-sidebar');
    const panel = sidebar.locator('.right-panel');
    const fieldButton = sidebar.locator('button[title="場域設定"]');
    for (const [title, selector] of [
      ['檔案', 'app-edit-file-panel'],
      ['規劃目標', 'app-edit-task-panel'],
      ['場域設定', 'app-edit-field-panel'],
    ]) {
      const button = sidebar.locator(`button[title="${title}"]`);
      await button.click();
      await panel.locator(selector).waitFor();
      assert.equal(await sidebar.locator('button.active').getAttribute('title'), title);
      await button.click();
      await panel.waitFor({ state: 'hidden' });
    }

    const rowId = await page.evaluate(async () => {
      const editor = window.__editScene;
      await editor.sceneRuntime.models.ensure('terminal');
      editor.spawnTerminalAt(window.__gisTestCoordinates.worldPoint([24, 36, 0]), 'ground');
      const terminal = editor.fieldDomainStore.snapshot.ueList.at(-1);
      const owner = editor.sceneObjectRegistry.get(terminal.id).ownerNode;
      const pickedMesh = owner.getChildMeshes(false).find(mesh => mesh.getTotalVertices() > 0) ?? owner;
      const { scene } = editor;
      const canvas = editor.renderCanvas.nativeElement;
      const bounds = canvas.getBoundingClientRect();
      const pick = scene.pick;
      const multiPick = scene.multiPickWithRay;
      const pointer = (receiver, type) => receiver.dispatchEvent(new PointerEvent(type, {
        pointerId: 92, pointerType: 'mouse', button: 2, clientX: bounds.left + 32, clientY: bounds.top + 24,
        bubbles: true, cancelable: true,
      }));
      try {
        scene.pick = () => ({ hit: true, pickedMesh });
        scene.multiPickWithRay = () => [{ hit: true, pickedMesh, distance: 1 }];
        pointer(canvas, 'pointerdown');
        pointer(window, 'pointerup');
      } finally {
        scene.pick = pick;
        scene.multiPickWithRay = multiPick;
      }
      return terminal.id;
    });

    const menu = page.locator('.floating-menu');
    const header = menu.locator('.menu-header');
    await menu.waitFor();
    const before = await header.boundingBox();
    await page.mouse.move(before.x + 12, before.y + 8);
    await page.mouse.down();
    await page.mouse.move(before.x + 180, before.y + 82);
    await page.mouse.up();
    const after = await header.boundingBox();
    assert.ok(after.x > before.x && after.y > before.y, 'dragging the header moves the menu');
    await page.mouse.move(850, 450);
    assert.deepEqual(await header.boundingBox(), after, 'mouse movement stops changing the menu after release');
    await sidebar.locator('button[title="檔案"]').click();
    await panel.locator('app-edit-file-panel').waitFor();
    await page.mouse.move(after.x + 12, after.y + 8);
    await page.mouse.down();
    await page.mouse.move(1260, 780);
    await page.mouse.up();
    const clamped = await menu.boundingBox();
    const panelBounds = await panel.boundingBox();
    assert.ok(clamped.x + clamped.width <= panelBounds.x - 11, 'dragged menu clears the right panel');

    await menu.getByText('接收功率', { exact: true }).click();
    const terminalModal = panel.locator('app-edit-field-panel app-ue-settings-modal');
    await terminalModal.getByText(`ID：${rowId}`, { exact: true }).waitFor();
    assert.equal(await sidebar.locator('button.active').getAttribute('title'), '場域設定');
    await terminalModal.getByRole('button', { name: '取消' }).click();
    await fieldButton.click();
    await panel.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('GIS right sidebar opens all three edit panels and follows scene-selected terminal settings');
  } finally {
    await page.close();
  }
}

async function verifyAutosaveLifecycle(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin);
  const stores = () => requests.filter(request => request.endpoint === '/api/storeTask');
  let release;
  try {
    await page.addInitScript(() => {
      const timers = new Map();
      const set = window.setInterval.bind(window);
      const clear = window.clearInterval.bind(window);
      window.setInterval = (callback, interval, ...args) => {
        const id = set(callback, interval, ...args);
        if (interval === 300000) timers.set(id, () => callback(...args));
        return id;
      };
      window.clearInterval = id => {
        timers.delete(id);
        clear(id);
      };
      window.autosaveFixture = { timers, tick: () => [...timers.values()].forEach(callback => callback()) };
    });
    await openEditor(page, origin, '5G');
    await page.waitForFunction(() => window.autosaveFixture.timers.size === 1);
    const tick = () => page.evaluate(() => window.autosaveFixture.tick());
    const idle = () => page.waitForFunction(() => !window.__editScene.taskWorkflow.busy);
    const initialCount = stores().length;
    await tick();
    await idle();
    assert.equal(stores().length, initialCount, 'unchanged project is skipped');
    await page.evaluate(async () => {
      const editor = window.__editScene;
      editor.fieldDomainStore.addUe({ x: 9, y: 8, z: 1 });
      await editor.executeStoreTask('update');
    });
    await tick();
    await idle();
    assert.equal(stores().length, initialCount + 1, 'manual save advances the autosave baseline');

    settings.holdUpdate = new Promise(resolve => { release = resolve; });
    await page.evaluate(() => {
      const editor = window.__editScene;
      editor.fieldDomainStore.addUe({ x: 15, y: 12, z: 1 });
      window.autosaveFinishNotices = [];
      const notify = editor.onProjectSaved.bind(editor);
      editor.onProjectSaved = (...args) => { window.autosaveFinishNotices.push(args); notify(...args); };
    });
    const update = page.waitForRequest(request => request.url().endsWith('/api/storeTask') && request.postDataJSON()?.action === 'update');
    await tick();
    assert.equal((await update).postDataJSON().ueList.length, 2);
    await page.evaluate(() => window.__editScene.router.navigate(['/project/new']));
    assert.equal(await page.evaluate(() => window.autosaveFixture.timers.size), 0);
    release();
    await tick();
    assert.equal(stores().length, initialCount + 2);
    assert.deepEqual(await page.evaluate(() => window.autosaveFinishNotices), []);
    assert.deepEqual(errors, []);
    console.log('GIS autosave shares manual save state and stops before a late response can update the page');
  } finally {
    release?.();
    await page.close();
  }
}

async function verifySaveFromFilePanel(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin);
  settings.taskNames = ['GIS Fixture', 'Already used'];
  const storeRequests = () => requests.filter(request => request.endpoint === '/api/storeTask');
  try {
    await openEditor(page, origin, '5G');
    await page.locator('app-right-sidebar button[title="檔案"]').click();
    const saveFromFile = page.locator('app-edit-file-panel').getByRole('button', { name: '儲存專案', exact: true });
    const dialog = page.locator('app-save-project-dialog');
    const name = dialog.getByLabel('專案名稱', { exact: true });
    const save = dialog.getByRole('button', { name: '儲存', exact: true });
    const acknowledge = async () => {
      const success = page.locator('.planner-modal-card').filter({ hasText: '儲存成功！' });
      await success.getByRole('button', { name: '確定', exact: true }).click();
      await success.waitFor({ state: 'hidden' });
    };

    await saveFromFile.click();
    assert.equal(await name.inputValue(), 'GIS Fixture');
    await name.fill('  Already used  ');
    await dialog.getByText('專案名稱重複', { exact: true }).waitFor();
    assert.equal(await save.isDisabled(), true);
    assert.equal(storeRequests().length, 1);
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(storeRequests().length, 1);

    await saveFromFile.click();
    await save.click();
    await acknowledge();
    await saveFromFile.click();
    settings.createId = 'project-B';
    await name.fill('  GIS From File  ');
    await dialog.getByLabel('另存新檔，保留原專案').check();
    await save.click();
    await acknowledge();

    assert.deepEqual(storeRequests().map(({ body }) => [body.action, body.taskId, body.taskName, body.sessionId]), [
      ['create', '', 'GIS Fixture', 'fixture'],
      ['update', 'project-A', 'GIS Fixture', 'fixture'],
      ['create', '', 'GIS From File', 'fixture'],
    ]);
    assert.equal(await page.evaluate(() => window.__editScene.storedTaskId), 'project-B');
    assert.equal(requests.filter(request => request.endpoint === '/api/taskNameGroupList/gis-test/fixture').length, 3);
    assert.deepEqual(errors, []);
    console.log('GIS save dialog blocks duplicate names and updates by ID and creates a separate task for Save As');
  } finally {
    await page.close();
  }
}

async function verifyConcurrentSaveConfirmation(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin);
  const namesPath = '/api/taskNameGroupList/gis-test/fixture';
  const nameRequests = () => requests.filter(request => request.endpoint === namesPath);
  const updates = () => requests.filter(request => request.body?.action === 'update');
  const pending = [];
  const delay = key => {
    let resolve;
    settings[key] = new Promise(done => { resolve = done; });
    const release = () => {
      settings[key] = undefined;
      resolve();
    };
    pending.push(release);
    return release;
  };
  try {
    await openEditor(page, origin, '5G');
    const file = page.locator('app-right-sidebar button[title="檔案"]');
    await file.click();
    const saveFromFile = page.locator('app-edit-file-panel').getByRole('button', { name: '儲存專案', exact: true });
    const dialogs = page.locator('app-save-project-dialog');
    const save = dialogs.getByRole('button', { name: '儲存', exact: true });
    const cancel = dialogs.getByRole('button', { name: '取消', exact: true });
    const acknowledge = async (type, message) => {
      const box = page.locator(`.planner-modal-card.type-${type}`).filter({ hasText: message });
      await box.getByRole('button', { name: '確定', exact: true }).click();
      await box.waitFor({ state: 'hidden' });
    };
    const success = () => acknowledge('success', '儲存成功！');

    const releaseNames = delay('holdTaskNames');
    const lookup = page.waitForRequest(req => new URL(req.url()).pathname === namesPath);
    await saveFromFile.dblclick();
    await lookup;
    assert.equal(await dialogs.count(), 0, 'name lookup still pending');
    releaseNames();
    await dialogs.first().waitFor();
    const attempts = { lookups: nameRequests().length, dialogs: await dialogs.count() };
    console.log('GIS rapid save during delayed lookup', attempts);
    assert.deepEqual(attempts, { lookups: 1, dialogs: 1 });

    await page.locator('app-edit-file-panel').getByRole('button', {
      name: '儲存專案', exact: true, includeHidden: true,
    }).evaluate(button => button.click());
    assert.equal(await dialogs.count(), 1, 'the open confirmation still owns the save operation');
    const releaseUpdate = delay('holdUpdate');
    const update = page.waitForRequest(req => new URL(req.url()).pathname === '/api/storeTask' && req.postDataJSON().action === 'update');
    await save.click();
    await update;
    await dialogs.waitFor({ state: 'hidden' });
    await saveFromFile.dblclick();
    releaseUpdate();
    await success();
    assert.equal(nameRequests().length, 1);
    assert.equal(updates().length, 1);

    await saveFromFile.click();
    await cancel.click();
    await dialogs.waitFor({ state: 'hidden' });
    assert.equal(updates().length, 1);

    settings.taskNamesStatus = 503;
    await saveFromFile.click();
    await acknowledge('error', '無法查詢專案名稱，請稍後再試。');
    assert.equal(await dialogs.count(), 0);
    assert.equal(updates().length, 1);
    settings.taskNamesStatus = undefined;

    settings.updateStatus = 503;
    await saveFromFile.click();
    await save.click();
    await acknowledge('error', '儲存');
    settings.updateStatus = undefined;
    await saveFromFile.click();
    await save.click();
    await success();
    assert.equal(updates().length, 3);

    const leave = () => page.evaluate(() => window.__editScene.router.navigate(['/project/new']));
    const releaseLateNames = delay('holdTaskNames');
    const lateLookup = page.waitForRequest(req => new URL(req.url()).pathname === namesPath);
    await saveFromFile.click();
    await lateLookup;
    await leave();
    releaseLateNames();
    assert.equal(await dialogs.count(), 0);
    settings.createId = 'project-next';
    await openEditor(page, origin, '5G', 'Next GIS', 'project-A');
    await file.click();
    await saveFromFile.click();
    await dialogs.waitFor();
    await leave();
    await dialogs.waitFor({ state: 'hidden' });
    assert.equal(updates().length, 3);

    settings.createId = 'project-final';
    await openEditor(page, origin, '5G', 'Final GIS', 'project-next');
    await file.click();
    await saveFromFile.click();
    await save.click();
    await success();
    assert.equal(updates().at(-1).body.taskId, 'project-final');
    assert.deepEqual(errors, []);
    console.log('GIS save cancel, failed lookup, failed store, and navigation release the operation');
  } finally {
    for (const release of pending) release();
    await page.close();
  }
}

async function verifyComputePrerequisites(browser, origin) {
  const { page, requests, errors } = await browserFixture(browser, origin, { enableRayTracing: true });
  try {
    await openEditor(page, origin, '5G');
    const compute = page.getByRole('button', { name: '開始運算', exact: true });
    assert.equal(await compute.isDisabled(), true);
    assert.equal(await compute.getAttribute('title'), '請先放置至少 1 個基站');
    await page.evaluate(() => window.__editScene.onStartCompute());
    assert.deepEqual(requests.filter(item => item.body).map(item => item.body.action), ['create']);
    await page.evaluate(() => {
      const editor = window.__editScene;
      const point = window.__gisTestCoordinates.worldPoint([28, 38, 0]);
      editor.spawnStandardAntennaProceduralAt(point, 'ground');
      window.ng.applyChanges(editor);
    });
    assert.equal(await compute.getAttribute('title'), '射線追蹤模式請先放置至少 1 個行動終端');
    await compute.click();
    await page.locator('.planner-modal-card').getByText('射線追蹤模式需放置行動終端，請先放置至少 1 個行動終端').waitFor();
    assert.deepEqual(requests.filter(item => item.body).map(item => item.body.action), ['create']);
    assert.deepEqual(errors, []);
    console.log('GIS compute controls require a base station and block ray tracing without a terminal');
  } finally {
    await page.close();
  }
}

async function verifyLateEditorActions(browser, origin) {
  const { page, settings, errors } = await browserFixture(browser, origin);
  const observed = [];
  const leave = () => page.evaluate(async () => {
    window.previousEditor = window.__editScene;
    await window.__editScene.router.navigate(['/project/new']);
  });
  const reopen = async (name, previousId) => {
    settings.createId = name;
    await openEditor(page, origin, '5G+WiFi', name, previousId);
  };
  const retireConfirmation = async (source, modal) => {
    await modal.getByRole('button', { name: '確定', exact: true }).waitFor();
    await leave();
    const closed = await modal.waitFor({ state: 'hidden', timeout: 1500 }).then(() => true, error => {
      if (error.name !== 'TimeoutError') throw error;
      return false;
    });
    if (!closed) {
      await modal.getByRole('button', { name: '確定', exact: true }).click();
      await modal.waitFor({ state: 'hidden' });
    }
    observed.push([source, closed, await page.evaluate(() => window.previousEditor.fieldDomainStore.snapshot.existingBs.length)]);
  };
  const observeRendering = async (source, action) => {
    await page.evaluate(() => {
      window.finishLateFrame = null;
      window.__editScene.heatmapPresentation.prepareBackendFrame = () => new Promise(resolve => {
        window.finishLateFrame = () => resolve(null);
      });
    });
    await action();
    await page.waitForFunction(() => typeof window.finishLateFrame === 'function');
    const before = await page.evaluate(() => window.__editScene.resultService.viewMode());
    await leave();
    await page.evaluate(async () => {
      window.finishLateFrame();
      await window.previousEditor.resultScene.whenIdle();
    });
    const after = await page.evaluate(() => [
      window.previousEditor.resultService.viewMode(), window.previousEditor.resultView.result === null,
    ]);
    observed.push([source, before, ...after]);
  };
  try {
    await openEditor(page, origin, '5G+WiFi');
    await placeBaseStation(page);
    await page.locator('app-right-sidebar button[title="場域設定"]').click();
    await (await openFieldNetworkSelect(page)).selectOption({ label: 'Wi-Fi' });
    await retireConfirmation('network', page.locator('.planner-modal-card').filter({ hasText: '座 5G 基站並保留 AP' }));

    await reopen('delete-project', 'project-A');
    await placeBaseStation(page);
    await page.evaluate(() => {
      const editor = window.__editScene;
      const row = editor.fieldDomainStore.snapshot.existingBs[0];
      editor.onFieldCardSelect({ kind: 'existingBs', rowId: row.id, sectionId: 'existingBs' });
      editor.onMenuAction('delete');
    });
    await retireConfirmation('delete', page.locator('.planner-modal-card').filter({ hasText: '確定要刪除' }));

    await reopen('compute-project', 'delete-project');
    await placeBaseStation(page);
    await observeRendering('new result', () => page.getByRole('button', { name: '開始運算', exact: true }).click());

    await reopen('history-project', 'compute-project');
    settings.storedResult = { metadata: { taskId: 'history-result', sessionId: 'fixture' }, output: {} };
    await page.evaluate(() => {
      const editor = window.__editScene;
      editor.taskWorkflow.restoreStoredResult('history-result', 'fixture', true);
      window.ng.applyChanges(editor);
    });
    await observeRendering('history result', () => page.getByRole('button', { name: '運算結果', exact: true }).click());

    await reopen('final-project', 'history-project');
    assert.deepEqual(await page.evaluate(() => {
      const editor = window.__editScene;
      return [editor.storedTaskId, editor.fieldSettingsState.networkType, editor.fieldDomainStore.snapshot.existingBs.length, editor.resultService.viewMode()];
    }), ['final-project', '5G+WiFi', 0, 'edit']);
    assert.deepEqual(errors, []);
    console.log('GIS late confirmations and result rendering', observed);
    assert.deepEqual(observed, [['network', true, 1], ['delete', true, 1], ['new result', 'edit', 'edit', true], ['history result', 'edit', 'edit', true]]);
  } finally {
    await page.close();
  }
}

async function verifyStoreResultConfirmation(browser, origin) {
  const { page, requests, settings, errors } = await browserFixture(browser, origin);
  const saves = () => requests.filter(request => request.endpoint === '/api/storeResult');
  const button = page.locator('app-banner').getByRole('button', { name: '儲存結果', exact: true });
  const prompt = page.locator('.planner-modal-card').filter({ hasText: '是否儲存運算結果？' });
  const accept = () => prompt.getByRole('button', { name: '確定', exact: true }).click();
  const feedback = type => page.locator(`.planner-modal-card.type-${type}`);
  const acknowledge = async type => {
    await feedback(type).getByText(type === 'error' ? '儲存結果失敗，請稍後再試。' : '運算結果儲存成功。', { exact: true }).waitFor();
    await feedback(type).getByRole('button', { name: '確定', exact: true }).click();
    await feedback(type).waitFor({ state: 'hidden' });
  };
  const twice = () => button.evaluate(control => { control.click(); control.click(); });
  const compute = async () => {
    await placeBaseStation(page);
    await page.getByRole('button', { name: '開始運算', exact: true }).click();
    await button.waitFor();
  };
  const leave = () => page.evaluate(() => window.__editScene.router.navigate(['/project/new']));
  let release;
  try {
    await openEditor(page, origin, '5G');
    await compute();
    await twice();
    await prompt.first().waitFor();
    const confirmations = await prompt.count();
    console.log('GIS result rapid save confirmations', confirmations);
    assert.equal(confirmations, 1);
    await prompt.getByRole('button', { name: '取消', exact: true }).click();
    await prompt.waitFor({ state: 'hidden' });
    assert.equal(saves().length, 0);

    settings.storeResultStatus = 503;
    await button.click();
    await accept();
    await acknowledge('error');
    assert.equal(saves().length, 1);
    settings.storeResultStatus = 200;

    settings.holdStoreResult = new Promise(resolve => { release = resolve; });
    const request = page.waitForRequest(request => new URL(request.url()).pathname === '/api/storeResult');
    await twice();
    await accept();
    await request;
    await prompt.waitFor({ state: 'hidden' });
    await twice();
    assert.equal(await prompt.count(), 0);
    assert.equal(saves().length, 2);
    release();
    await acknowledge('success');
    assert.deepEqual(saves().at(-1).body, { taskId: 'job-D', sessionId: 'fixture', userId: 'gis-test', taskName: 'GIS Fixture' });

    await button.click();
    await prompt.waitFor();
    await leave();
    await prompt.waitFor({ state: 'hidden' });
    assert.equal(saves().length, 2);
    settings.createId = 'project-next';
    settings.jobId = 'next-result';
    await openEditor(page, origin, '5G', 'Next GIS', 'project-A');
    await compute();
    settings.holdStoreResult = new Promise(resolve => { release = resolve; });
    const oldRequest = page.waitForRequest(request => new URL(request.url()).pathname === '/api/storeResult');
    await button.click();
    await accept();
    await oldRequest;
    await leave();
    settings.createId = 'project-final';
    await openEditor(page, origin, '5G', 'Final GIS', 'project-next');
    const lateCompleted = new Promise(resolve => { settings.onStoreResultSettled = resolve; });
    release();
    await lateCompleted;
    assert.equal(saves().length, 3);
    assert.equal(await feedback('success').count(), 0);
    assert.equal(await feedback('error').count(), 0);
    assert.equal(await page.getByRole('button', { name: '運算結果', exact: true }).isDisabled(), true);
    assert.deepEqual(errors, []);
    console.log('GIS result save is exclusive through confirmation and HTTP, retries after failure, and expires on navigation');
  } finally {
    release?.();
    await page.close();
  }
}

async function startEditorServer() {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Build the app first');
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return 'http://127.0.0.1:' + server.address().port;
}

async function run() {
  const origin = await startEditorServer();
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.CHROME_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    if (process.argv.includes('--request-snapshots')) {
      await verifyWifiApFloorHeight(browser, origin);
      await verifyProtocols(browser, origin);
      return;
    }
    if (process.argv.includes('--right-sidebar')) {
      await verifyRightSidebarPanels(browser, origin);
      return;
    }
    if (process.argv.includes('--confirmed-spec')) {
      await verifyConfirmedRequirements(browser, origin);
      return;
    }
    if (process.argv.includes('--store-result-confirmation')) {
      await verifyStoreResultConfirmation(browser, origin);
      return;
    }
    if (process.argv.includes('--late-actions')) {
      await verifyLateEditorActions(browser, origin);
      return;
    }
    if (process.argv.includes('--save-as')) {
      await verifySaveFromFilePanel(browser, origin);
      return;
    }
    if (process.argv.includes('--fdd-settings')) {
      await verifyFddSettings(browser, origin);
      return;
    }
    if (process.argv.includes('--device-settings')) {
      await verifyDeviceSettings(browser, origin);
      return;
    }
    if (process.argv.includes('--existing-ris-properties')) {
      await verifyExistingRisProperties(browser, origin);
      return;
    }
    if (process.argv.includes('--autosave')) {
      await verifyAutosaveLifecycle(browser, origin);
      return;
    }
    if (process.argv.includes('--network-placement')) {
      await verifyGisNetworkPlacement(browser, origin, true);
      await verifyGisNetworkPlacement(browser, origin, false);
      await verifyLateEditorActions(browser, origin);
      return;
    }
    await verifyConcurrentSaveConfirmation(browser, origin);
    if (process.argv.includes('--save-confirmation')) return;
    await verifyStoreResultConfirmation(browser, origin);
    await verifyProtocols(browser, origin);
    await verifyWifiApFloorHeight(browser, origin);
    await verifyConfirmedRequirements(browser, origin);
    await verifySwitchAndRetry(browser, origin);
    await verifySnapshotDuringSave(browser, origin);
    await verifyExistingRisProperties(browser, origin);
    await verifyDeviceSettings(browser, origin);
    await verifyFddSettings(browser, origin);
    await verifyAutosaveLifecycle(browser, origin);
    await verifyGisNetworkPlacement(browser, origin, true);
    await verifyGisNetworkPlacement(browser, origin, false);
    await verifyRightSidebarPanels(browser, origin);
    await verifySaveFromFilePanel(browser, origin);
    await verifyComputePrerequisites(browser, origin);
    await verifyLateEditorActions(browser, origin);
  } finally {
    await browser.close();
  }
}

module.exports = { browserFixture, openEditor, placeBaseStation, startEditorServer, stopEditorServer: () => server.close(), tile };
if (require.main === module) {
  run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
}
