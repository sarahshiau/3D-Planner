const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

const workbook = path.join(__dirname, '../src/assets/templates/ITRI_RIS_Profile_template.xlsx');
const fileName = path.basename(workbook);
const uploadFile = { name: fileName, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync(workbook) };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function catalogFixture(page) {
  const panels = [{
    id: 71, risName: 'SeedRIS', property: 'customized', type: 'Active', manufacturer: 'Fixture',
    materialId: 1, frequency: [3600, 3700], elementNumber: [15, 10], elementSize: [1.25, 2], risEnergy: 4, risCost: 19,
  }];
  const profiles = [{
    risID: 71, profileID: 81, profileName: 'SeedProfile', incHorizontal: [5, 10], incVertical: [0, 30],
    refHorizontal: 12, refVertical: 15, refCoefficient: 3,
  }];
  const writes = [];
  const headers = {
    'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Allow-Headers': '*',
  };
  await page.route(/\/api\/(?:getRis(?:Material|Profiles|RawData)?|(?:add|update)Ris(?:Profile)?)\//, async route => {
    const request = route.request();
    const [, , endpoint, owner] = new URL(request.url()).pathname.split('/');
    const reply = json => route.fulfill({ headers, json });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (endpoint === 'getRis') return reply(panels);
    if (endpoint === 'getRisMaterial') return reply([{ id: 1, name: 'Copper' }]);
    if (endpoint === 'getRisProfiles') return reply(profiles.filter(profile => profile.risID === Number(owner)));
    if (endpoint === 'getRisRawData') return reply({ rowElement: 1, columnElement: 1, patternRaw: { 0: [0] }, radiationRaw: [[0]] });

    if (endpoint.endsWith('Profile')) {
      const form = await new Response(request.postDataBuffer(), { headers: { 'content-type': request.headers()['content-type'] } }).formData();
      const file = form.get('file');
      const body = Object.fromEntries(form);
      const profileID = Number(body.profileId || 81 + profiles.length);
      const profile = {
        risID: Number(owner), profileID, profileName: body.profileName,
        incHorizontal: JSON.parse(body.incHorizontal), incVertical: JSON.parse(body.incVertical),
        refHorizontal: Number(body.refHorizontal), refVertical: Number(body.refVertical), refCoefficient: Number(body.refCoefficient),
      };
      writes.push({ endpoint, method: request.method(), profile, checksum: body.sha256sum, name: file?.name,
        fileHash: file && digest(Buffer.from(await file.arrayBuffer())) });
      if (endpoint === 'addRisProfile') profiles.push(profile);
      else Object.assign(profiles.find(item => item.profileID === profileID), profile);
      return reply({ msg: 'ok' });
    }

    const body = request.postDataJSON();
    writes.push({ endpoint, method: request.method(), body });
    if (endpoint === 'addRis') {
      panels.push({ ...body, id: 72 });
      return reply({ id: 72, msg: 'ok' });
    }
    const panel = panels.find(item => item.id === body.id);
    if (!panel) return route.fulfill({ headers, status: 422, json: { statusCode: '400_001', msg: 'Missing or invalid id' } });
    Object.assign(panel, body);
    return reply({ msg: 'ok' });
  });
  return writes;
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const card = (page, kind) => page.locator('app-' + kind + '-modal > .modal-overlay > .modal-card');
const row = (list, name) => list.locator('tbody tr').filter({ has: list.page().getByText(name, { exact: true }) });
const field = (form, label) => form.locator('.form-row').filter({ has: form.page().getByText(label, { exact: true }) }).locator('input, select');

async function sharedGrids(page) {
  return page.evaluate(() => [...document.styleSheets]
    .filter(sheet => !sheet.href || new URL(sheet.href).origin === location.origin)
    .flatMap(sheet => [...sheet.cssRules])
    .filter(rule => rule.selectorText?.includes('.form-row') && rule.style.gridTemplateColumns === '170px 1fr' && rule.style.gap === '12px').length);
}

