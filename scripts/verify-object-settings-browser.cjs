const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, captureFailure } = require('./browser-ci/evidence.cjs');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');
const { checkDialogActions } = require('./planner-style-browser.cjs');

const bounds = { south: 24.774, west: 121.045, north: 24.77425, east: 121.04527 };
const project = { groupId: 1, taskId: 'settings', taskName: 'Object settings', protocol: '5G', groupTask: [] };
const pathLossModels = [
  { id: 31, name: 'Office', distancePowerLoss: 24, floorPenetrationLoss: 9 },
  { id: 32, name: 'Hall', distancePowerLoss: 32, floorPenetrationLoss: 12 },
];
const history = {
  ...project, metadata: { ...project, sessionId: 'fixture', result: 0 },
  input: {
    map: { protocol: '5G', mapSource: { gis: { bbox: bounds } }, gpsBounds: bounds, length: 28, width: 28,
      height: [{ sliceHeight: [1.05] }], floorInfo: [{ floorHeight: 15 }], resolution: 1 },
    risList: { defaultRis: [{ position: [2, 2, 0], modelId: 71, profileId: 72, insHorizontal: 10 }] },
    ueList: [{ position: [3, 4, 1], rxGain: 3 }],
    field: { regionalDivision: [{ regionId: 1, pathLossModel: { id: 31 },
      shape: { vertices: [[2, 3], [5, 3], [5, 6], [2, 6]], rotateCenter: [3.5, 4.5] } }] },
  },
};

async function sharedStyleCopies(page) {
  return page.evaluate(() => {
    let copies = 0;
    for (const sheet of document.styleSheets) {
      if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
      for (const rule of sheet.cssRules) {
        if (rule.selectorText?.includes('.form-row') && rule.style.gridTemplateColumns.startsWith('132px')
            && rule.style.columnGap === '16px' && rule.style.minHeight === '48px') copies++;
      }
    }
    return copies;
  });
}

async function checkLayout(page, overlay, name, desktopWidth) {
  const card = overlay.locator('.modal-card');
  await page.mouse.move(0, 0);
  const layout = await card.evaluate(card => {
    const rect = card.getBoundingClientRect();
    const row = card.querySelector('.form-row');
    return {
      width: rect.width, x: rect.x, y: rect.y, bottom: rect.bottom, radius: getComputedStyle(card).borderRadius,
      tracks: row ? getComputedStyle(row).gridTemplateColumns.split(' ') : [],
      table: card.querySelector('.zone-table')?.getBoundingClientRect().width,
    };
  });
  const viewport = page.viewportSize();
  assert.ok(Math.abs(layout.width - Math.min(desktopWidth, viewport.width - 48)) < 1, name + ' ' + JSON.stringify(layout));
  assert.ok(layout.x >= 0 && layout.y >= 0 && layout.bottom <= viewport.height + 1, name);
  assert.equal(layout.radius, '21px', name);
  await checkDialogActions(card, '.modal-footer', name);
  if (name === 'zone-pathloss') assert.ok(layout.table > 0 && layout.table <= layout.width, name);
  else if (viewport.width <= 640) assert.equal(layout.tracks.length, 1, name);
  else assert.deepEqual([layout.tracks.length, layout.tracks[0]], [2, '132px'], name);
  if (process.env.PLANNER_DIALOG_CAPTURES) {
    fs.mkdirSync(process.env.PLANNER_DIALOG_CAPTURES, { recursive: true });
    await card.screenshot({ path: path.join(process.env.PLANNER_DIALOG_CAPTURES, viewport.width + '-' + name + '.png'), animations: 'disabled' });
  }
}

function openFieldSettings(page, label, title) {
  const section = page.locator('app-edit-field-panel .field-accordion-item').filter({
    has: page.getByText(label, { exact: true }),
  });
  return async () => {
    const button = section.getByTitle(title, { exact: true });
    if (!await button.isVisible()) await section.locator('.field-accordion-header').click();
    await button.click();
  };
}

