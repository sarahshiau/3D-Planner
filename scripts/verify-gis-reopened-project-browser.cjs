const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { browserFixture, placeBaseStation, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');
const { gisHistory, openGis } = require('./planner-style-browser.cjs');

async function aimAt(page, target) {
  return page.evaluate(async ({ role, position }) => {
    const editor = window.__editScene, scene = editor.scene, engine = scene.getEngine();
    const station = editor.fieldDomainStore.snapshot.existingBs[0];
    const owner = editor.sceneObjectRegistry.get(station.id).ownerNode;
    const point = role
      ? owner.getChildMeshes().find(mesh => mesh.metadata?.role === role).getBoundingInfo().boundingBox.centerWorld
      : window.__gisTestCoordinates.worldPoint(position);
    const camera = scene.activeCamera;
    const focus = point.clone();
    if (role) focus.x += 0.1;
    const offset = role ? new point.constructor(0.25, 0.85, 1).normalize().scale(92) : new point.constructor(0, 18, 13);
    camera.position.copyFrom(focus.add(offset));
    camera.setTarget(focus);
    for (let i = 0; i < 4; i++) await new Promise(done => scene.onAfterRenderObservable.addOnce(done));
    const width = engine.getRenderWidth(), height = engine.getRenderHeight();
    const rect = engine.getRenderingCanvas().getBoundingClientRect();
    const screen = point.constructor.Project(point, scene.getTransformMatrix().constructor.Identity(),
      scene.getTransformMatrix(), camera.viewport.toGlobal(width, height));
    return { x: Math.round(rect.left + screen.x * rect.width / width), y: Math.round(rect.top + screen.y * rect.height / height) };
  }, target);
}

async function place(page, category, item, at, list, expected) {
  await page.locator('app-left-sidebar').getByTitle(category, { exact: true }).click();
  await page.locator('.leftsidepatal-btn').filter({ has: page.getByText(item, { exact: true }) }).click();
  const { x, y } = await aimAt(page, { position: at });
  await page.mouse.click(x, y);
  await page.waitForFunction(([key, count]) => window.__editScene.fieldDomainStore.snapshot[key].length === count, [list, expected]);
}

async function verify(page, settings, requests, origin) {
  const station = { id: 19, protocol: '5G', position: { xM: 10, yM: 11, heightM: 3 },
    antenna: [{ id: 3, position: { xM: 15, yM: 16, heightM: 5 } }], txPower: 24 };
  gisHistory(settings, { bsList: { defaultBs: [station] }, zValue: '[1.05]' });
  settings.storedResult.metadata.result = 1;
  settings.storedResult.output = { pathLoss: { '5G': { chosenBsList: { defaultBs: [station] } } } };
  const grid = { '1': [Array.from({ length: 28 }, () => Array(28).fill(6))] };
  await page.route(/\/api\/getHeatmap\//, route => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
    json: { pathLoss: { '5G': { sinrMap: grid } } },
  }));
  await page.clock.install();
  await page.goto(origin + '/project/new');
  await openGis(page);
  await page.waitForFunction(() => window.__editScene?.storedTaskId === 'style-project');
  await place(page, '通訊元件', '5G基站', [8, 8, 0], 'existingBs', 2);
  await place(page, '行動終端', '行動終端', [18, 15, 0], 'ueList', 1);
  await page.getByRole('button', { name: '運算結果', exact: true }).click();
  await page.waitForFunction(() => window.__editScene.resultScene.hasResult && !!window.__editScene.heatmapPresentation.hoverZ);

  const tip = page.locator('.heatmap-tooltip');
  const antennaLabel = `天線 ${station.antenna[0].id} 位置`;
  for (const [role, label, gps] of [['pole', '基站位置', '24.77410, 121.04510'], ['panel', antennaLabel, '24.77414, 121.04515']]) {
    const { x, y } = await aimAt(page, { role });
    for (const dx of [0, 1, -1]) {
      await page.mouse.move(x + dx, y);
      await tip.getByText(label, { exact: true }).waitFor({ timeout: 1500 });
      assert.match(await tip.innerText(), new RegExp('經緯度 ' + gps.replaceAll('.', '\\.')));
      assert.doesNotMatch(await tip.innerText(), /高度|相對座標/);
    }
    await page.mouse.move(x + 8, y);
    await tip.getByText('單點資訊', { exact: true }).waitFor();
  }

  const stores = () => requests.filter(r => r.endpoint === '/api/storeTask');
  assert.equal(stores().length, 0, 'opening results does not save early');
  const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/storeTask'), { timeout: 3000 });
  await page.clock.fastForward(300000);
  assert.equal((await response).status(), 200);
  const { body } = stores()[0];
  assert.deepEqual([body.action, body.taskId, body.bsList.defaultBs.length, body.ueList.length], ['storeAsCopy', '', 2, 1]);
  await page.waitForFunction(() => !window.__editScene.taskWorkflow.busy);
  assert.deepEqual(await page.evaluate(() => [window.__editScene.storedTaskId, window.__editScene.historyResultAvailable]), ['copy-C', false]);
  await page.clock.fastForward(300000);
  assert.equal(stores().length, 1, 'a clean result view never sends another project update');
}

