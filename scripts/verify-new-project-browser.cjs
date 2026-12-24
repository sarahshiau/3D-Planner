const assert = require('node:assert/strict');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { browserFixture, placeBaseStation, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

let browser, origin;
before(async () => {
  origin = await startEditorServer();
  browser = await chromium.launch({
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
});
after(async () => {
  await browser?.close();
  stopEditorServer();
});

async function fixture(t) {
  const result = await browserFixture(browser, origin);
  t.after(() => result.page.close());
  return result;
}

const button = (root, name) => root.getByRole('button', { name, exact: true });

async function newForm(page, name) {
  await page.goto(origin + '/project/new');
  await button(page, '新增專案').click();
  await page.getByPlaceholder('輸入名稱').fill(name);
}

test('F77 new projects only offer supported 5G bands when switching networks', async t => {
  const { page } = await fixture(t);
  await newForm(page, 'Band selection');
  const choices = () => page.locator('input[name="band"] + span').allTextContents();
  const selected = () => page.locator('input[name="band"]:checked + span').innerText();
  const choose = name => page.getByRole('radio', { name, exact: true }).check();

  assert.deepEqual(await choices(), ['n78', 'n79', 'n257', 'n258']);
  assert.equal(await selected(), 'n78');
  await choose('n258');
  await choose('5G + Wi-Fi');
  assert.deepEqual(await choices(), ['n78', 'n79']);
  assert.equal(await selected(), 'n78');
  await choose('n79');
  await choose('Wi-Fi');
  assert.deepEqual(await choices(), []);
  await choose('5G');
  assert.deepEqual(await choices(), ['n78', 'n79', 'n257', 'n258']);
  assert.equal(await selected(), 'n79');
});

async function createGis(page, name) {
  await newForm(page, name);
  await button(page, '確認').click();
  const picker = page.locator('app-map-picker');
  const map = picker.locator('.leaflet-container');
  await map.locator('.leaflet-draw-draw-rectangle').click();
  const box = await map.boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 52, y + 36, { steps: 6 });
  await page.mouse.up();
  await button(picker, '預覽確認').click();
  await button(picker, '確認並建立').click();
  await page.waitForFunction(() => window.__editScene?.floorMesh && !window.__editScene.loading);
}

test('history deletes only explicit group IDs and keeps legacy versions accessible', async t => {
  const { page, settings } = await fixture(t);
  settings.history = [
    { taskName: 'Valid', groupId: '1', groupTask: [{ taskName: 'Valid child', taskId: 'child-A' }] },
    { taskName: 'Legacy', groupTask: [{ taskName: 'Legacy child', taskId: 'child-B' }] },
    ...[null, '', '  ', false, 1.5, '0x1'].map(groupId => ({ taskName: 'Invalid', groupId })),
    { taskName: 'Zero', groupId: 0 },
  ];
  const deletions = [];
  await page.route('**/api/deleteTask*/**', route => {
    const request = route.request();
    if (request.method() === 'DELETE') deletions.push(new URL(request.url()).pathname);
    return route.fulfill({ json: { deletedCount: 1 } });
  });
  await page.goto(origin + '/project/new');
  const groups = page.locator('.project-group');
  const legacy = groups.filter({ hasText: 'Legacy' });
  await legacy.locator('.expand-btn').click();
  await legacy.getByText('Legacy child').waitFor();
  const valid = groups.filter({ has: page.getByText('Valid', { exact: true }) });
  const legacyDelete = legacy.locator('.parent-row .delete-btn');
  if (await legacyDelete.isEnabled()) {
    await legacyDelete.click();
    await button(page.locator('app-confirm-dialog'), '確定').click();
    await page.locator('.type-success').waitFor();
  }
  assert.deepEqual(deletions, [], 'missing ID must never result in a DELETE');
  assert.equal(await legacyDelete.isDisabled(), true);
  assert.equal(await valid.locator('.child-list').count(), 0, 'expanding the legacy group must not expand the valid group');
  assert.equal(await groups.filter({ hasText: 'Invalid' }).locator('.delete-btn:enabled').count(), 0);
  assert.equal(await groups.filter({ hasText: 'Zero' }).locator('.delete-btn').isEnabled(), true);
  await legacy.locator('.child-row .delete-btn').click();
  await button(page.locator('.type-question'), '確定').click();
  await button(page.locator('.type-success'), '確定').click();
  await valid.locator('.delete-btn').first().click();
  await button(page.locator('.type-question'), '取消').click();
  await page.locator('.type-question').waitFor({ state: 'detached' });
  await valid.locator('.delete-btn').first().click();
  await button(page.locator('.type-question'), '確定').click();
  await page.locator('.type-success').waitFor();
  assert.deepEqual(deletions, ['/api/deleteTask/child-B/fixture', '/api/deleteTaskGroup/1/fixture']);
  t.diagnostic(JSON.stringify(deletions));
});

for (const retry of ['manual', 'automatic']) {
  test('GIS initial save recovers by ' + retry + ' retry', async t => {
    const { page } = await fixture(t);
    const attempts = [];
    const name = 'Recover ' + retry;
    let releaseRetry;
    const pendingRetry = new Promise(resolve => { releaseRetry = resolve; });
    await page.clock.install();
    await page.route('**/api/storeTask', async route => {
      const body = route.request().postDataJSON();
      attempts.push({ action: body.action, name: body.taskName, stations: body.bsList.defaultBs.length });
      if (retry === 'manual' && attempts.length === 2) await pendingRetry;
      return attempts.length === 1
        ? route.fulfill({ status: 503, json: { msg: 'temporarily unavailable' } })
        : route.fulfill({ json: { taskId: 'recovered-id' } });
    });
    await createGis(page, name);
    const retryButton = button(page, '重新儲存');
    await retryButton.waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__editScene.projectTasks.hasChanges), true);
    assert.equal(attempts.length, 1);
    if (retry === 'manual') {
      await placeBaseStation(page);
      // Cross the periodic deadline while the manual request is still within its 30 s timeout.
      await page.clock.fastForward(280000);
      const retryRequest = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/api/storeTask'));
      await retryButton.click();
      try {
        await retryRequest;
        await page.waitForFunction(() => document.querySelector('.initial-save-warning button').disabled);
        await page.clock.fastForward(20000);
        assert.equal(attempts.length, 2, 'the timer must not duplicate an in-flight retry');
      } finally { releaseRetry(); }
    } else {
      await page.setViewportSize({ width: 390, height: 844 });
      const bounds = await retryButton.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 844);
      await page.clock.fastForward(300000);
    }
    await page.waitForFunction(() => window.__editScene.storedTaskId === 'recovered-id');
    await retryButton.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__editScene.projectTasks.hasChanges), false);
    await page.clock.fastForward(300000);
    assert.deepEqual(attempts.map(row => [row.action, row.name]), [['create', name], ['create', name]]);
    if (retry === 'manual') assert.equal(attempts[1].stations, 1);
    t.diagnostic(JSON.stringify(attempts));
  });
}

