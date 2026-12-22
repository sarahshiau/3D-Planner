const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { atBothWidths, button, openCatalog, capture } = require('./planner-style-browser.cjs');

const filename = 'ITRI_pathlossmodel_template.xlsx';
const workbook = fs.readFileSync(path.join(__dirname, '../src/assets/templates', filename));
const sha = value => createHash('sha256').update(value).digest('hex');

function shortWorkbook() {
  const xlsx = require('xlsx');
  const book = xlsx.read(workbook);
  const sheet = book.Sheets[book.SheetNames[0]];
  // Keep the real headers but only the first measurement.
  sheet['!ref'] = 'A1:F8';
  return xlsx.write(book, { type: 'buffer', bookType: 'xlsx' });
}

async function checkLayout(card, kind) {
  await card.locator('.formula-text').getByText(/20 log10 f/).waitFor();
  const layout = await card.evaluate(el => ({
    labels: [...el.querySelectorAll('.form-row > .label-cell')].map(node => node.getBoundingClientRect().width),
    small: el.querySelector('.text-input--sm').getBoundingClientRect().width,
    footer: getComputedStyle(el.querySelector('.modal-footer')).justifyContent,
  }));
  assert.ok(layout.labels.length >= 3 && layout.labels.every(w => w === (kind === 'add' ? 200 : 160)));
  assert.equal(layout.small, 140);
  assert.match(layout.footer, /^(flex|flow)-end$/);
  await capture(card, 'pathloss-' + kind);
}

async function download(card) {
  const promise = card.page().waitForEvent('download');
  await card.getByRole('link', { name: /下載/ }).click();
  const file = await promise;
  assert.equal(file.suggestedFilename(), filename);
  assert.equal(sha(fs.readFileSync(await file.path())), sha(workbook));
}