async function verifyPlanningDraft(browser, origin) {
  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  const position = [3, 11].map(id => ({ id, xM: id, yM: 15, heightM: 3 }));
  const solverConfig = { maxDepth: 0, reflection: false, refraction: false, diffraction: false };
  const evaluationFunc = { field: { coverage: { activate: true, ratio: 0.9 } } };
  const shape = { id: 0, rotateAngle: 30, rotateCenter: { xM: 10, yM: 10 }, verticesRotated: false, radius: 0,
    vertices: [[6, 8], [14, 8], [14, 12], [6, 12]].map(([xM, yM]) => ({ xM, yM })) };
  gisHistory(settings, {
    solverConfig,
    bsList: { candidateBs: { position } },
    algorithm: { bs: { plannedCount: 1 }, ris: { plannedCount: 0 }, evaluationFunc },
    field: {
      threshold: { rsrp: -105, sinr: 0 }, defaultPathLossModel: { '5g': 27, wifi: -1 }, ueScalingFactor: 0.75,
      regionalDivision: [{ regionId: 1, floorId: 1, shape, pathLossModel: { id: 1 } }],
      subfieldList: [{ subfieldId: 2, floorId: 1, shape }],
    },
  });
  settings.storedResult.input.map.coordinateSystem = 'cartesian';
  try {
    await page.goto(origin + '/project/new');
    await openGis(page);
    await page.getByRole('button', { name: '開始規劃', exact: true }).waitFor({ timeout: 5000 });
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    const saved = requests.findLast(r => r.endpoint === '/api/storeTask').body;
    assert.deepEqual([saved.action, saved.taskId], ['update', 'style-project']);
    assert.deepEqual(saved.bsList.candidateBs.position.map(({ id, xM, yM, heightM }) => ({ id, xM, yM, heightM })), position);
    assert.equal(saved.algorithm.bs.plannedCount, 1);
    assert.deepEqual(saved.algorithm.evaluationFunc, evaluationFunc);
    assert.equal(saved.field.ueScalingFactor, 0.75);
    assert.deepEqual([saved.field.threshold.rsrp, saved.field.threshold.sinr], [-105, 0]);
    assert.equal(saved.field.defaultPathLossModel['5g'], 27);
    assert.deepEqual(saved.solverConfig, solverConfig);
    for (const area of [saved.field.regionalDivision[0], saved.field.subfieldList[0]]) {
      assert.equal(area.shape.verticesRotated, true);
      assert.equal(area.shape.rotateAngle, 30);
      assert.deepEqual(area.shape.rotateCenter, shape.rotateCenter);
      assert.deepEqual(area.shape.vertices[0], { xM: 7.5359, yM: 6.2679 });
    }
    // Replay the saved 3D input through the history API. The raw 2D flag must not leak to the second save.
    gisHistory(settings, saved);
    await page.goto(origin + '/project/new');
    await openGis(page);
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    const writes = requests.filter(r => r.endpoint === '/api/storeTask');
    assert.equal(writes.length, 2);
    const reopened = writes[1].body;
    for (const key of ['regionalDivision', 'subfieldList']) {
      assert.deepEqual(reopened.field[key][0].shape, saved.field[key][0].shape);
    }
    assert.deepEqual(reopened.algorithm, saved.algorithm);
    assert.deepEqual(reopened.bsList.candidateBs, saved.bsList.candidateBs);
    assert.deepEqual(errors, []);
    console.log('PASS reopened planning draft, two candidates, coverage, thresholds, solver, path loss and both rotated areas');
  } finally { await page.close(); }
}