async function verifyViewport(browser, origin, viewport) {
  const { page, settings, errors } = await browserFixture(browser, origin, { enableRis: true });
  settings.history = [project];
  settings.storedResult = history;
  settings.deviceCatalog = true;
  settings.materials = [{ id: 2, name: 'Concrete', decayCoefficient: 12 }, { id: 9, name: 'Glass', decayCoefficient: 6.25 }];
  settings.pathLossModels = pathLossModels;
  page.setDefaultTimeout(10000);
  try {
    await page.setViewportSize(viewport);
    await page.goto(origin + '/project/new');
    const edit = page.getByTitle('編輯', { exact: true });
    await edit.waitFor();
    assert.equal(await sharedStyleCopies(page), 0, 'no object settings on the project list');
    await edit.click();
    const canvas = page.locator('app-edit-scene canvas.shared-canvas');
    await canvas.waitFor();
    await page.locator('app-edit-scene .loading-overlay').waitFor({ state: 'hidden' });
    const copies = [await sharedStyleCopies(page)];
    const box = await canvas.boundingBox();
    const place = async (tool, name, offset) => {
      const tray = page.locator('app-left-sidebar').getByTitle(tool, { exact: true });
      await tray.click();
      await page.locator('.leftsidepatal-btn').filter({ hasText: name }).click();
      await tray.click();
      const position = { x: Math.round(box.width / 2 + offset), y: Math.round(box.height * .56) };
      await canvas.click({ position });
      return position;
    };
    const station = await place('通訊元件', '5G基站', -40);
    const obstacle = await place('基本物件', '立方體', 40);
    const menu = page.locator('app-gis-context-menu .floating-menu');
    const openScene = (position, name) => async () => {
      if (!await menu.getByText(name, { exact: true }).isVisible()) {
        await canvas.click({ button: 'right', position: { x: position.x, y: position.y - 2 } });
      }
      await menu.getByText(name, { exact: true }).click();
    };
    await openScene(obstacle, '物件大小/位置設定')();
    const groups = menu.locator('.properties-content .property-group');
    assert.deepEqual(await groups.nth(0).locator('.axis-input .axis-label').allTextContents(), ['長', '寬', '高度']);
    const lengths = await groups.nth(0).locator('input').evaluateAll(inputs =>
      inputs.map(input => input.getBoundingClientRect().y));
    assert.ok(lengths.every(y => Math.abs(y - lengths[0]) < 1));
    assert.equal(await groups.nth(1).locator('label').first().innerText(), '角度');
    assert.ok((await groups.nth(1).locator('input').boundingBox()).y > lengths[0]);
    await menu.getByRole('button', { name: '確定', exact: true }).click();
    async function exercise({ name, width, open, control, draft, saved, select, ready }) {
      const overlay = page.locator('app-' + name + '-settings-modal .modal-overlay:visible');
      const input = overlay.locator(control);
      const show = async () => {
        await open();
        await overlay.waitFor();
        if (ready) await overlay.getByRole('option', { name: ready, exact: true }).waitFor({ state: 'attached' });
      };
      const value = () => select ? input.locator('option:checked').innerText() : input.inputValue();
      const change = next => select ? input.selectOption({ label: next }) : input.fill(next);
      const close = async label => {
        await overlay.getByRole('button', { name: label, exact: true }).click();
        await overlay.waitFor({ state: 'hidden' });
      };
      await show();
      await checkLayout(page, overlay, name, width);
      if (name === 'object') {
        const fields = ['length', 'width', 'obstacleHeight', 'angle'].map(key => overlay.locator('[formcontrolname=' + key + ']'));
        const [lengthBox, widthBox, heightBox, angleBox] = await Promise.all(fields.map(field => field.boundingBox()));
        assert.ok(lengthBox.x < widthBox.x && widthBox.x < heightBox.x, 'length, width, height from left to right');
        assert.ok(Math.abs(lengthBox.y - widthBox.y) < 1 && Math.abs(widthBox.y - heightBox.y) < 1);
        assert.ok(angleBox.y >= heightBox.y + heightBox.height, 'angle is on the following row');
        const base = await overlay.locator('[formcontrolname=startHeight]').inputValue();
        await fields[2].fill('7.25');
        await fields[3].fill('32');
        await close('確定');
        await page.getByRole('button', { name: 'English', exact: true }).click();
        await openScene(obstacle, 'Material selection')();
        await overlay.getByText('Basic object settings', { exact: true }).waitFor();
        await checkLayout(page, overlay, 'object-en', width);
        assert.equal(await overlay.getByLabel('Height (m)').inputValue(), '7.25');
        assert.equal(await overlay.getByLabel('Angle', { exact: true }).inputValue(), '32');
        await close('OK');
        await page.getByRole('button', { name: '繁體中文', exact: true }).click();
        await show();
        assert.equal(await fields[2].inputValue(), '7.25');
        assert.equal(await fields[3].inputValue(), '32');
        assert.equal(await overlay.locator('[formcontrolname=startHeight]').inputValue(), base);
      }
      copies.push(await sharedStyleCopies(page));
      const original = (await value()).trim();
      assert.notEqual(draft, original, name + ' must change the input before cancel');
      await change(draft);
      if (name === 'object') await overlay.getByText('6.25', { exact: true }).waitFor();
      await close('取消');
      await show();
      const afterCancel = (await value()).trim();
      assert.equal(afterCancel, name === 'object' ? draft : original, name + ' cancel');
      assert.notEqual(saved, afterCancel, name + ' must change the input before confirm');
      await change(saved);
      await close('確定');
      await show();
      assert.equal((await value()).trim(), saved, name + ' confirm');
      await close('取消');
      await page.keyboard.press('Escape');
    }
    await exercise({ name: 'antenna', width: 500, open: openScene(station, '天線參數'), control: '[formcontrolname=gain]', draft: '16', saved: '19' });
    await exercise({ name: 'existing-bs', width: 600, open: openScene(station, '基站參數'), control: '[formcontrolname=txPower]', draft: '36', saved: '38', ready: 'Fixture antenna' });
    await exercise({ name: 'object', width: 520, open: openScene(obstacle, '材質設定'), control: '[formcontrolname=materialId]', select: true, draft: 'Glass', saved: 'Concrete', ready: 'Glass' });
    await page.locator('app-right-sidebar button[title="場域設定"]').click();
    await exercise({ name: 'intelligent-panel', width: 560, open: openFieldSettings(page, '場域內既有智慧反射面板位置', '設定'),
      control: '[formcontrolname=installHorizontalAngle]', draft: '12', saved: '22', ready: 'Fixture profile 72' });
    await exercise({ name: 'zone-pathloss', width: 640, open: openFieldSettings(page, '場域內自訂分區位置', '編輯衰減模型'),
      control: '.cell-model select', select: true, draft: 'Hall', saved: 'Hall', ready: 'Hall' });
    const ue = page.locator('app-ue-settings-modal .modal-card');
    const section = page.locator('app-edit-field-panel .field-accordion-item').filter({ hasText: '場域內行動終端分佈資訊' });
    await section.locator('.field-accordion-header').click();
    for (const [current, next, action] of [['3', '11', '取消'], ['3', '22', '確定'], ['22', '22', '取消']]) {
      await section.getByRole('button', { name: 'settings', exact: true }).click();
      const gain = ue.getByLabel('接收增益');
      assert.equal(await gain.inputValue(), current);
      const box = await ue.boundingBox();
      assert.ok(Math.abs(box.width - Math.min(560, viewport.width - 48)) < 1);
      await checkDialogActions(ue, '.modal-footer', 'ue');
      await gain.fill(next);
      await ue.getByRole('button', { name: action, exact: true }).click();
      await ue.waitFor({ state: 'hidden' });
    }
    copies.push(await sharedStyleCopies(page));
    assert.deepEqual(errors, []);
    console.log('PASS UE and five object settings layouts, inputs, confirm and cancel at', viewport.width, 'shared style copies', copies);
    return copies;
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGlbStyles(browser, origin) {
  const { page, settings, errors } = await browserFixture(browser, origin);
  settings.pathLossModels = pathLossModels;
  try {
    await page.goto(origin + '/project/new');
    await page.getByRole('button', { name: '新增專案', exact: true }).click();
    await page.getByPlaceholder('輸入名稱').fill('Object settings in GLB');
    await page.getByLabel('上傳 GLB 檔案').check();
    await page.locator('input[type=file]').setInputFiles(path.resolve(__dirname, '../src/assets/models/office_chair.glb'));
    await page.getByText(/已依 GLB 自動帶入場域尺寸/).waitFor();
    await page.getByRole('button', { name: '確認', exact: true }).click();
    const canvas = page.locator('app-glbmap canvas.shared-canvas');
    await canvas.waitFor();
    await page.locator('app-glbmap .loading-overlay').waitFor({ state: 'hidden' });
    const copies = [await sharedStyleCopies(page)];

    const zones = page.locator('app-left-sidebar').getByTitle('自訂分區', { exact: true });
    await zones.click();
    await page.locator('.leftsidepatal-btn').filter({ hasText: '自訂分區' }).click();
    await zones.click();
    await canvas.click();
    await page.locator('app-right-sidebar button[title="場域設定"]').click();
    const openZone = openFieldSettings(page, '場域內自訂分區位置', '編輯衰減模型');
    await openZone();
    const dialog = page.locator('app-zone-pathloss-settings-modal .modal-overlay:visible');
    await dialog.locator('select').selectOption({ label: 'Hall' });
    copies.push(await sharedStyleCopies(page));
    await dialog.getByRole('button', { name: '確定', exact: true }).click();
    await openZone();
    assert.equal((await dialog.locator('option:checked').innerText()).trim(), 'Hall');
    await dialog.locator('select').selectOption({ label: 'Office' });
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await openZone();
    assert.equal((await dialog.locator('option:checked').innerText()).trim(), 'Hall');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await page.getByRole('button', { name: '回專案列表' }).click();
    await page.getByRole('button', { name: '新增專案', exact: true }).waitFor();
    assert.equal(await sharedStyleCopies(page), 0, 'remove editor styles when leaving GLB');
    assert.deepEqual(errors, []);
    console.log('PASS GLB zone settings and return to project list; shared style copies', copies);
    return copies;
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

(async () => {
  const origin = await startEditorServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const copies = [];
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      copies.push(...await verifyViewport(browser, origin, viewport));
    }
    copies.push(...await verifyGlbStyles(browser, origin));
    assert.deepEqual([...new Set(copies)], [1], 'all object settings share one copy of the form styles');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(stopEditorServer);