const model = path.resolve(__dirname, '../src/assets/models/office_chair.glb');
const boundsChunk = '**/src_app_services_glb-bounds_service_ts.js';

async function openedDimensions(page) {
  await page.waitForFunction(() => {
    const host = document.querySelector('app-glbmap');
    const editor = host && window.ng.getComponent(host);
    return editor?.scene && !editor.loading && !editor.loadingError;
  });
  return page.locator('app-glbmap').evaluate(el => {
    const { length, width, height } = window.ng.getComponent(el).fieldSettingsState;
    return [length, width, height];
  });
}

test('GLB waits for the selected file and imports its measured dimensions', async t => {
  const { page } = await fixture(t);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route(boundsChunk, async route => { await pending; await route.fallback(); });
  await newForm(page, 'Measured');
  await page.getByLabel('上傳 GLB 檔案').check();
  const input = page.locator('input[type=file]');
  const confirm = button(page, '確認');
  try {
    await input.setInputFiles(model);
    await page.getByText('正在依 GLB 模型計算場域尺寸…').waitFor();
    assert.equal(await confirm.isDisabled(), true, 'measurement pending');
    await input.setInputFiles([]);
    assert.equal(await confirm.isDisabled(), true, 'selection cleared');
    assert.equal(await page.getByText('正在依 GLB 模型計算場域尺寸…').count(), 0);
    await input.setInputFiles(model);
    await page.getByLabel('使用 GIS 地圖').check();
    assert.equal(await confirm.isEnabled(), true, 'GIS is independent of GLB measurement');
    await page.getByLabel('上傳 GLB 檔案').check();
  } finally { release(); }
  await page.getByText('已依 GLB 自動帶入場域尺寸，可自行修改後再建立專案。').waitFor();
  await confirm.click();
  const actual = await openedDimensions(page);
  assert.deepEqual(actual, [65.24, 63.68, 101.74]);
  t.diagnostic(JSON.stringify(actual));
});