async function verifyRadioConfirmation(browser, origin) {
  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  settings.deviceCatalog = true;
  settings.antennas = [[1, '5G', 'default'], [201, '5G', 'customized'], [202, '5G', 'customized'], [301, 'Wi-Fi', 'default']]
    .map(([antennaID, protocol, property]) => ({
      antennaID, protocol, property, antennaName: 'Model ' + antennaID, antennaType: 'omnidirectional',
    }));
  const position = xM => ({ xM, yM: 6, heightM: 3 });
  const antenna = [201, 202].map((modelId, i) => ({ id: i + 1, modelId, gain: 8 + i, position: position(5 + i) }));
  const defaultBs = [{ id: 1, protocol: '5G', position: position(5), txPower: 22, params: { band: 'n78' }, antenna }];
  const bands = [
    ['5G', '36', 20, 'Wi-Fi 5'], ['6G', '5', 20, 'Wi-Fi 6E'], ['900M', '1', 1, 'HaLow'],
    ['2.4G', '6', 20, 'Wi-Fi 6'], ['2.4G', '5+1', 40, 'Wi-Fi 6'],
  ];
  const defaultAp = bands.map(([band, channel, bandwidth, wifiProtocol], i) => ({
    id: 10 + i, position: position(10 + i * 3), txPower: 17, params: { band, channel, bandwidth, wifiProtocol },
    antenna: [{ id: 1, modelId: 301, gain: 4, position: position(10 + i * 3) }],
  }));
  gisHistory(settings, { bsList: { defaultBs }, apList: { defaultAp } });
  settings.storedResult.input.map.protocol = '5G + Wi-Fi';
  try {
    await page.goto(origin + '/project/new');
    await openGis(page);
    assert.equal(await page.evaluate(() => window.__editScene.fieldSettingsState.wifiBand), '5GHz');
    const dialog = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
    for (let i = 0; i <= bands.length; i++) {
      await page.evaluate(n => {
        const editor = window.__editScene;
        editor.openExistingBsSettings(editor.fieldDomainStore.snapshot.existingBs[n]);
      }, i);
      const model = dialog.locator('select[formcontrolname="antennaId"] option:checked');
      await model.filter({ hasText: i === 0 ? 'Model 201' : 'Model 301' }).waitFor({ state: 'attached', timeout: 5000 });
      await dialog.getByRole('button', { name: '確定', exact: true }).click();
      await dialog.waitFor({ state: 'hidden', timeout: 5000 });
    }
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    const saved = requests.findLast(r => r.endpoint === '/api/storeTask').body;
    assert.deepEqual(saved.bsList.defaultBs[0].antenna.map(a => [a.modelId, a.gain]), [[201, 8], [202, 9]]);
    assert.deepEqual(saved.apList.defaultAp.map(({ params: p }) => [p.band, p.channel, p.bandwidth]), bands.map(b => b.slice(0, 3)));
    assert.deepEqual(saved.apList.defaultAp.map(ap => ap.antenna[0].gain), bands.map(() => 4));
    assert.deepEqual(errors, []);
    console.log('PASS direct confirmation preserves custom antenna models and gains and mixed-band AP channels');

    // F01: switch widths on real selects, then replay the update through project history.
    const field = key => dialog.locator('select[formcontrolname="' + key + '"]');
    const selected = async key => (await field(key).locator('option:checked').innerText()).trim();
    const choices = () => field('wifiChannel').locator('option:enabled').allTextContents()
      .then(texts => texts.map(text => text.trim()));
    const confirm = dialog.getByRole('button', { name: '確定', exact: true });
    async function openAp(index) {
      await page.evaluate(n => {
        const editor = window.__editScene;
        editor.openExistingBsSettings(editor.fieldDomainStore.snapshot.existingBs[n + 1]);
      }, index);
      await dialog.waitFor({ state: 'visible' });
    }
    async function switchWidth(width) {
      await field('wifiBandwidth').selectOption({ label: String(width) });
      assert.equal(await selected('wifiChannel'), '請重新選擇通道');
      assert.ok(await confirm.isDisabled());
    }
    await openAp(0);
    await switchWidth(80);
    assert.deepEqual(await choices(), ['42', '58', '106', '122', '138', '155', '171', 'Auto-channel']);
    await field('wifiChannel').selectOption({ label: '42' });
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await openAp(0);
    assert.equal(await selected('wifiChannel'), '36');
    await confirm.click();

    await openAp(1);
    assert.equal(await selected('wifiProtocol'), 'Wi-Fi 6E');
    await switchWidth(320);
    await field('wifiChannel').selectOption({ label: '31' });
    await confirm.click();

    await openAp(2);
    await field('wifiChannel').selectOption({ label: '36' });
    await switchWidth(2);
    assert.ok(!(await choices()).includes('36'));
    await field('wifiChannel').selectOption({ label: 'Auto-channel' });
    await field('wifiBandwidth').selectOption({ label: '4' });
    assert.equal(await selected('wifiChannel'), 'Auto-channel');
    await field('wifiBandwidth').selectOption({ label: '2' });
    await confirm.click();

    await openAp(3);
    await switchWidth(40);
    const pairs = await choices();
    assert.equal(pairs.length, 19);
    assert.ok(pairs.includes('1+5') && pairs.includes('5+1') && !pairs.includes('1+4'));
    await field('wifiChannel').selectOption({ label: '1+5' });
    await field('wifiProtocol').selectOption({ label: 'Wi-Fi 7' });
    assert.equal(await selected('wifiChannel'), '1+5');
    await confirm.click();
    await page.locator('app-right-sidebar button[title="檔案"]').click();
    await page.getByRole('button', { name: '儲存專案', exact: true }).click();
    await page.locator('app-save-project-dialog').getByRole('button', { name: '儲存', exact: true }).click();
    await page.getByText('儲存成功！', { exact: true }).waitFor({ timeout: 10000 });
    const updated = requests.findLast(r => r.endpoint === '/api/storeTask').body;
    assert.equal(updated.action, 'update');
    const expected = [
      ['5G', '36', 20, 'Wi-Fi 5'], ['6G', '31', 320, 'Wi-Fi 6E'], ['900M', 'Auto-channel', 2, 'HaLow'],
      ['2.4G', '1+5', 40, 'Wi-Fi 7'], ['2.4G', '5+1', 40, 'Wi-Fi 6'],
    ];
    function assertChannels(body) {
      assert.deepEqual(body.apList.defaultAp.map(({ params: p }) => {
        assert.ok(!('frequency' in p));
        return [p.band, p.channel, p.bandwidth, p.wifiProtocol];
      }), expected);
    }
    assertChannels(updated);
    gisHistory(settings, updated);
    await page.goto(origin + '/project/new');
    await openGis(page);
    for (const [index, [, channel, width]] of expected.entries()) {
      await openAp(index);
      assert.equal(await selected('wifiBandwidth'), String(width));
      assert.equal(await selected('wifiChannel'), channel);
      await confirm.click();
    }
    const first = requests.length;
    await page.evaluate(async () => {
      const editor = window.__editScene;
      await editor.onStartCompute();
      if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
    });
    const writes = requests.slice(first).filter(r => r.endpoint === '/api/storeTask' || r.endpoint === '/api/simulation');
    assert.deepEqual(writes.map(r => r.endpoint), ['/api/storeTask', '/api/simulation']);
    for (const { body } of writes) assertChannels(body);

    // A stored result can carry the actual assigned channel in input, with the auto flag only in output.
    const resultInput = structuredClone(updated);
    const auto = resultInput.apList.defaultAp[2];
    auto.params.channel = '6';
    gisHistory(settings, resultInput);
    settings.storedResult.metadata.result = 1;
    settings.storedResult.output = { pathLoss: { 'Wi-Fi': { chosenApList: { defaultAp: [
      { id: auto.id, params: { ...auto.params, isAutoChannel: true, frequency: 905 } },
    ] } } } };
    await page.goto(origin + '/project/new');
    await openGis(page);
    await openAp(2);
    assert.equal(await selected('wifiChannel'), 'Auto-channel');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.evaluate(() => window.__editScene.executeStoreTask('storeAsCopy'));
    const copy = requests.findLast(r => r.endpoint === '/api/storeTask').body;
    assert.equal(copy.action, 'storeAsCopy');
    assertChannels(copy);
    assert.deepEqual(errors, []);
    console.log('PASS F01 AP width/channel changes, cancel, update, reopen, confirm and simulation on all four bands');
  } finally { await page.close(); }
}

