const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, captureFailure } = require('./browser-ci/evidence.cjs');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

const fields = [
  ['材質衰減係數', 'decayCoefficient'], ['介電指數 A', 'relativePermittivityA'],
  ['介電指數 B', 'relativePermittivityB'], ['導電率 C', 'conductivityC'], ['導電率 D', 'conductivityD'],
  ['適用最低頻率 (GHz)', 'frequencyMinGhz'], ['適用最高頻率 (GHz)', 'frequencyMaxGhz'],
];
const created = {
  name: 'Glass', decayCoefficient: 3.5, isOutdoor: true, relativePermittivityA: 4.2, relativePermittivityB: -0.1,
  conductivityC: 0.02, conductivityD: 1.3, frequencyMinGhz: 0.5, frequencyMaxGhz: 10,
};
const edited = { ...created, id: 41, name: 'Indoor glass', decayCoefficient: 8.25, isOutdoor: false, frequencyMaxGhz: 12 };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const numberField = (form, label) => form.locator('.form-row')
  .filter({ has: form.page().getByText(label, { exact: true }) }).getByRole('spinbutton');

async function setInputs(form, values) {
  await form.getByRole('textbox').fill(values.name);
  await form.getByRole('radio', { name: values.isOutdoor ? '室外' : '室內' }).check();
  for (const [label, key] of fields) await numberField(form, label).fill(String(values[key]));
}

async function checkInputs(form, values) {
  assert.equal(await form.getByRole('textbox').inputValue(), values.name);
  assert.ok(await form.getByRole('radio', { name: values.isOutdoor ? '室外' : '室內' }).isChecked());
  for (const [label, key] of fields) assert.equal(await numberField(form, label).inputValue(), String(values[key] ?? ''));
}

async function checkLayout(form, width) {
  const layout = await form.evaluate(card => {
    const rows = [...card.querySelectorAll('.form-row')];
    const body = card.querySelector('.modal-body');
    return {
      width: card.getBoundingClientRect().width, overflow: body.scrollWidth - body.clientWidth,
      scrollbar: body.offsetWidth - body.clientWidth,
      labels: rows.map(row => row.querySelector('.label-cell').getBoundingClientRect().width),
      fields: rows.map(row => row.querySelector('.field-cell').getBoundingClientRect().width),
      name: card.querySelector('input[type=text]').getBoundingClientRect().width,
      number: card.querySelector('input[type=number]').getBoundingClientRect().width,
    };
  });
  const desktop = width === 1280;
  const fieldWidth = (desktop ? 344 : 126) - layout.scrollbar;
  assert.equal(layout.width, desktop ? 560 : 342);
  assert.equal(layout.overflow, 0);
  assert.deepEqual(layout.labels, Array(9).fill(180));
  assert.deepEqual(layout.fields, Array(9).fill(fieldWidth));
  assert.equal(layout.name, fieldWidth - 24);
  assert.equal(layout.number, Math.min(160, fieldWidth - 24));
}

async function capture(form, name) {
  if (!process.env.PLANNER_DIALOG_CAPTURES) return;
  const page = form.page();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.mouse.move(0, 0);
  fs.mkdirSync(process.env.PLANNER_DIALOG_CAPTURES, { recursive: true });
  await form.screenshot({ path: path.join(process.env.PLANNER_DIALOG_CAPTURES, page.viewportSize().width + '-' + name + '.png'),
    animations: 'disabled', caret: 'hide' });
}

async function checkFormula(form, kind) {
  const toggle = form.getByRole('button', { name: /公式說明/ });
  const panel = form.locator('.formula-panel');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await capture(form, kind + '-open');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await panel.count(), 0);
  await capture(form, kind + '-closed');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  await panel.getByText('導電率 (S/m)', { exact: false }).waitFor();
  assert.equal(await panel.locator('.formula-line').count(), 2);
  const gap = await panel.evaluate(el => el.querySelector('.formula-defs').getBoundingClientRect().left
    - el.querySelector('.formula-equations').getBoundingClientRect().right);
  assert.ok(Math.abs(gap - 28) < 1, 'formula and definitions have separate columns');
}