async function capture(page, dialog, name) {
  await dialog.waitFor();
  const box = await dialog.boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(box.width > 200 && box.x >= -1 && box.y >= -1 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
    name + ' fits ' + width + 'px');
  if (!name.endsWith('-help')) {
    const hardware = name === 'ris-edit' || name === 'ris-add-step1';
    const layout = await dialog.locator('.form-grid > .form-row').evaluateAll(rows => rows.map(row => {
      const label = row.querySelector('.label-cell');
      const field = row.querySelector('.field-cell');
      return { label: label.firstChild.textContent.trim(), top: row.getBoundingClientRect().top,
        gap: field.getBoundingClientRect().left - label.getBoundingClientRect().right };
    }));
    const labels = hardware ? ['名稱', '類型', '運作頻段(MHz)', '製造商', '材質', '元件數量', '元件尺寸(mm)', '平均功耗', '價格']
      : ['配置名稱', '入射水平角範圍', '入射垂直角範圍', '反射水平角', '反射垂直角', '反射係數大小(dB)', name === 'ris-config-edit' ? '場型數據 (選填)' : '場型數據'];
    assert.deepEqual(layout.map(row => row.label), labels, name + ' fields in display order');
    assert.ok(layout.every((row, i) => row.gap === 12 && (!i || row.top > layout[i - 1].top)), name + ' label and input columns');
  }
  if (!process.env.PLANNER_DIALOG_CAPTURES) return;
  fs.mkdirSync(process.env.PLANNER_DIALOG_CAPTURES, { recursive: true });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.mouse.move(0, 0);
  await dialog.screenshot({ path: path.join(process.env.PLANNER_DIALOG_CAPTURES, width + '-' + name + '.png'),
    animations: 'disabled', caret: 'hide' });
}

async function upload(form) {
  const chooser = form.page().waitForEvent('filechooser');
  await form.getByRole('button', { name: /上傳(新)?檔案/ }).click();
  await (await chooser).setFiles(uploadFile);
  await form.getByText(fileName, { exact: true }).waitFor();
}

async function checkHelp(page, form, kind) {
  const labels = ['入射水平角範圍', '入射垂直角範圍', '反射水平角', '反射垂直角'];
  const links = button(form, '(詳)');
  assert.equal(await links.count(), labels.length);
  for (const [index, label] of labels.entries()) {
    await links.nth(index).click();
    const inline = kind === 'ris-add';
    const help = inline ? page.locator('app-ris-add-modal .angle-help-card') : card(page, 'ris-angle-help');
    await help.getByText(inline ? 'RIS 角度說明' : label, { exact: true }).waitFor();
    const image = help.getByRole('img', { name: 'RIS angle help' });
    assert.ok(await image.evaluate(async el => { await el.decode(); return el.naturalWidth > 0 && el.clientWidth > 0; }));
    if (index === 0) await capture(page, help, kind + '-help');
    await help.locator('.close-btn').click();
    await help.waitFor({ state: 'detached' });
    assert.ok(await form.isVisible());
  }
}

async function fillPanel(form) {
  for (const [label, values] of [
    ['名稱', ['PanelNew']], ['製造商', ['Fixture']], ['運作頻段(MHz)', ['3600', '3700']],
    ['元件數量', ['15', '10']], ['元件尺寸(mm)', ['1.25', '2']], ['平均功耗', ['4']], ['價格', ['19']],
  ]) {
    for (const [i, value] of values.entries()) await field(form, label).nth(i).fill(value);
  }
  await field(form, '材質').selectOption('1');
}

async function confirm(form, message) {
  await button(form, '確定').click();
  const alert = form.page().locator('.planner-modal-card').filter({ hasText: message });
  await button(alert, '確定').click();
  await alert.waitFor({ state: 'detached' });
  await form.waitFor({ state: 'detached' });
}

