const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { browserFixture, openEditor, placeBaseStation, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

// Pass the team's current OpenAPI 3.0 document to check the actual browser request against it.
function loadContract(file) {
  if (!file) return {};
  const doc = require('js-yaml').load(require('node:fs').readFileSync(file, 'utf8'));
  const Ajv = require('ajv');
  const convert = node => {
    if (Array.isArray(node)) return node.map(convert);
    if (!node || typeof node !== 'object') return node;
    const result = Object.fromEntries(Object.entries(node).filter(([key]) =>
      !['description', 'example', 'nullable'].includes(key)).map(([key, value]) => [key, convert(value)]));
    for (const bound of ['minimum', 'maximum']) {
      const exclusive = 'exclusive' + bound[0].toUpperCase() + bound.slice(1);
      if (typeof result[exclusive] === 'boolean') {
        if (result[exclusive]) result[exclusive] = result[bound];
        else delete result[exclusive];
      }
    }
    return node.nullable ? { anyOf: [result, { type: 'null' }] } : result;
  };
  const validate = new Ajv({ strict: false, validateFormats: false, allErrors: true }).compile({
    components: { schemas: convert(doc.components.schemas) },
    ...doc.paths['/api/calculate'].post.requestBody.content['application/json'].schema,
  });
  return { validate, resultExample: doc.components.examples?.TaskPlanOutput5GCartesian?.value };
}

async function verifyResultSettings(page) {
  const sidebar = page.locator('app-right-sidebar');
  const layout = sidebar.locator('.setting-layout');
  if (!(await layout.isVisible())) await sidebar.getByTitle('場域設定', { exact: true }).click();
  for (const [label, expected] of [
    ['每個發射源服務行動終端數量上限', '32 台'],
    ['發射功率範圍', '0～10 dBm'],
  ]) {
    const row = layout.locator('.info-item').filter({ has: page.getByText(label, { exact: true }) });
    const value = row.locator('.value');
    await value.waitFor({ state: 'visible' });
    assert.equal(await value.innerText(), expected, label);
  }
}

async function run() {
  const { validate, resultExample } = loadContract(process.argv[2]);
  const origin = await startEditorServer();
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE || undefined, headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const { page, requests, settings, errors } = await browserFixture(browser, origin, { enableRayTracing: true, enableRis: true });
    settings.deviceCatalog = true;
    await openEditor(page, origin, '5G');
    await placeBaseStation(page);
    await page.evaluate(() => window.__editScene.handleRightPanelChange('task'));
    const panel = page.locator('app-edit-task-panel');
    await panel.getByText('以整體場域為主進行規劃', { exact: true }).click();
    const start = page.getByRole('button', { name: '開始規劃', exact: true });
    await panel.getByRole('button', { name: '基站參數設定' }).click();
    await panel.locator('input[name="maxUePerTx"]').fill('32');
    const powers = panel.locator('.cfg-item').filter({ has: page.getByText('傳輸功率', { exact: true }) }).getByRole('spinbutton');
    await powers.first().fill('0');
    await powers.last().fill('10');
    await panel.getByRole('combobox', { name: '終端速率係數' }).selectOption({ label: '0.75' });
    for (const name of ['bsCountMode', 'risCountMode']) {
      await panel.locator('.cfg-item').filter({ has: page.locator('input[name="' + name + '"]') }).getByRole('spinbutton').fill('1');
    }
    await page.locator('app-right-sidebar .rs-icon-btn.active').click();
    await panel.waitFor({ state: 'hidden' });
    await page.evaluate(() => {
      const e = window.__editScene;
      const point = window.__gisTestCoordinates.worldPoint;
      for (const [id, position] of [[303, [24, 36, 2]], [202, [42, 30, 3.4]], [101, [14, 24, 3]]]) {
        e.spawnPlaceablePinMarkerAt('antenna_placeable', point(position), 'ground');
        const row = e.fieldDomainStore.snapshot.candidateBs.at(-1);
        e.fieldDomainStore.updateCandidateBs(row.id, { candidateId: id });
      }
      e.spawnPlaceablePinMarkerAt('ris_placeable', point([20, 24, 3]), 'ground');
    });
    settings.output = { pathLoss: { '5G': {
      energyCost: { fieldCost: 260, fieldEnergy: 28, saveCost: 0, saveEnergy: 0 },
      evaluationResult: { field: { coverage: { value: 0.88, ratio: 0.88, goal: 'unachieved' } }, ue: null, subfield: null },
      chosenRisList: { plannedRis: [{ id: 2, modelId: 71, profileId: 72, candidateId: 1, angle: { phiDeg: 270, thetaDeg: 105 } }] },
    } } };
    let release;
    settings.hold = new Promise(resolve => { release = resolve; });
    settings.percent = { pathLoss: { progress: 42 }, rayTracing: { progress: 0 } };
    const startedAt = Date.now();
    await page.clock.setFixedTime(startedAt);
    const waiting = page.waitForRequest(req => req.url().includes('/api/progress/'), { timeout: 10000 });
    await Promise.all([waiting, start.click({ timeout: 5000 })]);
    const draft = requests.findLast(entry => entry.endpoint === '/api/storeTask').body;
    const run = requests.find(entry => entry.endpoint === '/api/calculate').body;
    const { action, ...snapshot } = draft;
    assert.equal(action, 'update');
    assert.equal(snapshot.taskId, 'project-A');
    assert.deepEqual(run, snapshot);
    if (validate) assert.ok(validate(run), JSON.stringify(validate.errors, null, 2));
    assert.equal(run.field.ueScalingFactor, 0.75);
    assert.equal('scalingFactor' in run.algorithm.bs.setting, false);
    assert.deepEqual(run.bsList.candidateBs.antenna, { modelId: 21, frequency: 3600 });
    assert.deepEqual(run.bsList.candidateBs.position.map(point => point.id), [303, 202, 101]);
    const chosenBsList = antennaMarkerResult(run);
    settings.output.pathLoss['5G'].chosenBsList = chosenBsList;
    assert.equal(run.algorithm.bs.plannedCount, 1);
    assert.equal(run.algorithm.ris.plannedCount, 1);
    assert.equal(run.risList.candidateRis[0].modelId, 71);
    assert.deepEqual(run.risList.candidateRis[0].angle, { phiDeg: 0, thetaDeg: 90 });
    assert.deepEqual(run.algorithm.evaluationFunc, { field: { coverage: { activate: true, ratio: 0.95 } } });
    assert.equal(requests.some(entry => entry.endpoint === '/api/simulation'), false);
    const completedReads = () => requests.filter(entry => /\/(completeCalcResult|getHeatmap)\//.test(entry.endpoint)).length;
    assert.equal(completedReads(), 0);
    release();
    await page.getByText('42%', { exact: true }).waitFor();
    assert.equal(completedReads(), 0);
    const progressUrl = '/api/progress/job-D/fixture';
    await page.clock.setFixedTime(startedAt + 600_000);
    settings.progressStatus = 504;
    const timeout = await page.waitForResponse(resp => resp.url().endsWith(progressUrl));
    assert.equal(timeout.status(), 504);
    settings.progressStatus = 200;
    settings.percent = { pathLoss: { progress: 100 }, rayTracing: { progress: 0 } };
    const pendingRay = await page.waitForResponse(resp => resp.url().endsWith(progressUrl));
    assert.deepEqual(await pendingRay.json(), settings.percent);
    assert.equal(requests.filter(entry => entry.endpoint === '/api/calculate').length, 1);
    assert.equal(await page.locator('.loading-overlay .loading-error').count(), 0);
    settings.hold = new Promise(resolve => { release = resolve; });
    await page.waitForRequest(req => req.url().endsWith(progressUrl), { timeout: 10000 });
    assert.equal(completedReads(), 0, 'Path loss is done but ray tracing is still pending');
    settings.percent = { pathLoss: { progress: 100 }, rayTracing: { progress: 100 } };
    release();
    await page.waitForFunction(() => !window.__editScene.isEditMode() && !window.__editScene.computeLoading);
    for (const endpoint of ['completeCalcResult', 'getHeatmap']) {
      assert.equal(requests.filter(entry => entry.endpoint === '/api/' + endpoint + '/job-D/fixture').length, 1);
    }
    console.log('Planning HTTP checks passed: at 100/0 both result request counts were 0; at 100/100 each was 1.');
    assert.equal(await page.evaluate(() => window.__editScene.storedTaskId), 'project-A');
    const picks = await page.evaluate(() => window.__editScene.suggestedInstalls());
    assert.deepEqual(picks.map(pick => pick.kind), ['bs', 'das', 'ris']);
    assert.deepEqual(picks.slice(0, 2).map(p => [p.seq, p.antennaId, p.candidateId, p.title]), [
      [2, 1, 101, '建議基站 2'], [1, 2, 202, '基站 1 加裝天線 2'],
    ]);
    assert.deepEqual([picks[2].insHorizontal, picks[2].insVertical], [90, 15]);
    await verifyAntennaMap(page, run, chosenBsList);
    const resultPanel = page.locator('app-right-sidebar');
    if (!(await resultPanel.locator('.result-filters').isVisible())) await resultPanel.getByTitle('規劃結果', { exact: true }).click();
    await resultPanel.getByText('88%', { exact: false }).first().waitFor();
    assert.equal(await resultPanel.locator('.bs-card .status-badge').first().innerText(), '未達標');
    const installCards = await resultPanel.evaluate(el => window.ng.getComponent(el).data.suggestBsObjectRows());
    assert.deepEqual(installCards.map(card => card.title), ['基站 1 加裝天線 2', '建議基站 2']);
    assert.ok(installCards[0].items.some(item => item.label === '天線 2 位置'));
    const ris = await resultPanel.evaluate(el => window.ng.getComponent(el).data.suggestRisObjectRows());
    assert.ok(ris[0].items.some(item => item.label.includes('方位角') && item.value === '270°'));
    assert.ok(ris[0].items.some(item => item.label.includes('天頂角') && item.value === '105°'));
    const amounts = await resultPanel.evaluate(el => window.ng.getComponent(el).data.risSummaryVm().items);
    assert.equal(amounts.find(row => row.label === '部署總成本').value, '260 元');
    assert.equal(amounts.find(row => row.label === '部署總功耗').value, '28 W');
    await verifyResultSettings(page);
    assert.equal(requests.filter(entry => entry.endpoint === '/api/storeResult').length, 0);
    await page.locator('app-banner').getByRole('button', { name: '儲存結果', exact: true }).click();
    const stored = page.waitForRequest(req => req.url().endsWith('/api/storeResult'));
    await page.locator('.planner-modal-card').getByRole('button', { name: '確定', exact: true }).click();
    assert.deepEqual((await stored).postDataJSON(), { taskId: 'job-D', sessionId: 'fixture', userId: 'gis-test', taskName: 'GIS Fixture' });
    await page.getByText('運算結果儲存成功。', { exact: true }).waitFor();
    await page.locator('.planner-modal-card').getByRole('button', { name: '確定', exact: true }).click();
    await page.evaluate(() => window.__editScene.onBackToEditMode());
    const reads = completedReads();
    for (const [failure, text] of [
      [{ status: 409, body: {} }, '規劃任務忙碌中'],
      [{ status: 422, body: { errors: ['invalid test radio'] } }, 'invalid test radio'],
      [{ status: 504, body: {} }, '目前無法確認'],
      [null, 'PLAN_NO_ANSWER'],
    ]) {
      settings.calculateError = failure;
      settings.progressStatus = failure?.status === 504 ? 404 : 200;
      const beforeRequests = requests.length;
      settings.percent = { pathLoss: { progress: -1, error: { code: 'PLAN_NO_ANSWER', msg: 'planning found no valid plan', detail: { terminationReason: 'noProgress' } } } };
      await start.click();
      const overlay = page.locator('.loading-overlay').filter({ hasText: text });
      await overlay.waitFor();
      if (failure?.status === 504) {
        const batch = requests.slice(beforeRequests);
        const submitted = batch.filter(r=>r.endpoint === '/api/calculate');
        assert.equal(submitted.length,1);
        assert.ok(batch.some(r=>r.endpoint === '/api/progress/'+submitted[0].body.taskId+'/fixture'));
        assert.equal(await overlay.getByRole('button',{name:'再試一次'}).count(),0);
      }
      assert.equal(completedReads(), reads);
      await overlay.getByRole('button', { name: '取消', exact: true }).click();
    }
    const choose = async label => {
      await page.locator('app-right-sidebar').getByTitle('規劃目標', { exact: true }).click();
      await panel.getByText(label, { exact: true }).click();
    };
    const closePanel = () => page.locator('app-right-sidebar .rs-icon-btn.active').click();
    await choose('以行動終端為主進行規劃');
    await panel.locator('label').filter({ hasText: '強化行動終端延遲表現' }).getByRole('checkbox').check();
    await panel.getByRole('button', { name: '基站參數設定' }).click();
    await panel.getByText('FDD', { exact: true }).click();
    await closePanel();
    const writes = () => requests.filter(entry => entry.endpoint === '/api/storeTask').length;
    const before = writes();
    await start.click();
    const missingUe = page.locator('.loading-overlay').filter({ hasText: '請先放置至少 1 個行動終端' });
    await missingUe.waitFor();
    assert.equal(writes(), before);
    await missingUe.getByRole('button', { name: '取消' }).click();
    await page.evaluate(() => window.__editScene.fieldDomainStore.addUe({ x: 22, y: 31, z: 1.5 }));
    settings.percent = { pathLoss: { progress: 100 }, rayTracing: null };
    const submit = async () => {
      await start.click();
      await page.waitForFunction(() => !window.__editScene.isEditMode() && !window.__editScene.computeLoading);
      const body = requests.findLast(entry => entry.endpoint === '/api/calculate').body;
      if (validate) assert.ok(validate(body), JSON.stringify(validate.errors));
      await page.evaluate(() => window.__editScene.onBackToEditMode());
      return body;
    };
    const terminalRun = await submit();
    assert.deepEqual(terminalRun.algorithm.evaluationFunc, { ue: { latency: { activate: true, ratio: 0.95, expectedDelay: 5 } } });
    assert.equal(terminalRun.ueList.length, 1);
    const duplex = terminalRun.algorithm.bs.setting.duplex;
    assert.deepEqual([duplex.isTdd, duplex.isFdd, duplex.fddParam.dl.frequency, duplex.fddParam.ul.frequency], [false, true, 3700, 3500]);
    await choose('以觀測區域為主進行規劃');
    await page.evaluate(() => {
      const field = window.__editScene.fieldDomainStore;
      const area = field.restoreGisObservationArea({ x: 10, y: 10, z: 0, meshId: 805 }, {
        vertices: [[5, 5], [15, 5], [15, 15], [5, 15]], rotateCenter: [10, 10], rotateAngle: 0, radius: 0,
      }, 17);
      const panel = window.ng.getComponent(document.querySelector('app-edit-task-panel'));
      panel.observeAreaPlans = { [area.id]: [{ goal: 'strength', op: '>=', value: -90 }] };
      panel.onPlanningFieldChanged();
    });
    await closePanel();
    const areaRun = await submit();
    assert.deepEqual(areaRun.algorithm.evaluationFunc, { subfield: [{ id: 17, func: [
      { type: 'signalStrength', areaRatio: 1, compliance: 'moreThan', value: -90 },
    ] }] });
    assert.equal(areaRun.field.subfieldList[0].subfieldId, 17);
    assert.deepEqual(errors, []);
    await page.close();

    const reopened = await browserFixture(browser, origin);
    const saved = {
      metadata: { taskId: 'job-D', sessionId: 'fixture', taskName: 'GIS Fixture', result: 1 },
      input: resultExample?.input ?? run,
      output: resultExample?.output ?? settings.output,
    };
    reopened.settings.storedResult = saved;
    await openEditor(reopened.page, origin, '5G', 'GIS Fixture', '', { history: saved });
    await reopened.page.getByRole('button', { name: '運算結果', exact: true }).click();
    await reopened.page.waitForFunction(() => !window.__editScene.isEditMode());
    await verifyResultSettings(reopened.page);
    assert.deepEqual(reopened.errors, []);
    await reopened.page.close();

    const [existingStation] = chosenBsList.defaultBs;
    const newOnly = { ...chosenBsList, defaultBs: [{ ...existingStation, antenna: [existingStation.antenna[0]] }] };
    const mergedOnly = { ...chosenBsList, plannedBs: [] };
    for (const stations of [chosenBsList, newOnly, mergedOnly]) {
      const output = { ...settings.output.pathLoss['5G'], chosenBsList: stations };
      const history = { ...saved, input: run, output: { pathLoss: { '5G': output } } };
      const fixture = await browserFixture(browser, origin);
      fixture.settings.storedResult = history;
      await openEditor(fixture.page, origin, '5G', 'GIS Fixture', '', { history });
      await fixture.page.getByRole('button', { name: '運算結果', exact: true }).click();
      await fixture.page.waitForFunction(() => !window.__editScene.isEditMode() && !window.__editScene.computeLoading);
      await verifyAntennaMap(fixture.page, run, stations);
      if (stations === chosenBsList && process.env.PLANNER_MAP_CAPTURE) {
        await captureAntennaMap(fixture.page, process.env.PLANNER_MAP_CAPTURE);
      }
      assert.deepEqual(fixture.errors, []);
      await fixture.page.close();
    }

    for (const network of ['WiFi', '5G+WiFi']) {
      const fixture = await browserFixture(browser, origin);
      await openEditor(fixture.page, origin, network);
      await fixture.page.evaluate(() => window.__editScene.handleRightPanelChange('task'));
      await fixture.page.getByText('以整體場域為主進行規劃', { exact: true }).click();
      await fixture.page.locator('app-right-sidebar .rs-icon-btn.active').click();
      await fixture.page.getByRole('button', { name: '開始規劃' }).click();
      await fixture.page.getByText('規劃僅支援 5G 場域', { exact: true }).waitFor();
      assert.equal(fixture.requests.some(item => ['storeAsCopy', 'update'].includes(item.body?.action) || item.endpoint === '/api/calculate'), false);
      assert.deepEqual(fixture.errors, []);
      await fixture.page.close();
    }
    await verifyPlanningPower(browser, origin, validate);
    console.log('PASS GIS planning request, progress, result, save, reopened settings, antenna map markers, power validation and failure paths' + (validate ? ' against ' + require('node:path').basename(process.argv[2]) : ''));
  } finally {
    await browser?.close();
    stopEditorServer();
  }
}

async function verifyPlanningPower(browser, origin, validate) {
  const { page, settings, requests, errors } = await browserFixture(browser, origin);
  page.setDefaultTimeout(10000);
  settings.deviceCatalog = true;
  await openEditor(page, origin, '5G');
  await placeBaseStation(page);
  const goalPanelButton = page.locator('app-right-sidebar').getByTitle('規劃目標', { exact: true });
  await goalPanelButton.click();
  const panel = page.locator('app-edit-task-panel');
  await panel.getByText('以整體場域為主進行規劃', { exact: true }).click();
  await panel.getByRole('button', { name: '基站參數設定' }).click();
  const min = panel.getByRole('spinbutton', { name: '傳輸功率下限' });
  const max = panel.getByRole('spinbutton', { name: '傳輸功率上限' });
  const setRange = async (lower, upper) => {
    await min.fill(lower);
    await max.fill(upper);
  };
  const hint = panel.getByRole('alert');
  const start = page.getByRole('button', { name: '開始規劃', exact: true });
  const noInteger = '規劃時，功率範圍須包含至少一個整數 dBm。若要固定功率，請將上下限填成相同數值。';
  await setRange('10.1', '10.9');
  assert.equal(await hint.innerText(), noInteger);
  await goalPanelButton.click();
  await panel.waitFor({ state: 'hidden' });
  await start.click();
  const dialog = page.locator('.loading-card');
  assert.equal(await dialog.locator('.loading-error').innerText(), noInteger);
  assert.ok(!requests.some(row => ['storeAsCopy', 'update'].includes(row.body?.action) || row.endpoint === '/api/calculate'));
  await dialog.getByRole('button', { name: '取消' }).click();

  await goalPanelButton.click();
  await panel.getByRole('button', { name: '基站參數設定' }).click();
  await setRange('', '10');
  assert.match(await hint.innerText(), /填入數字/);
  await setRange('20', '10');
  assert.match(await hint.innerText(), /下限必須小於或等於上限/);
  await panel.getByText('mW', { exact: true }).click();
  await setRange('0', '10');
  assert.match(await hint.innerText(), /大於 0/);
  await setRange('13', '14');
  assert.equal(await hint.innerText(), noInteger);
  await setRange('10', '10.1');
  await hint.waitFor({ state: 'hidden' });

  await panel.getByText('dBm', { exact: true }).click();
  await setRange('10.5', '10.5');
  await hint.waitFor({ state: 'hidden' });
  assert.ok(await min.evaluate(input => input.validity.valid));
  assert.ok(await max.evaluate(input => input.validity.valid));
  await goalPanelButton.click();
  await panel.waitFor({ state: 'hidden' });
  await start.click();
    const confirmation=page.locator('.planner-modal-card.type-question').filter({hasText:'不會新增'});
    await confirmation.getByRole('button',{name:'確定',exact:true}).click();
    await page.waitForFunction(() => !window.__editScene.isEditMode() && !window.__editScene.computeLoading);
    const jobs = requests.filter(row => row.endpoint === '/api/calculate');
  assert.equal(jobs.length, 1);
  const body = jobs[0].body;
  if (validate) assert.ok(validate(body), JSON.stringify(validate.errors));
  assert.equal(body.algorithm.bs.setting.powerUnit, 'dbm');
  assert.deepEqual(body.algorithm.bs.setting.txPowerRange, [10.5, 10.5]);
  assert.deepEqual(errors, []);
  await page.close();
}

function antennaMarkerResult(input) {
  const pool = input.bsList.candidateBs;
  const antennaAt = (pointId, id, thetaDeg, phiDeg) => {
    const { id: candidateId, installation, floorId, ...position } = pool.position.find(point => point.id === pointId);
    return { id, candidateId, modelId: pool.antenna.modelId, floorId, position, angle: { thetaDeg, phiDeg } };
  };
  // An original antenna shares a position with candidate 303 but has no candidateId.
  const { candidateId, ...original } = antennaAt(303, 1, 90, 0);
  const merged = antennaAt(202, 2, 75, 125);
  // A rounded result height makes it possible to tell an ID match from a coordinate match.
  merged.position.heightM = Math.round(merged.position.heightM);
  return {
    plannedBs: [{ id: 2, txPower: 9, antenna: [antennaAt(101, 1, 110, 35)] }],
    defaultBs: [{ id: 1, txPower: 7, antenna: [original, merged] }],
  };
}

async function verifyAntennaMap(page, input, expected) {
  const { stations, markers } = await page.evaluate(positions => {
    const e = window.__editScene;
    const stations = e.resultHeatmapData().getActiveProtocolOutput(e.resultView.result).chosenBsList;
    const markers = e.scene.transformNodes.filter(node => node.name.startsWith('suggest_beacon_bs_')).map(node => {
      const row = e.fieldDomainStore.snapshot.candidateBs.find(row => e.sceneObjectRegistry.get(row.id).ownerNode === node.parent);
      const sent = positions.find(point => point.id === row.candidateId);
      const world = window.__gisTestCoordinates.worldPoint(sent);
      node.computeWorldMatrix(true);
      const label = node.getChildMeshes().find(mesh => mesh.name.startsWith('suggest_label_bs_'));
      return {
        id: row.candidateId, power: node.parent.metadata.suggestedTxPower,
        distance: node.getAbsolutePosition().subtract(world).length(),
        visible: label?.isEnabled() && label.isVisible,
      };
    });
    return { stations, markers };
  }, input.bsList.candidateBs.position);
  assert.deepEqual(stations, expected, 'antenna model, instance, candidate ID and angles in the displayed result');
  const selected = [...expected.plannedBs, ...expected.defaultBs].flatMap(station =>
    station.antenna.filter(antenna => antenna.candidateId != null).map(antenna => [antenna.candidateId, station.txPower]));
  assert.deepEqual(markers.map(marker => [marker.id, marker.power]), selected, 'map beacons on selected candidate IDs only');
  for (const marker of markers) {
    assert.ok(marker.visible, 'visible label at candidate ' + marker.id);
    assert.ok(marker.distance < 0.1, 'map beacon within 10 cm of submitted candidate ' + marker.id + ', distance ' + marker.distance);
  }
}

async function captureAntennaMap(page, path) {
  await page.evaluate(async () => {
    const editor = window.__editScene;
    editor.onViewFiltersChange({ ...editor.viewFilters, showSuggestedRisInstalls: false });
    const scene = editor.scene;
    const target = window.__gisTestCoordinates.worldPoint([28, 30, 3]);
    const camera = scene.activeCamera;
    camera.position.copyFrom(target.add(new target.constructor(0, 35, -35)));
    camera.setTarget(target);
    await new Promise(resolve => scene.onAfterRenderObservable.addOnce(resolve));
  });
  await page.screenshot({ path });
}

run().catch(error => { console.error(error); process.exitCode = 1; });
