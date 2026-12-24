const assert = require('node:assert/strict');
const { atBothWidths, button, capture, checkDialogActions, gisHistory, openGis, waitForDialog } = require('./planner-style-browser.cjs');

async function check({ page, settings, requests }, origin, viewport) {
  gisHistory(settings);
  settings.taskNames = ['GIS styles', 'Taken'];
  await page.goto(origin + '/project/new');
  const counts = [];
  const box = page.locator('app-confirm-dialog .planner-modal-card');
  async function frame(card, name) {
    await waitForDialog(card);
    await checkDialogActions(card, '.planner-modal-footer', name);
    const padding = await card.evaluate(el => ['.planner-modal-header', '.planner-modal-body']
      .map(selector => getComputedStyle(el.querySelector(selector)).padding));
    assert.deepEqual(padding, ['14px 16px', '14px 16px'], name);
    counts.push(await page.evaluate(() => [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
      .flatMap(s => [...s.cssRules]).filter(r => r.selectorText?.includes('.planner-dialog-host') && r.selectorText.endsWith('.planner-modal-header')).length));
    const close = button(card, 'close');
    await close.focus();
    await page.keyboard.press('Tab');
    assert.equal(await close.evaluate(el => el === document.activeElement), false);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await close.evaluate(el => el === document.activeElement), true);
    await capture(card, 'dialog-' + name);
  }
  await button(page, '登出').click();
  await frame(box, 'question');
  await button(box, '取消').focus();
  await page.keyboard.press('Escape');
  assert.ok(await box.isVisible());
  await page.keyboard.press('Enter');
  await box.waitFor({ state: 'hidden' });
  await button(page, '新增專案').click();
  await page.getByLabel('上傳 GLB 檔案').check();
  await page.locator('input[type=file]').setInputFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('fixture') });
  await frame(box.filter({ hasText: '請只選擇 .glb 檔案' }), 'info');
  await button(box, '確定').click();
  await box.waitFor({ state: 'hidden' });
  const create = page.locator('app-new-project .modal-card');
  if (viewport.width === 390) {
    // Wrapped network and band options made the GLB form taller than the screen.
    await page.setViewportSize({ width: 320, height: viewport.height });
    await waitForDialog(create);
    await checkDialogActions(create, '.modal-footer', 'new project after invalid GLB');
    await capture(create, 'dialog-create');
  }
  await button(create, '取消').click();
  if (viewport.width === 390) await page.setViewportSize(viewport);
  await openGis(page);
  await page.locator('app-right-sidebar button[title="檔案"]').click();
  const saveFromFile = button(page.locator('app-edit-file-panel'), '儲存專案');
  const saveBox = page.locator('app-save-project-dialog .planner-modal-card');
  const input = saveBox.getByLabel('專案名稱'), save = button(saveBox, '儲存');
  const writes = () => requests.filter(r => r.endpoint === '/api/storeTask');
  await saveFromFile.click();
  await frame(saveBox, 'save');
  assert.equal(await input.inputValue(), 'GIS styles');
  await input.fill(' Taken ');
  await saveBox.getByText('專案名稱重複').waitFor();
  assert.ok(await save.isDisabled());
  await input.fill('   ');
  assert.ok(await save.isDisabled());
  await button(saveBox, '取消').focus();
  await page.keyboard.press('Space');
  await saveBox.waitFor({ state: 'hidden' });
  assert.equal(writes().length, 0);
  settings.taskNamesStatus = 503;
  await saveFromFile.click();
  await frame(box.filter({ has: page.locator('.message') }), 'error');
  assert.ok(await box.evaluate(el => el.classList.contains('type-error')));
  await button(box, '確定').click();
  settings.taskNamesStatus = 200;
  await saveFromFile.click();
  await input.fill('  Renamed GIS  ');
  await save.focus();
  await page.keyboard.press('Enter');
  await frame(box.filter({ hasText: '儲存成功' }), 'success');
  await button(box, '確定').click();
  assert.deepEqual(writes().map(r => [r.body.action, r.body.taskName]), [['storeAsNew', 'Renamed GIS']]);
  assert.equal(writes()[0].body.taskId,'style-project');
  assert.equal(await page.evaluate(()=>window.__editScene.storedTaskId),'style-project');
  console.log(viewport.width, 'question/info/error/success, rename, duplicate, Escape, Enter and Space passed');
  return counts;
}
atBothWidths(check, { scene: true }).then(samples => {
  for (const counts of samples) assert.deepEqual(counts, [1, 1, 1, 1, 1]);
}).catch(error => { console.error(error); process.exitCode = 1; });