async function checkRegionMeshes(page, regions, capturePath) {
  const errors = await page.evaluate(async ({ regions, capture }) => {
    const editor = window.__editScene;
    const { scene } = editor;
    const point = window.__gisTestCoordinates.worldPoint;
    const V = editor.floorMesh.position.constructor;
    const field = editor.fieldDomainStore.snapshot;
    const worldPoints = [];
    const errors = regions.map(region => {
      const row = field.regionalDivisions.find(item => item.regionID === region.regionId);
      const zone = field.zones.find(item => String(item.meshId) === row.sceneObjectId);
      const mesh = editor.sceneObjectRegistry.get(zone.id).ownerNode;
      const matrix = mesh.computeWorldMatrix(true);
      const positions = mesh.getVerticesData('position');
      const outline = region.shape.vertices.map(point);
      worldPoints.push(...outline);
      const rim = [];
      for (let i = 0; i < positions.length; i += 3) {
        rim.push(V.TransformCoordinates(V.FromArray(positions, i), matrix));
      }
      const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      if (region.shape.id === 2) {
        const radii = rim.map(p => distance(p, outline[0]));
        return Math.max(Math.abs(Math.max(...radii) - region.shape.radius),
          ...radii.map(r => Math.min(r, Math.abs(r - region.shape.radius))));
      }
      const miss = (from, to) => Math.max(...from.map(p => Math.min(...to.map(q => distance(p, q)))));
      return Math.max(miss(outline, rim), miss(rim, outline));
    });
    if (capture) {
      const target = worldPoints[0].clone();
      target.x = (Math.min(...worldPoints.map(p => p.x)) + Math.max(...worldPoints.map(p => p.x))) / 2;
      target.z = (Math.min(...worldPoints.map(p => p.z)) + Math.max(...worldPoints.map(p => p.z))) / 2;
      target.y = 5;
      scene.activeCamera.position.copyFrom(target.add(new V(0, 85, -28)));
      scene.activeCamera.setTarget(target);
      await new Promise(resolve => scene.onAfterRenderObservable.addOnce(resolve));
    }
    return errors;
  }, { regions, capture: !!capturePath });
  for (const [i, error] of errors.entries()) assert.ok(error < 0.02, `region ${regions[i].regionId} outline error ${error} m`);
  if (capturePath) await page.screenshot({ path: capturePath });
}

