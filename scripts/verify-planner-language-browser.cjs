const assert = require('node:assert/strict');
const { atBothWidths, gisHistory, openGis, openGlb } = require('./planner-style-browser.cjs');

// Check the rendered text fragments so hidden overflow or an ellipsis cannot mask a regression.
async function checkLabels(locator, name) {
  const results = await locator.evaluateAll(elements => elements.map(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const bounds = element.getBoundingClientRect();
    const text = element.textContent.trim();
    const fits = [...range.getClientRects()].every(rect =>
      rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 &&
      rect.top >= bounds.top - 2 && rect.bottom <= bounds.bottom + 2);
    return { text, fits: fits && bounds.left >= -1 && bounds.right <= innerWidth + 1 };
  }));
  assert.ok(results.length, name);
  assert.deepEqual(results.filter(result => !result.fits), [], name);
}

async function checkWidth(locator) {
  const width = await locator.evaluate(element => ({
    left: element.getBoundingClientRect().left,
    right: element.getBoundingClientRect().right,
    viewport: innerWidth,
    overflow: element.scrollWidth - element.clientWidth,
  }));
  assert.ok(width.left >= -1 && width.right <= width.viewport + 1 && width.overflow <= 1, JSON.stringify(width));
}

async function verify({ page, settings }, origin) {
  gisHistory(settings);
  settings.history[0].taskName = '新增專案';
  settings.storedResult.metadata.result = 1;
  settings.storedResult.input.isSimulation = true;
  settings.storedResult.output = { pathLoss: { '5g': { chosenBsList: { defaultBs: [] } } } };
  await page.goto(origin + '/project/new');
  const title = page.locator('app-new-project .title').first();
  await title.getByText('專案管理', { exact: true }).waitFor();
  const english = page.getByRole('button', { name: 'English', exact: true });
  const chinese = page.getByRole('button', { name: '繁體中文', exact: true });
  await english.click();
  await title.getByText('Project management', { exact: true }).waitFor();
  assert.equal(await english.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  await checkWidth(page.locator('.project-group .list-row').first());
  assert.equal(await page.title(), 'ITRI Digital Twin');
  assert.equal(await page.locator('.project-group .name-cell span').first().innerText(), '新增專案');
  await page.reload();
  await title.getByText('Project management', { exact: true }).waitFor();
  await page.getByTitle('Delete project group', { exact: true }).click();
  const confirmation = page.getByRole('dialog').filter({ hasText: 'Permanently delete project “新增專案”?' });
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'New project', exact: true }).click();
  const name = page.getByPlaceholder('Enter a name');
  await name.fill('中文 Project');
  await chinese.evaluate(button => button.click());
  assert.equal(await page.getByPlaceholder('輸入名稱').inputValue(), '中文 Project');
  await english.evaluate(button => button.click());
  assert.equal(await name.inputValue(), '中文 Project');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'menu', exact: true }).click();
  await page.getByRole('button', { name: 'Antenna management', exact: true }).click();
  const catalog = page.locator('app-antenna-manage-modal .modal-overlay');
  await catalog.getByText('Custom', { exact: true }).click();
  await catalog.getByRole('button', { name: 'Add', exact: true }).click();
  const form = page.locator('app-antenna-add-modal .modal-overlay');
  await form.getByText('Name (up to 16 characters)', { exact: true }).waitFor();
  await checkLabels(form.locator('.label-cell'), 'Antenna field labels and sample link fit their column');
  await checkWidth(form.locator('.modal-body'));
  const type = form.locator('select').filter({ has: page.getByRole('option', { name: 'Directional', exact: true }) });
  await type.selectOption({ label: 'Directional' });
  assert.equal(await type.inputValue(), '指向');
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await catalog.getByRole('button', { name: 'close', exact: true }).click();
  await page.locator('app-topbar-panel').getByRole('button', { name: 'close', exact: true }).click();
  await chinese.click();
  await title.getByText('專案管理', { exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-Hant');
  assert.equal(await page.title(), 'ITRI 數位雙生');
  await openGis(page);
  await english.click();
  await page.locator('app-right-sidebar').getByTitle('Site settings', { exact: true }).click();
  await checkLabels(page.locator('.planner-rail__label'), 'Editor labels fit both rails');
  const panel = page.locator('app-edit-field-panel');
  if (!await panel.getByText('Site dimensions', { exact: true }).isVisible()) {
    await panel.getByText('Site information', { exact: true }).click();
  }
  await panel.getByText('Site dimensions', { exact: true }).waitFor();
  await checkLabels(panel.locator('.field-size-tag'), 'Length and width labels fit beside their values');
  await checkWidth(panel.locator('.basic-field-form'));
  const viewport = page.viewportSize();
  if (viewport.width < 600) {
    await page.setViewportSize({ ...viewport, width: 320 });
    const plan = page.locator('app-right-sidebar').getByTitle('Planning goal', { exact: true });
    await plan.click();
    const task = page.locator('app-edit-task-panel');
    await task.getByText('Plan for the entire site', { exact: true }).click();
    await checkLabels(task.locator('.tab-switch button'), 'Planning tabs fit at 320px');
    await task.locator('.objective-item').filter({ hasText: 'Improve overall signal quality' }).getByRole('button').click();
    const goal = page.getByRole('dialog');
    await goal.getByRole('spinbutton', { name: 'Target area (%)', exact: true }).waitFor();
    await checkWidth(goal.locator('.dt-grid-row'));
    await goal.getByRole('button', { name: 'Cancel', exact: true }).click();
    await task.getByRole('button', { name: 'Base station settings', exact: true }).click();
    await checkWidth(task.locator('.task-section-body'));
    await page.locator('app-right-sidebar').getByTitle('Site settings', { exact: true }).click();
    await page.setViewportSize(viewport);
  }
  await chinese.click();
  await panel.getByText('場域尺寸', { exact: true }).waitFor();
  await page.locator('app-right-sidebar').getByTitle('場域設定', { exact: true }).click();
  await page.getByRole('button', { name: '運算結果', exact: true }).click();
  const banner = page.locator('app-banner');
  await banner.getByRole('button', { name: '儲存結果', exact: true }).waitFor();
  await english.click();
  await banner.getByRole('button', { name: 'Save results', exact: true }).waitFor();
  const options = banner.getByRole('button', { name: 'Display options', exact: true });
  if (await options.isVisible()) {
    await options.click();
    assert.equal(await options.getAttribute('aria-expanded'), 'true');
    await checkWidth(banner.locator('.capsule-controls'));
    await banner.getByRole('button', { name: 'View', exact: true }).click();
    await banner.locator('.view-dropdown-menu').waitFor();
    await options.click();
    assert.equal(await options.getAttribute('aria-expanded'), 'false');
    assert.equal(await banner.locator('.view-dropdown-menu').count(), 0);
  }
  await page.locator('app-right-sidebar').getByTitle('Site settings', { exact: true }).click();
  const dimensions = page.locator('app-right-sidebar .info-item').filter({ has: page.getByText('Site dimensions', { exact: true }) });
  assert.match(await dimensions.innerText(), /Length [\d.]+ m × width [\d.]+ m/);
  await chinese.click();
  await banner.getByRole('button', { name: '儲存結果', exact: true }).waitFor();
  if (viewport.width < 600) {
    await page.getByRole('button', { name: '回專案列表', exact: true }).click();
    await openGlb(page);
    await english.click();
    const toolbar = page.locator('.stage-b-project-toolbar');
    for (const name of ['Start preview', 'Preview results', 'Export GLB']) {
      await toolbar.getByRole('button', { name, exact: true }).waitFor();
    }
    await checkWidth(toolbar);
  }
  console.log('Project list, preference, user inputs, antenna catalog, GIS editor and saved results passed at', page.viewportSize().width);
}

atBothWidths(verify, { scene: true }).catch(error => { console.error(error); process.exitCode = 1; });
