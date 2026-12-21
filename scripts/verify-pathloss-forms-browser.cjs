const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { atBothWidths, button, openCatalog, capture } = require('./planner-style-browser.cjs');

const filename = 'ITRI_pathlossmodel_template.xlsx';
const workbook = fs.readFileSync(path.join(__dirname, '../src/assets/templates', filename));
const sha = value => createHash('sha256').update(value).digest('hex');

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
  settings.pathLossModels = [];
  await page.route(/\/api\/(addPathLossModel|updatePathLossModel|calculatePathLossModel)\//, async route => {
    const req = route.request(), endpoint = new URL(req.url()).pathname.split('/')[2];
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    if (endpoint === 'calculatePathLossModel') {
      const form = await new Response(req.postDataBuffer(), { headers: { 'Content-Type': req.headers()['content-type'] } }).formData();
      const file = form.get('file');
      writes.push([endpoint, form.get('name'), file.name, form.get('sha256sum'), sha(Buffer.from(await file.arrayBuffer()))]);
      settings.pathLossModels.push({ id: settings.pathLossModels.length + 1, name: form.get('name'), distancePowerLoss: 27, floorPenetrationLoss: 9, property: 'customized' });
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
  await button(row('Edited'), '編輯').click();
  // Chromium omits disk-backed file bytes from intercepted request bodies.
  await edit.locator('input[type=file]').setInputFiles({
    name: path.basename(replacement), mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer,
  });
  await edit.getByText(path.basename(replacement), { exact: true }).waitFor();
  assert.equal(writes.length, 2);
  await button(edit, '確定').click();
  await edit.waitFor({ state: 'detached' });
  assert.deepEqual(writes.slice(2), [
    ['calculatePathLossModel', 'Edited', path.basename(replacement), expectedHash, expectedHash],
    ['updatePathLossModel', 'PUT', { id: 1, name: 'Edited', distancePowerLoss: 27, floorPenetrationLoss: 9 }],
  ]);
  console.log(viewport.width, 'replacement verified against mock API', writes.slice(2));
  assert.equal(settings.pathLossModels.length, 2, 'mock calculation creates a separate model');
  await button(list, '新增').click();
  await add.getByRole('radio', { name: '匯入檔案' }).check();
  assert.ok(await fields.nth(1).isDisabled() && await fields.nth(2).isDisabled());
  await fields.nth(0).fill('Imported');
  await download(add);
  await add.locator('input[type=file]').setInputFiles({ name: filename, mimeType: 'application/octet-stream', buffer: workbook });
  await capture(add, 'pathloss-import');
  await button(add, '確定').click();
  await button(alert.filter({ hasText: /27 log10 d/ }), '確定').click();
  await row('Imported').waitFor();
  assert.deepEqual(writes, [
    ['addPathLossModel', 'POST', { name: 'Manual', distancePowerLoss: 24, floorPenetrationLoss: 8, property: 'customized' }],
    ['updatePathLossModel', 'PUT', { id: 1, name: 'Edited', distancePowerLoss: 28, floorPenetrationLoss: 8 }],
    ['calculatePathLossModel', 'Edited', path.basename(replacement), expectedHash, expectedHash],
    ['updatePathLossModel', 'PUT', { id: 1, name: 'Edited', distancePowerLoss: 27, floorPenetrationLoss: 9 }],
    ['calculatePathLossModel', 'Imported', filename, sha(workbook), sha(workbook)],
  ]);
  console.log(viewport.width, 'path loss formula, columns, download, import, save and cancel passed');
  return page.evaluate(() => {
    const rules = [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
      .flatMap(s => [...s.cssRules]).filter(r => r.style?.length && r.selectorText?.includes('.pathloss-form') && !r.selectorText.includes(':lang('));
    return [rules.length, rules.filter(r => /\.(ris-form|material-form|catalog-list)/.test(r.selectorText)).length];
  });
}
atBothWidths(run).then(results => { for (const counts of results) assert.deepEqual(counts, [28, 13]); })
  .catch(error => { console.error(error); process.exitCode = 1; });