async function reopenAndSaveRegions(browser, origin, input, { capturePath, compute } = {}) {
  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  settings.deviceCatalog = true;
  gisHistory(settings, input);
  await page.goto(origin + '/project/new');
  await openGis(page);
  const regions = input.field.regionalDivision.map(region => ({
    ...region, shape: { ...region.shape, verticesRotated: true },
  }));
  await checkRegionMeshes(page, regions, capturePath);
  assert.equal(requests.filter(r => r.endpoint === '/api/storeTask').length, 0);
  await page.locator('app-right-sidebar button[title="檔案"]').click();
  await page.getByRole('button', { name: '儲存專案', exact: true }).click();
  const stored = page.waitForRequest(r => r.url().endsWith('/api/storeTask') && r.method() === 'POST');
  await page.locator('app-save-project-dialog').getByRole('button', { name: '儲存', exact: true }).click();
  const body = (await stored).postDataJSON();
  await page.getByText('儲存成功！', { exact: true }).waitFor();
  assert.equal(body.action, 'update');
  assert.equal(body.taskId, 'style-project');
  assert.deepEqual(body.field.regionalDivision, regions);
  if (input.map?.coordinateSystem) assert.equal(body.map.coordinateSystem, input.map.coordinateSystem);
  if (compute) {
    await page.locator('.planner-modal-card.type-success').getByRole('button', { name: '確定' }).click();
    await page.locator('app-right-sidebar button[title="檔案"]').click();
    if (!(await page.evaluate(() => window.__editScene.fieldDomainStore.snapshot.existingBs.length))) await placeBaseStation(page);
    if (input.algorithm?.evaluationFunc?.field) {
      // The archived planning example reopens in planning mode. Switch explicitly for the simulation leg.
      await page.getByRole('button', { name: '開始規劃', exact: true }).waitFor();
      await page.getByTitle('規劃目標', { exact: true }).click();
      await page.getByText('進行現有場域訊號模擬', { exact: true }).click();
      await page.locator('.planner-modal-card').filter({ hasText: '是否繼續執行' })
        .getByRole('button', { name: '確定', exact: true }).click();
      await page.waitForFunction(() => window.__editScene.goalMode === 'simulation');
      await page.locator('app-right-sidebar .rs-icon-btn.active').click();
    }
    for (const [button, endpoint] of [['開始運算', '/api/simulation'], ['開始規劃', '/api/calculate']]) {
      if (endpoint === '/api/calculate') {
        await page.getByTitle('規劃目標', { exact: true }).click();
        await page.getByText('以整體場域為主進行規劃', { exact: true }).click();
        await page.locator('app-right-sidebar .rs-icon-btn.active').click();
      }
      const submitted = page.waitForRequest(r => r.url().endsWith(endpoint) && r.method() === 'POST', { timeout: 10000 });
      const start = async () => {
        await page.getByRole('button', { name: button, exact: true }).click();
        if (endpoint === '/api/calculate') {
          await page.locator('.planner-modal-card.type-question').filter({hasText: '不會新增設備'})
            .getByRole('button', {name:'確定',exact:true}).click();
        }
      };
      const [request] = await Promise.all([submitted, start()])
        .catch(async error => {
          const messages = await page.locator('.loading-error, .planner-modal-card, [role="alert"]').allInnerTexts();
          throw new Error(`${endpoint} missing after ${button}: ${messages.join(' ')}`, { cause: error });
        });
      assert.deepEqual(request.postDataJSON().field.regionalDivision, regions, endpoint);
      await page.waitForFunction(() => !window.__editScene.isEditMode() && !window.__editScene.computeLoading);
      await page.evaluate(() => window.__editScene.onBackToEditMode());
    }
    const writes = () => requests.filter(r => r.endpoint === '/api/storeTask' || r.endpoint === '/api/calculate').length;
    const before = writes();
    await page.evaluate(() => {
      const field = window.__editScene.fieldDomainStore;
      const row = field.snapshot.regionalDivisions[0];
      field.updateRegionalDivision(row.id, { vertices: [0, 2, 1, 3].map(i => row.vertices[i]) });
    });
    await page.getByRole('button', { name: '開始規劃', exact: true }).click();
    await page.locator('.loading-error').filter({ hasText: '邊線不能交叉或向內凹' }).waitFor();
    assert.equal(writes(), before, 'invalid region stops planning before the project is saved');
  }
  assert.deepEqual(errors, []);
  await page.close();
  return body;
}