async function run({ page, settings }, origin, viewport) {
  const writes = [];
  let rejection;
  let releaseImport;
  const holdImport = new Promise(resolve => { releaseImport = resolve; });
  let catalogReads = 0;
  page.on('request', req => {
    if (req.method() === 'GET' && req.url().includes('/api/getPathLossModel/')) catalogReads++;
  });
  settings.pathLossModels = [];
  await page.route(/\/api\/(addPathLossModel|updatePathLossModel|calculatePathLossModel)\//, async route => {
    const req = route.request(), endpoint = new URL(req.url()).pathname.split('/')[2];
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    if (endpoint === 'calculatePathLossModel') {
      const form = await new Response(req.postDataBuffer(), { headers: { 'Content-Type': req.headers()['content-type'] } }).formData();
      const file = form.get('file');
      const name = form.get('name');
      const ids = form.getAll('id');
      writes.push([endpoint, ids, name, file.name, form.get('sha256sum'), sha(Buffer.from(await file.arrayBuffer()))]);
      if (name === 'Imported') await holdImport;
      if (rejection) return route.fulfill({ headers, ...rejection });
      const existing = settings.pathLossModels.find(row => String(row.id) === ids[0]);
      if (settings.pathLossModels.some(row => row !== existing && row.name === name)) {
        return route.fulfill({ headers, status: 409, json: { msg: 'duplicate name' } });
      }
      const model = existing ?? { id: 26 + settings.pathLossModels.length, property: 'customized' };
      Object.assign(model, { name, distancePowerLoss: existing ? 27 : 31, floorPenetrationLoss: existing ? 9 : 0 });
      if (!existing) settings.pathLossModels.push(model);
      return route.fulfill({ headers, json: { id: model.id, msg: 'ok' } });
    } else {
      const body = req.postDataJSON();
      writes.push([endpoint, req.method(), body]);
      if (endpoint === 'addPathLossModel') settings.pathLossModels.push({ ...body, id: 1 });
      else Object.assign(settings.pathLossModels[0], body);
    }
    return route.fulfill({ headers, json: { id: settings.pathLossModels.length, insertId: 1, msg: 'ok' } });
  });
  const list = await openCatalog(page, origin, '無線衰減模型管理', 'pathloss-model');
  const add = page.locator('app-pathloss-model-add-modal .modal-card'), edit = page.locator('app-pathloss-model-edit-modal .modal-card');
  const row = name => list.locator('tbody tr').filter({ has: page.getByText(name, { exact: true }) });
  const alert = page.locator('.planner-modal-card');
  await button(list, '新增').click();
  await checkLayout(add, 'add');
  await add.getByRole('textbox').nth(0).fill('Discard');
  await button(add, '取消').click();
  await add.waitFor({ state: 'detached' });
  assert.equal(writes.length, 0);
  await button(list, '新增').click();
  const fields = add.getByRole('textbox');
  assert.equal(await fields.nth(0).inputValue(), '');
  for (const [i, value] of ['Manual', '24', '8'].entries()) await fields.nth(i).fill(value);
  await button(add, '確定').click();
  await button(alert.filter({ hasText: '新增成功' }), '確定').click();
  await button(row('Manual'), '編輯').click();
  await checkLayout(edit, 'edit');
  await download(edit);
  await edit.locator('input[type=file]').setInputFiles({ name: filename, mimeType: 'application/octet-stream', buffer: workbook });
  await edit.getByText(filename, { exact: true }).waitFor();
  await edit.getByRole('textbox').nth(0).fill('Discard');
  await button(edit, '取消').click();
  await edit.waitFor({ state: 'detached' });
  assert.equal(writes.length, 1);
  await button(row('Manual'), '編輯').click();
  assert.equal(await edit.getByRole('textbox').nth(0).inputValue(), 'Manual');
  await edit.getByRole('textbox').nth(0).fill('Edited');
  await edit.getByRole('textbox').nth(1).fill('28');
  await button(edit, '確定').click();
  await row('Edited').waitFor();
  const replacement = process.env.PATHLOSS_TEST_FILE || path.join(__dirname, '../src/assets/templates', filename);
  const buffer = fs.readFileSync(replacement);
  const expectedHash = sha(buffer);
  // Chromium omits disk-backed file bytes from intercepted request bodies.
  const upload = {
    name: path.basename(replacement), mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer,
  };
  for (const name of ['Edited', 'Renamed']) {
    await button(row('Edited'), '編輯').click();
    await edit.getByRole('textbox').first().fill(name);
    await edit.locator('input[type=file]').setInputFiles(upload);
    await edit.getByText(path.basename(replacement), { exact: true }).waitFor();
    const before = catalogReads;
    const response = page.waitForResponse(res => res.url().includes('/calculatePathLossModel/') && res.request().method() === 'POST');
    await button(edit, '確定').click();
    await response;
    assert.deepEqual(writes.at(-1)[1], ['1'], 'F12 sends the original model id once as multipart text');
    await edit.waitFor({ state: 'detached' });
    await row(name).getByText(/27 log10 d \+ 9/).waitFor();
    assert.equal(catalogReads - before, 1, 'the updated coefficients and the list use the same read');
    assert.equal(settings.pathLossModels.length, 1, 'replacement does not create a separate model');
  }
  await button(list, '新增').click();
  await add.getByRole('radio', { name: '匯入檔案' }).check();
  assert.ok(await fields.nth(1).isDisabled() && await fields.nth(2).isDisabled());
  await fields.nth(0).fill('Imported');
  await download(add);
  await add.locator('input[type=file]').setInputFiles({ name: filename, mimeType: 'application/octet-stream', buffer: workbook });
  await capture(add, 'pathloss-import');
  const beforeImport = catalogReads;
  await button(add, '確定').click();
  const pending = list.locator('tbody tr').filter({ hasText: 'Imported' });
  try {
    await pending.waitFor();
    assert.deepEqual(await pending.locator('.col-distancePowerLoss, .col-floorPenetrationLoss').allTextContents(),
      ['—', '—'], 'F13 an upload in progress must not display zero as the calculated coefficients');
  } finally {
    releaseImport();
  }
  await button(alert.filter({ hasText: /31 log10 d \+ 0/ }), '確定').click();
  await row('Imported').waitFor();
  assert.equal(catalogReads - beforeImport, 1, 'F13 reads the completed import once by its returned id');
  assert.deepEqual(writes, [
    ['addPathLossModel', 'POST', { name: 'Manual', distancePowerLoss: 24, floorPenetrationLoss: 8, property: 'customized' }],
    ['updatePathLossModel', 'PUT', { id: 1, name: 'Edited', distancePowerLoss: 28, floorPenetrationLoss: 8 }],
    ['calculatePathLossModel', ['1'], 'Edited', path.basename(replacement), expectedHash, expectedHash],
    ['calculatePathLossModel', ['1'], 'Renamed', path.basename(replacement), expectedHash, expectedHash],
    ['calculatePathLossModel', [], 'Imported', filename, sha(workbook), sha(workbook)],
  ]);
  console.log(viewport.width, 'path loss formula, columns, download, import, save and cancel passed');
  if (viewport.width === 1280) {
    const checkMessage = async pattern => {
      await alert.locator('.message').waitFor();
      assert.match(await alert.locator('.message').innerText(), pattern);
      await button(alert, '確定').click();
      await alert.waitFor({ state: 'detached' });
    };
    const importFile = async (name, buffer) => {
      await button(list, '新增').click();
      await add.getByRole('radio', { name: '匯入檔案' }).check();
      await fields.first().fill(name);
      await add.locator('input[type=file]').setInputFiles({ ...upload, buffer });
      await button(add, '確定').click();
    };
    const beforeErrors = catalogReads;
    rejection = { status: 422, json: { statusCode: '400_007', msg: '有效量測點不足 20 個' } };
    await importFile('TooShort', shortWorkbook());
    await checkMessage(/400_007.*量測點不足 20 個/);
    assert.equal(writes.at(-1)[2], 'TooShort');
    assert.equal(await row('TooShort').count(), 0);

    await button(row('Renamed'), '編輯').click();
    await edit.locator('input[type=file]').setInputFiles(upload);
    for (const [status, json, expected] of [
      [422, { statusCode: '400_009', msg: '所有量測點到基站的距離相同' }, /400_009.*距離相同/],
      [422, { statusCode: '400_008', msg: 'SHA-256 不一致' }, /400_008.*SHA-256/],
      [409, { msg: 'duplicate name' }, /已使用這個名稱/],
      [403, {}, /權限/],
      [404, {}, /不存在.*重新整理/],
      [415, {}, /副檔名/],
      [400, {}, /編號.*正整數/],
    ]) {
      rejection = { status, json };
      await button(edit, '確定').click();
      await checkMessage(expected);
      assert.ok(await edit.isVisible(), 'an unsuccessful replacement remains editable');
    }
    await button(edit, '取消').click();
    await row('Renamed').getByText(/27 log10 d \+ 9/).waitFor();
    assert.equal(catalogReads, beforeErrors);
    assert.equal(settings.pathLossModels.length, 2);
    assert.ok(writes.slice(5).every(write => write[0] === 'calculatePathLossModel'));

    // A 200 is committed even if the subsequent GET fails or only contains a same-name row with a different id.
    rejection = undefined;
    await page.route(/\/api\/getPathLossModel\//, route => route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' }, status: 503, json: {},
    }), { times: 1 });
    await importFile('Unavailable', workbook);
    await checkMessage(/已儲存.*重新整理清單/);
    await page.route(/\/api\/getPathLossModel\//, route => route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: [{ id: 99, name: 'Gone', distancePowerLoss: 1000, floorPenetrationLoss: 5, property: 'customized' }],
    }), { times: 1 });
    await importFile('Gone', workbook);
    await checkMessage(/已儲存.*重新整理清單/);
    assert.equal(catalogReads, beforeErrors + 2);
    console.log('F12/F13 file validation, rejected replacements and post-save read failures passed');
  }
  return page.evaluate(() => {
    const rules = [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
      .flatMap(s => [...s.cssRules]).filter(r => r.style?.length && r.selectorText?.includes('.pathloss-form') && !r.selectorText.includes(':lang('));
    return [rules.length, rules.filter(r => /\.(ris-form|material-form|catalog-list)/.test(r.selectorText)).length];
  });
}
atBothWidths(run).then(results => { for (const counts of results) assert.deepEqual(counts, [28, 13]); })
  .catch(error => { console.error(error); process.exitCode = 1; });
