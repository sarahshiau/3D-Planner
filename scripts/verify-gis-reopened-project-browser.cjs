const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');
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
  for (const [role, label, gps] of [['pole', '基站位置', '24.77409, 121.04509'], ['panel', '天線 1 位置', '24.77413, 121.04513']]) {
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
  assert.deepEqual([body.action, body.taskId, body.bsList.defaultBs.length, body.ueList.length], ['update', 'style-project', 2, 1]);
  await page.waitForFunction(() => !window.__editScene.taskWorkflow.busy);
  await page.clock.fastForward(300000);
  assert.equal(stores().length, 1, 'a clean result view never sends another project update');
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
      console.log('PASS reopened GIS project, radio hover over a populated heatmap and a five-minute update containing the added station and UE');
    } finally { await browser.close(); }
  } finally { stopEditorServer(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