async function loadedStyles(page) {
  return page.evaluate(() => {
    const rules = [...document.styleSheets].filter(sheet => !sheet.href || new URL(sheet.href).origin === location.origin)
      .flatMap(sheet => [...sheet.cssRules]);
    const material = rules.filter(rule => rule.style?.length && rule.selectorText?.includes('.material-form') && !rule.selectorText.includes(':lang('));
    return {
      material: material.length,
      sharedWithRis: material.filter(rule => rule.selectorText.includes('.ris-form')).length,
      formulaPanels: rules.filter(rule => rule.selectorText?.includes('.formula-panel') && rule.style.columnGap === '28px').length,
    };
  });
}

async function checkViewport(browser, origin, viewport) {
  const { page, settings, errors } = await browserFixture(browser, origin);
  const writes = [], copies = [];
  settings.materials = [];
  try {
    await page.setViewportSize(viewport);
    await page.route(/\/api\/(addObstacle|updateObstacle)\//, async route => {
      const request = route.request();
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = request.postDataJSON();
      writes.push([request.method(), new URL(request.url()).pathname, body]);
      settings.materials = [{ id: 41, property: 'customized', ...body }];
      await route.fulfill({ headers, json: {} });
    });
    await page.goto(origin + '/project/new');
    await button(page, 'menu').click();
    await button(page.locator('app-topbar-panel'), '材質管理').click();
    const list = page.locator('app-material-manage-modal > .modal-overlay');
    await list.getByText('自訂', { exact: true }).click();
    copies.push(await loadedStyles(page));
    for (const kind of ['add', 'edit']) {
      const adding = kind === 'add';
      const open = adding ? button(list, '新增') : button(list.locator('tr').filter({ hasText: created.name }), '編輯');
      const form = page.locator('app-material-' + kind + '-modal .modal-card');
      const values = adding ? created : edited;
      const initial = adding ? { name: '', decayCoefficient: 0.1, isOutdoor: false } : created;
      await open.click();
      await checkLayout(form, viewport.width);
      copies.push(await loadedStyles(page));
      await checkInputs(form, initial);
      await setInputs(form, { ...values, name: 'Discard' });
      await checkFormula(form, kind);
      await checkInputs(form, { ...values, name: 'Discard' });
      await button(form, '取消').click();
      await form.waitFor({ state: 'detached' });
      assert.equal(writes.length, adding ? 0 : 1);
      assert.equal(await list.getByText('Discard', { exact: true }).count(), 0);
      await open.click();
      await checkInputs(form, initial);
      await setInputs(form, values);
      await button(form, '確定').click();
      const alert = page.locator('.planner-modal-card').filter({ hasText: adding ? '新增成功' : '更新成功' });
      await button(alert, '確定').click();
      await form.waitFor({ state: 'detached' });
      const saved = list.locator('tbody tr').filter({ has: page.getByText(values.name, { exact: true }) });
      await saved.getByText(String(values.decayCoefficient), { exact: true }).waitFor();
      await saved.getByText(values.isOutdoor ? '室外' : '室內', { exact: true }).waitFor();
      copies.push(await loadedStyles(page));
    }
    assert.deepEqual(writes, [['POST', '/api/addObstacle/fixture', created], ['PUT', '/api/updateObstacle/fixture', edited]]);
    assert.deepEqual(errors, []);
    console.log(viewport.width + 'px: both material layouts, inputs, formulas, cancellations and saves passed');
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
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE });
  try {
    const login = await browser.newPage();
    await login.goto(origin + '/login');
    await login.locator('input[type=password]').waitFor();
    assert.deepEqual(await loadedStyles(login), { material: 0, sharedWithRis: 0, formulaPanels: 0 });
    await login.close();
    const samples = [];
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      samples.push(...await checkViewport(browser, origin, viewport));
    }
    for (const sample of samples) {
      assert.deepEqual(sample, { material: 44, sharedWithRis: 7, formulaPanels: 1 }, 'one set of rules throughout the lifetime of the top bar');
    }
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(stopEditorServer);