async function verifyCompatibility(browser, origin, historical) {
  const input = structuredClone(historical);
  const station = input.bsList.defaultBs[0];
  station.id = 17;
  station.antenna = [7, 2147483647].map(id => ({ ...station.antenna[0], id, modelId: 8 }));
  input.ueList[0].id = 23;
  input.slice.bsMap = { 17: input.slice.bsMap['1'] };
  input.slice.ueMap = { 23: input.slice.ueMap['1'], 2: input.slice.ueMap['2'] };
  const slice = input.slice.list.find(entry => entry.type === 'uRLLC');
  delete slice.useState;
  delete slice.bandwidth;
  for (const [msg, change] of [
    [/樓層編號 1/, bad => { bad.map.floorInfo.push({ floorId: 2, floorHeight: 9 }); bad.map.height.push({ floorId: 2, sliceHeight: [5] }); }],
    [/antenna\[0\].id.*2147483647/, bad => { bad.bsList.defaultBs[0].antenna[0].id = 2147483648; }],
  ]) {
    const { page, settings, requests } = await browserFixture(browser, origin);
    const bad = structuredClone(input);
    change(bad);
    gisHistory(settings, bad);
    await page.clock.install();
    await page.goto(origin + '/project/new');
    await page.getByTitle('編輯', { exact: true }).click();
    await page.getByRole('alert').filter({ hasText: msg }).waitFor();
    await page.evaluate(() => window.__editScene.openSaveConfirm('banner'));
    await page.clock.fastForward(300000);
    assert.equal(requests.some(item => item.endpoint === '/api/storeTask'), false);
    await page.close();
  }

  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  settings.deviceCatalog = true;
  gisHistory(settings, input);
  await page.goto(origin + '/project/new');
  await openGis(page);
  await page.evaluate(() => window.__editScene.executeStoreTask('update'));
  const draft = requests.findLast(call => call.body?.action === 'update').body;
  assert.deepEqual(draft.slice, input.slice);
  assert.deepEqual(draft.map.floorInfo, input.map.floorInfo);
  assert.deepEqual(draft.bsList.defaultBs[0].antenna.map(a => [a.id, a.modelId]), [[7, 8], [2147483647, 8]]);
  assert.deepEqual(draft.ueList.map(ue => ue.id), [23, 2]);
  const ok = page.locator('.planner-modal-card.type-success').getByRole('button', { name: '確定' });
  if (await ok.isVisible()) await ok.click();
  await page.getByTitle('規劃目標', { exact: true }).click();
  await page.getByText('以整體場域為主進行規劃', { exact: true }).click();
  await page.locator('app-right-sidebar .rs-icon-btn.active').click();
  const start = page.getByRole('button', { name: '開始規劃', exact: true });
  const rejected = async text => {
    const writes = requests.filter(r => r.endpoint === '/api/storeTask').length;
    await start.click();
    const warning = page.locator('.loading-overlay').filter({ hasText: text });
    await warning.waitFor();
    assert.equal(requests.filter(r => r.endpoint === '/api/storeTask').length, writes);
    assert.equal(requests.some(r => r.endpoint === '/api/calculate'), false);
    await warning.getByRole('button', { name: '取消' }).click();
  };
  await rejected('選擇「啟用」或「停用」');
  const settingsButton = page.getByTitle('場域設定', { exact: true });
  await settingsButton.click();
  const row = page.locator('app-edit-field-panel .field-line').filter({ hasText: 'uRLLC' });
  assert.equal(await row.locator('option:checked').innerText(), '選擇啟用狀態');
  await row.getByRole('combobox').selectOption({ label: '啟用' });
  await settingsButton.click();
  await rejected('頻寬');
  await settingsButton.click();
  await row.getByRole('spinbutton').fill('15');
  await settingsButton.click();
  const stats = { slice: [{ id: slice.id, type: 'uRLLC' }] };
  const existingOnly = page.locator('.planner-modal-card.type-question').filter({hasText:'不會新增設備'});
  settings.output = { pathLoss: { '5G': { slicePerformanceAnalysis: stats } } };
  await start.click();
  await existingOnly.getByRole('button',{name:'確定',exact:true}).click();
  await page.waitForFunction(() => !window.__editScene.isEditMode() && !window.__editScene.computeLoading);
  const run = requests.findLast(r => r.endpoint === '/api/calculate').body;
  const expected = { ...slice, useState: true, bandwidth: 15 };
  assert.deepEqual(run.slice.list.find(s => s.id === slice.id), expected);
  assert.deepEqual(run.slice.bsMap, input.slice.bsMap);
  assert.deepEqual(run.slice.ueMap, input.slice.ueMap);
  const resultSlice = () => page.evaluate(() => window.__editScene.resultView.result['5GOutput'].slicePerformanceAnalysis.slice);
  assert.deepEqual(await resultSlice(), stats.slice);
  await page.evaluate(() => window.__editScene.storeCurrentResult());
  assert.equal(requests.findLast(call => call.endpoint === '/api/storeResult').body.taskId, 'job-D');
  settings.storedResult = { metadata: { taskId: 'job-D', sessionId: 'fixture', result: 1 }, input: run, output: settings.output };
  await page.evaluate(async () => { const e = window.__editScene; e.onBackToEditMode(); await e.onOpenStoredResult(); });
  assert.deepEqual(await resultSlice(), stats.slice);
  assert.deepEqual(await page.evaluate(() => window.__editScene.resultView.result.input.slice.list), run.slice.list);
  assert.deepEqual(errors, []);
  await page.close();
}