test('GLB manual dimensions still reach the editor after measurement fails', async t => {
  const { page } = await fixture(t);
  await page.route(boundsChunk, route => route.abort());
  await newForm(page, 'Manual dimensions');
  await page.getByLabel('上傳 GLB 檔案').check();
  await page.locator('input[type=file]').setInputFiles(model);
  const message = page.locator('app-confirm-dialog');
  await message.getByText('無法自動讀取 GLB 尺寸，請手動輸入場域尺寸').waitFor();
  await button(message, '確定').click();
  const dimensions = page.locator('.size-grid input');
  for (const [i, n] of [12, 16, 4].entries()) await dimensions.nth(i).fill(String(n));
  await button(page, '確認').click();
  assert.deepEqual(await openedDimensions(page), [12, 16, 4]);
});

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test('picker loading text is centered at ' + viewport.width + 'px', async t => {
    const { page } = await fixture(t);
    await page.setViewportSize(viewport);
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route('**/src_app_components_map-picker_map-picker_component_ts.js', async route => {
      await pending;
      await route.fallback();
    });
    await newForm(page, 'Picker');
    await button(page, '確認').click();
    const host = page.locator('.gis-modal-host');
    const status = host.getByRole('status');
    try {
      const delta = await status.evaluate(el => {
        const panel = el.closest('.gis-modal-host').getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        return [text.x + text.width / 2 - panel.x - panel.width / 2,
          text.y + text.height / 2 - panel.y - panel.height / 2].map(Math.round);
      });
      t.diagnostic('text offset from center in px: ' + JSON.stringify(delta));
      const centered = delta.every(n => Math.abs(n) <= 2);
      if (process.env.PLANNER_TEST_EVIDENCE) {
        await page.screenshot({ path: path.join(process.env.PLANNER_TEST_EVIDENCE,
          'picker-' + viewport.width + (centered ? '-centered.png' : '-offset.png')) });
      }
      assert.ok(centered, 'text offset: ' + delta);
    } finally { release(); }
    await host.locator('.leaflet-container').waitFor();
    assert.equal(await status.count(), 0);
  });
}

test('picker download failure keeps a visible return action and preserves the name', async t => {
  const { page } = await fixture(t);
  await page.route('**/src_app_components_map-picker_map-picker_component_ts.js', route => route.abort());
  await newForm(page, 'Picker draft');
  await button(page, '確認').click();
  await page.locator('.gis-modal-host').getByRole('alert').waitFor();
  await button(page, '返回').click();
  assert.equal(await page.getByPlaceholder('輸入名稱').inputValue(), 'Picker draft');
});
