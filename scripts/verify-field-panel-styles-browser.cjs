const assert = require('node:assert/strict');
const fs = require('node:fs');
const { atBothWidths, button, capture, gisHistory, openGis, openGlb } = require('./planner-style-browser.cjs');

async function field(page, kind) {
  await page.locator('app-right-sidebar').getByTitle('場域設定', { exact: true }).click();
  const panel = page.locator('app-edit-field-panel');
  const section = text => panel.locator('.field-accordion-item').filter({ has: page.getByText(text, { exact: true }) });
  const basic = section('場域基本資訊'), head = basic.locator('.field-accordion-header');
  const name = basic.locator('.basic-field-form input[type=text]').first();
  if (!await name.isVisible()) await head.click();
  await name.fill(kind + ' edited');
  await head.click();
  await name.waitFor({ state: 'hidden' });
  await head.click();
  assert.equal(await name.inputValue(), kind + ' edited');
  const zone = section('場域內自訂分區位置');
  await zone.locator('.field-accordion-header').click();
  const row = zone.locator('.simple-item').first();
  await row.locator('.simple-item-header > span').click();
  assert.ok(await row.evaluate(el => el.classList.contains('is-selected')));
  const angle = row.locator('.inline-input').last();
  await angle.fill('13');
  await angle.press('Tab');
  await zone.locator('.field-accordion-header').click();
  await row.waitFor({ state: 'hidden' });
  await zone.locator('.field-accordion-header').click();
  assert.equal(await angle.inputValue(), '13');
  await capture(zone.locator('.simple-item-header').first(), kind + '-selected-zone');
  return panel.evaluate(el => {
    const title = el.querySelector('.field-accordion-title');
    const rules = [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
      .flatMap(s => [...s.cssRules]).filter(r => r.selectorText?.includes('.field-accordion-title['));
    return [rules.length, rules.filter(r => title.matches(r.selectorText)).length];
  });
}

async function check({ page, settings }, origin, viewport) {
  gisHistory(settings, { field: { regionalDivision: [{ regionId: 1, shape: {
    vertices: [[2, 3], [5, 3], [5, 6], [2, 6]], rotateCenter: [3.5, 4.5] } }] } });
  await page.goto(origin + '/project/new');
  await openGis(page);
  const gis = await field(page, 'GIS');
  const right = page.locator('app-right-sidebar');
  await right.getByTitle('規劃目標', { exact: true }).click();
  const task = page.locator('app-edit-task-panel');
  await task.getByText('以整體場域為主進行規劃', { exact: true }).click();
  const objective = task.locator('.objective-item').filter({ hasText: '強化整體場域內訊號覆蓋量' });
  const check = objective.getByRole('checkbox');
  const initial = await check.isChecked();
  await objective.locator('.objective-text').click();
  assert.equal(await check.isChecked(), !initial);
  await button(task, '基站參數設定').click();
  await task.locator('.cfg-card').first().waitFor();
  await button(task, '規劃目標與限制').click();
  assert.equal(await check.isChecked(), !initial);
  await button(objective, '設定').click();
  const dialog = page.locator('app-overall-area-planning-dialog');
  await dialog.getByRole('spinbutton').first().fill('82');
  await button(dialog, '取消').click();
  await button(page, '回專案列表').click();
  await openGlb(page);
  const zones = page.locator('app-left-sidebar').getByTitle('自訂分區', { exact: true });
  await zones.click();
  await page.locator('.leftsidepatal-btn').filter({ hasText: '自訂分區' }).click();
  await zones.click();
  await page.locator('app-glbmap canvas.shared-canvas').click();
  const glb = await field(page, 'GLB');
  await right.getByTitle('檔案', { exact: true }).click();
  const file = page.locator('app-edit-file-panel');
  await capture(file.locator('.panel-header'), 'GLB-file-header');
  const waiting = page.waitForEvent('download');
  await button(file, '匯出 GLB').click();
  const exported = await waiting;
  assert.ok(exported.suggestedFilename().endsWith('.glb'));
  const bytes = fs.readFileSync(await exported.path());
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  const headers = await file.evaluate(() => [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
    .flatMap(s => [...s.cssRules]).filter(r => r.selectorText?.includes('app-edit-file-panel') &&
      r.selectorText.includes('app-edit-field-panel') && /\.panel-(header|title)$/.test(r.selectorText)).length);
  console.log(viewport.width, 'GIS/GLB field editing, selection, position persistence and accordion ownership', gis, glb);
  return [gis, glb, headers];
}

atBothWidths(check, { scene: true }).then(results => {
  for (const pair of results) assert.deepEqual(pair, [[1, 1], [1, 1], 2]);
}).catch(error => { console.error(error); process.exitCode = 1; });