async function checkViewport(browser, origin, viewport) {
  const { page, errors } = await browserFixture(browser, origin, { enableRis: true });
  page.setDefaultTimeout(10000);
  const copies = [];
  try {
    await page.setViewportSize(viewport);
    const writes = await catalogFixture(page);
    await page.goto(origin + '/project/new');
    await button(page, 'menu').click();
    copies.push(await sharedGrids(page));
    await button(page.locator('app-topbar-panel'), '智慧反射面板管理').click();
    const list = card(page, 'ris-manage');
    await list.getByText('自訂', { exact: true }).click();
    const add = card(page, 'ris-add');
    await button(list, '新增').click();
    await capture(page, add, 'ris-add-step1');
    await fillPanel(add);
    await button(add, '下一步').click();
    await button(add, '上一步').click();
    assert.equal(await field(add, '名稱').inputValue(), 'PanelNew');
    await button(add, '下一步').click();
    await upload(add);
    assert.equal(await field(add, '配置名稱').inputValue(), 'Profile1');
    await capture(page, add, 'ris-add-step2');
    await checkHelp(page, add, 'ris-add');
    copies.push(await sharedGrids(page));
    await button(add, '取消').click();
    await add.waitFor({ state: 'detached' });
    assert.equal(writes.length, 0);
    await button(list, '新增').click();
    assert.equal(await field(add, '名稱').inputValue(), '');
    await fillPanel(add);
    await button(add, '下一步').click();
    await add.getByText('未選擇檔案', { exact: true }).waitFor();
    await upload(add);
    await confirm(add, '新增成功');
    await row(list, 'PanelNew').waitFor();

    const edit = card(page, 'ris-edit');
    await button(row(list, 'SeedRIS'), '編輯').click();
    await capture(page, edit, 'ris-edit');
    copies.push(await sharedGrids(page));
    await field(edit, '名稱').fill('Discard');
    await button(edit, '取消').click();
    await edit.waitFor({ state: 'detached' });
    assert.equal(writes.length, 2);
    await button(row(list, 'SeedRIS'), '編輯').click();
    assert.equal(await field(edit, '名稱').inputValue(), 'SeedRIS');
    await field(edit, '名稱').fill('PanelEdited');
    await confirm(edit, '更新成功');
    await button(row(list, 'PanelEdited'), '查看').click();
    const configList = card(page, 'ris-config-manage');
    for (const action of ['add', 'edit']) {
      const adding = action === 'add';
      const kind = 'ris-config-' + action;
      const dialog = card(page, kind);
      const open = () => button(adding ? configList : row(configList, 'SeedProfile'), adding ? '新增' : '編輯').click();
      const name = field(dialog, '配置名稱');
      await open();
      await capture(page, dialog, kind);
      copies.push(await sharedGrids(page));
      await checkHelp(page, dialog, kind);
      await upload(dialog);
      assert.equal(await name.inputValue(), adding ? 'Profile1' : 'SeedProfile');
      await name.fill('Discard');
      const count = writes.length;
      await button(dialog, '取消').click();
      await dialog.waitFor({ state: 'detached' });
      assert.equal(writes.length, count);
      await open();
      assert.equal(await name.inputValue(), adding ? '' : 'SeedProfile');
      await dialog.getByText('未選擇檔案', { exact: true }).waitFor();
      await upload(dialog);
      const saved = adding ? 'ProfileNew' : 'ProfileEdited';
      await name.fill(saved);
      await confirm(dialog, adding ? '新增成功' : '更新成功');
      await row(configList, saved).waitFor();
    }
    assert.deepEqual(writes.map(item => [item.method, item.endpoint]), [
      ['POST', 'addRis'], ['POST', 'addRisProfile'], ['PUT', 'updateRis'], ['POST', 'addRisProfile'], ['PUT', 'updateRisProfile'],
    ]);
    assert.deepEqual(writes[0].body.elementNumber, [15, 10]);
    assert.equal(writes[0].body.risName, 'PanelNew');
    assert.equal(writes[2].body.id, 71);
    assert.ok(!('risId' in writes[2].body) && !('risID' in writes[2].body));
    assert.equal(writes[2].body.risName, 'PanelEdited');
    const expectedHash = digest(uploadFile.buffer);
    for (const write of [writes[1], writes[3], writes[4]]) {
      assert.equal(write.name, fileName);
      assert.equal(write.fileHash, expectedHash);
      assert.equal(write.checksum, expectedHash);
    }
    assert.deepEqual([writes[1], writes[3], writes[4]].map(w => [w.profile.risID, w.profile.profileName, w.profile.incHorizontal]), [
      [72, 'Profile1', [40, 60]], [71, 'ProfileNew', [40, 60]], [71, 'ProfileEdited', [5, 10]],
    ]);
    assert.equal(writes[4].profile.profileID, 81);
    await button(configList, 'close').click();
    await button(list, 'close').click();
    copies.push(await sharedGrids(page));
    assert.deepEqual(errors, []);
    console.log(viewport.width + 'px: four forms, navigation, help, file contents, saves and cancellations passed; grid copies ' + copies.join('/'));
    return copies;
  } finally {
    await page.close();
  }
}

async function run() {
  const origin = await startEditorServer();
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || undefined });
  try {
    const login = await browser.newPage();
    await login.goto(origin + '/login');
    await login.locator('input[type=password]').waitFor();
    assert.equal(await sharedGrids(login), 0, 'RIS form styles must be absent from login');
    await login.close();
    const samples = [];
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      samples.push(...await checkViewport(browser, origin, viewport));
    }
    assert.deepEqual(samples, samples.map(() => 1), 'one shared grid from top bar mount through closing every form');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(stopEditorServer);
