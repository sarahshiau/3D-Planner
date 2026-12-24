const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { atBothWidths, button, capture, openCatalog } = require('./planner-style-browser.cjs');

const workbook = path.resolve(__dirname, '../src/assets/gltf/templates/ITRI_antenna_template_2G04X6B_20240708.xlsx');
const upload = { name: path.basename(workbook), mimeType: 'application/octet-stream', buffer: fs.readFileSync(workbook) };
const sha = value => createHash('sha256').update(value).digest('hex');

async function layout(card, kind) {
  await card.waitFor();
  const style = await card.evaluate(el => {
    const css = selector => getComputedStyle(el.querySelector(selector));
    return [css('.field-cell--range').gap, css('.field-cell--file').gap,
      css('.radio-inline input').width, css('.file-input').display, css('.form-row').gridTemplateColumns.split(' ')[0]];
  });
  assert.deepEqual(style, ['8px', '12px', '16px', 'none', kind === 'add' ? '160px' : '170px']);
  await capture(card, 'antenna-' + kind);
}

async function check({ page, settings }, origin, viewport) {
  settings.deviceCatalog = true;
  settings.antennas = [{ antennaID: 1, antennaName: 'Original', antennaType: 'Directional',
    protocol: '5G', freqStartMHz: 4800, freqEndMHz: 4900, ports: 4, property: 'customized' }];
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS' };
  const writes = [];
  let downloadedBytes;
  let releaseDownload;
  const ready = new Promise(resolve => { releaseDownload = resolve; });
  await page.route(/\/api\/getAntennaRawData\//, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    await ready;
    return route.fulfill({ headers, json: { rawData: [4800,4900].map(frequency=>({
      portName:'P1',portGain:8.5,frequency,pattern:[[0,0,0,1,1],[10,-1.2,-2.1,1,1]]
    })) } });
  });
  await page.route(/\/api\/(updateAntenna|uploadAntenna)\//, async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    const form = await new Response(req.postDataBuffer(), { headers: { 'Content-Type': req.headers()['content-type'] } }).formData();
    const name = form.get('antennaName'), file = form.get('file');
    assert.ok(file, 'add and replacement both send an Excel file');
    if (file) {
      assert.equal(form.get('sha256sum'), sha(req.method() === 'POST' ? fs.readFileSync(workbook) : downloadedBytes));
      assert.equal(form.get('band'), '[4800,4900]');
      assert.equal(sha(Buffer.from(await file.arrayBuffer())), form.get('sha256sum'));
    }
    writes.push([req.method(), name, form.get('antennaType'), form.get('protocol')]);
    if (req.method() === 'POST') settings.antennas.push({ ...settings.antennas[0], antennaID: 2, antennaName: name });
    else settings.antennas[0].antennaName = name;
    return route.fulfill({ headers, json: { antennaId: 2 } });
  });
  const list = await openCatalog(page, origin, '天線管理', 'antenna');
  const row = name => list.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
  const add = page.locator('app-antenna-add-modal .modal-card'), edit = page.locator('app-antenna-edit-modal .modal-card');
  await button(list, '新增').click();
  await layout(add, 'add');
  const nameInput = add.locator('input[formcontrolname=name]');
  const maxName = 'Antenna_12345678';
  await nameInput.fill(maxName);
  await nameInput.press('X');
  assert.equal(await nameInput.inputValue(), maxName, 'typing stops at 16 characters');
  await nameInput.fill('');
  await page.keyboard.insertText(maxName + 'extra');
  assert.equal(await nameInput.inputValue(), maxName, 'a single insertion also respects the name limit');
  await button(add, '取消').click();
  await add.waitFor({ state: 'detached' });
  await button(list, '新增').click();
  for (const [key, value] of Object.entries({ name: maxName, vendor: 'Vendor', model: 'Model',
    count: '4', freqStartMHz: '4700', freqEndMHz: '4900' })) {
    await add.locator('[formcontrolname=' + key + ']').fill(value);
  }
  await add.getByRole('combobox').selectOption('全向');
  await add.getByRole('radio', { name: 'Wi-Fi' }).check();
  await add.locator('input[type=file]').setInputFiles(upload);
  await add.locator('.file-name').getByText(path.basename(workbook), { exact: true }).waitFor();
  await button(page.locator('.planner-modal-card').filter({ hasText: '自動修正' }), '確定').click();
  assert.equal(await add.locator('[formcontrolname=freqStartMHz]').inputValue(), '4800');
  await button(add, '確定').click();
  await button(page.locator('.planner-modal-card').filter({ hasText: '新增成功' }), '確定').click();
  await row(maxName).waitFor();
  await button(row('Original'), '編輯').click();
  await layout(edit, 'edit');
  assert.deepEqual(await edit.locator('.field-cell--range input').evaluateAll(els => els.map(e => e.value)), ['4800', '4900']);
  const remote = edit.locator('.remote-xlsx-link');
  assert.equal((await remote.textContent()).trim(), 'Original.xlsx');
  const downloading = page.waitForEvent('download');
  await remote.click();
  await edit.locator('.remote-xlsx-link[aria-disabled=true]').waitFor();
  assert.equal(await remote.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  releaseDownload();
  const downloaded = await downloading;
  assert.equal(downloaded.suggestedFilename(), 'Original.xlsx');
  downloadedBytes = fs.readFileSync(await downloaded.path());
  const book = require('xlsx').read(downloadedBytes);
  assert.deepEqual(book.SheetNames.map(name => {
    const sheet = book.Sheets[name];
    return [sheet.B1.v, sheet.B2.v, sheet.B3.v, sheet.B7.v, sheet.C7.v, sheet.E7.v, sheet.F7.v];
  }), [4800,4900].map(frequency => ['P1',frequency,8.5,10,-1.2,10,-2.1]));
  await edit.locator('input[type=file]').setInputFiles(upload);
  await edit.getByText(path.basename(workbook), { exact: true }).waitFor();
  assert.equal(await remote.count(), 0);
  await edit.getByRole('textbox').first().fill('Discard');
  await button(edit, '取消').click();
  await edit.waitFor({ state: 'detached' });
  await button(row('Original'), '編輯').click();
  assert.equal(await edit.getByRole('textbox').first().inputValue(), 'Original');
  await edit.locator('input[type=file]').setInputFiles({name:'Original.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:downloadedBytes});
  await edit.getByRole('textbox').first().fill('Edited');
  await edit.getByRole('combobox').selectOption('指向');
  await button(edit, '確定').click();
  await row('Edited').waitFor();
  assert.deepEqual(writes, [['POST', maxName, '全向', 'Wi-Fi'], ['PUT', 'Edited', '指向', '5G']]);
  console.log(viewport.width, 'antenna field layout, frequency, workbook, pending download, save and cancel passed');
  return page.evaluate(() => [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
    .flatMap(s => [...s.cssRules]).filter(r => r.selectorText?.includes('.antenna-form') && !r.selectorText.includes(':lang(')).length);
}

atBothWidths(check).then(counts => assert.deepEqual(counts, [11, 11]))
  .catch(error => { console.error(error); process.exitCode = 1; });