async function verifyRegionHistory(browser, origin, file) {
  const fs = require('node:fs');
  const capture = name => process.env.PLANNER_REGION_CAPTURES && require('node:path').join(process.env.PLANNER_REGION_CAPTURES, name + '.png');
  const p = (x, y) => ({ latitude: +(24.774 + y / 100000).toFixed(7), longitude: +(121.045 + x / 100000).toFixed(7) });
  const rectangle = { regionId: 1, floorId: 1, color: '#509650', pathLossModel: { id: 1 },
    shape: { id: 0, vertices: [p(2, 2), p(10, 2), p(10, 8), p(2, 8)], radius: 0, rotateAngle: 0, rotateCenter: p(6, 5) } };
  const examples = file && require('js-yaml').load(fs.readFileSync(file, 'utf8')).components.examples;
  if (examples) await reopenAndSaveRegions(browser, origin, examples.TaskPlanOutput5GCartesian.value.input);
  const archived = examples ? examples.TaskPlanOutput5GGps.value.input
    : {
      map: { protocol: '5G', coordinateSystem: 'gps', mapSource: { type: 'gis', provider: 'openstreetmap' },
        gpsBounds: { latitudeMin: 24.774, latitudeMax: 24.7744, longitudeMin: 121.045, longitudeMax: 121.0455 },
        floorInfo: [{ floorId: 1, floorName: '1F', floorHeight: 5, ceilingMaterialId: 1, floorMaterialId: 1 }],
        height: [{ floorId: 1, sliceHeight: [1] }], resolution: 2 },
      field: { regionalDivision: [rectangle] },
      bsList: { defaultBs: [{ id: 1, protocol: '5G', position: { ...p(8, 8), heightM: 3 },
        antenna: [{ id: 1, modelId: 1, position: { ...p(8, 8), heightM: 4 } }] }] },
      ueList: [1, 2].map(id => ({ id, floorId: 1, position: { ...p(id * 3, 6), heightM: 1.5 }, rxGain: 0 })),
      slice: { list: [{ id: 2, type: 'uRLLC', bandwidth: 20, useState: true }],
        bsMap: { 1: [{ sliceId: 2 }] }, ueMap: { 1: [{ sliceId: 2 }], 2: [{ sliceId: 2 }] } },
    };
  await verifyCompatibility(browser, origin, archived);
  const savedOriginal = await reopenAndSaveRegions(browser, origin, archived);

  const base = archived.field.regionalDivision[0];
  const offset = (x, y) => ({ latitude: +(base.shape.vertices[0].latitude + y / 100000).toFixed(7),
    longitude: +(base.shape.vertices[0].longitude + x / 100000).toFixed(7) });
  const region = (regionId, id, color, points, radius, angle, center) => ({ ...base, regionId, color,
    shape: { id, vertices: points.map(([x, y]) => offset(x, y)), radius, rotateAngle: angle, rotateCenter: offset(...center) } });
  const regions = [base,
    region(11, 1, '#338cda', [[16, 1], [28, 1], [19, 10]], 0, 18, [15, 3]),
    region(12, 2, '#8c50b6', [[6, 22]], 5.5, 30, [4, 21]),
    region(13, 3, '#c88426', [[17, 18], [32, 18], [28, 28], [20, 28]], 0, 24, [26, 25]),
  ];
  const mixed = { ...savedOriginal, field: { ...savedOriginal.field, regionalDivision: regions } };
  const saved = await reopenAndSaveRegions(browser, origin, mixed, { capturePath: capture('planning-region-shapes') });
  await reopenAndSaveRegions(browser, origin, saved, { compute: true });

  for (const [bad, message] of [
    [{ ...base.shape, id: 9 }, '形狀編號 9 無法辨識'],
    [{ ...base.shape, vertices: [0, 2, 1, 3].map(i => base.shape.vertices[i]) }, '邊線不能交叉或向內凹'],
  ]) {
    const { page, settings, requests, errors } = await browserFixture(browser, origin);
    gisHistory(settings, { ...mixed, field: { ...mixed.field, regionalDivision: [...regions, { ...base, regionId: 77, shape: bad }] } });
    await page.clock.install();
    await page.goto(origin + '/project/new');
    await page.getByTitle('編輯', { exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: message });
    await alert.waitFor();
    assert.match(await alert.innerText(), /自訂分區 77/);
    if (bad.id === 9 && capture('planning-region-warning')) {
      await page.locator('.loading-card').screenshot({ path: capture('planning-region-warning') });
    }
    await page.evaluate(() => window.__editScene.openSaveConfirm('banner'));
    await page.clock.fastForward(300000);
    assert.equal(requests.some(r => ['/api/storeTask', '/api/calculate', '/api/simulation'].includes(r.endpoint)), false);
    await page.getByRole('button', { name: '返回專案列表', exact: true }).click();
    await page.getByTitle('編輯', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await page.close();
  }
}

(async () => {
  const origin = await startEditorServer();
  try {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    try {
      const { page, settings, requests, errors } = await browserFixture(browser, origin);
      await verify(page, settings, requests, origin);
      assert.deepEqual(errors, []);
      await page.close();
      await verifyRadioConfirmation(browser, origin);
      await verifyPlanningDraft(browser, origin);
      await verifyRegionHistory(browser, origin, process.argv[2]);
      console.log('PASS reopened GIS project, radio hover and autosave, regional shapes, floor and ID warnings, and slice settings through calculation and result reopening');
    } finally { await browser.close(); }
  } finally { stopEditorServer(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
