const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, captureFailure } = require('./browser-ci/evidence.cjs');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

const catalogs = [
  { kind: 'antenna', label: '天線管理', endpoint: 'getAntenna', perPage: 8, editWidth: 160 },
  { kind: 'material', label: '材質管理', endpoint: 'getObstacle', perPage: 6, editWidth: 160 },
  { kind: 'pathloss-model', label: '無線衰減模型管理', endpoint: 'getPathLossModel', perPage: 8, editWidth: 180 },
  { kind: 'ris', label: '智慧反射面板管理', endpoint: 'getRis', perPage: 8, editWidth: 180 },
  { kind: 'ris-config', label: '智慧反射面板配置管理', endpoint: 'getRisProfiles', perPage: 8, editWidth: 180 },
];

function catalogRows(makeRow) {
  return ['default', 'customized'].flatMap((property, group) =>
    Array.from({ length: 10 }, (_, index) => {
      const name = (group ? 'Custom ' : 'System ') + (index + 1);
      return { property, ...makeRow(group * 10 + index + 1, name) };
    }));
}

const responses = {
  getAntenna: catalogRows((id, name) => ({ antennaID: id, antennaName: name, antennaType: 'omnidirectional' })),
  getObstacle: catalogRows((id, name) => ({ id, name, decayCoefficient: 8, isOutdoor: false })),
  getPathLossModel: catalogRows((id, name) => ({ id, name, distancePowerLoss: 24, floorPenetrationLoss: 8 })),
  getRis: catalogRows((id, name) => ({ risID: id, risName: name, materialId: 1, elementNumber: [8, 8] })),
  getRisMaterial: [{ id: 1, name: 'Copper' }],
  getRisProfiles: Array.from({ length: 10 }, (_, index) => ({
    profileID: index + 1, profileName: 'Custom ' + (index + 1), incHorizontal: [0, 45], incVertical: [0, 30],
    refHorizontal: 10, refVertical: 15, reflectionGain: 3,
  })),
};

async function styleCopies(page) {
  return page.evaluate(() => {
    const rules = [...document.styleSheets]
      .filter(sheet => !sheet.href || new URL(sheet.href).origin === location.origin)
      .flatMap(sheet => [...sheet.cssRules]);
    const spinners = rules.filter(rule => rule.selectorText?.includes('.spinner')
      && rule.style.width === '14px' && rule.style.animationIterationCount === 'infinite'
      && rule.style.animationDuration === '0.8s');
    const animationNames = new Set(spinners.map(rule => rule.style.animationName));
    const keyframes = rules.filter(rule => rule instanceof CSSKeyframesRule && animationNames.has(rule.name));
    const pagers = rules.filter(rule => rule.selectorText?.includes('.pager-btn') && rule.style.minWidth === '34px');
    const shells = ['.modal-overlay', '.modal-header', '.modal-title', '.close-btn', '.close-btn:hover',
      '.view-btn:hover', '.primary-btn:hover', '.modal-footer'];
    const shared = shells.filter(selector => rules.some(rule => {
      const text = rule.selectorText || '';
      return text.includes('.catalog-list') && text.includes('.pathloss-form') &&
        (selector === '.modal-overlay' ? text.includes('.modal-overlay.catalog-list') : text.endsWith(' ' + selector));
    }));
    return [pagers.length, spinners.length, keyframes.length, shared.length];
  });
}

async function capture(page, card, name) {
  if (!process.env.PLANNER_DIALOG_CAPTURES) return;
  const dir = process.env.PLANNER_DIALOG_CAPTURES;
  fs.mkdirSync(dir, { recursive: true });
  await page.mouse.move(0, 0);
  const file = path.join(dir, page.viewportSize().width + '-' + name);
  await card.screenshot({ path: file + '.png', animations: 'disabled' });
  const columns = await card.locator('thead th').evaluateAll(headers => headers.map(header => ({
    label: header.textContent.trim(), width: header.getBoundingClientRect().width, align: getComputedStyle(header).textAlign,
  })));
  if (columns.length) fs.writeFileSync(file + '.json', JSON.stringify(columns));
}

async function checkList(page, catalog, card, issues) {
  const { kind, perPage } = catalog;
  const firstRow = card.locator('tbody tr').first();
  if (kind !== 'ris-config') {
    await firstRow.getByText('System 1', { exact: true }).waitFor();
    assert.equal(await card.getByRole('button', { name: '新增' }).count(), 0, kind + ' preset is read-only');
    await card.getByText('自訂', { exact: true }).click();
  }
  await firstRow.getByText('Custom 1', { exact: true }).waitFor();
  const bounds = await card.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width + 1
    && bounds.y + bounds.height <= viewport.height + 1, kind + ' fits the viewport');
  if (viewport.width <= 768) {
    const clipped = await card.locator('thead th').evaluateAll(headers => headers
      .filter(th => th.scrollWidth > th.clientWidth + 1 || th.clientWidth === 0)
      .map(th => th.textContent.trim()));
    if (clipped.length) issues.push(kind + ' has unreadable headers: ' + clipped.join(', '));
  } else {
    const actionColumn = await card.locator('thead th.col-edit').boundingBox();
    assert.ok(Math.abs(actionColumn.width - catalog.editWidth) < 1, kind + ' edit column width');
  }
  const pager = card.locator('.modal-footer');
  const previous = pager.getByRole('button', { name: '<', exact: true });
  const next = pager.getByRole('button', { name: '>', exact: true });
  assert.ok(await previous.isDisabled());
  assert.equal(await card.locator('tbody tr').count(), perPage);
  await capture(page, card, kind + '-page1');
  await next.click();
  await firstRow.getByText('Custom ' + (perPage + 1), { exact: true }).waitFor();
  assert.equal(await pager.locator('.pager-current').innerText(), '2');
  assert.ok(await next.isDisabled());
  assert.equal(await card.locator('tbody tr').count(), 10 - perPage);
  await capture(page, card, kind + '-page2');
  await previous.click();
  await firstRow.getByText('Custom 1', { exact: true }).waitFor();
  assert.equal(await pager.locator('.pager-current').innerText(), '1');

  for (const [action, label] of [['add', '新增'], ['edit', '編輯']]) {
    const button = (action === 'add' ? card : firstRow).getByRole('button', { name: label, exact: true });
    if (action === 'edit') {
      const table = card.locator('.table-wrap');
      const scroll = await table.evaluate(el => ({ overflow: getComputedStyle(el).overflowX, extra: el.scrollWidth - el.clientWidth }));
      if (scroll.extra > 1) {
        if (['scroll', 'auto'].includes(scroll.overflow)) {
          await table.hover();
          await page.mouse.wheel(scroll.extra + 20, 0);
          await page.waitForFunction(el => el.scrollLeft + el.clientWidth >= el.scrollWidth - 1, await table.elementHandle());
          assert.ok(await button.evaluate(el => {
            const rect = el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          }), kind + ' edit is clickable after scrolling');
        } else {
          issues.push(kind + ' table cannot scroll horizontally at ' + viewport.width);
        }
      }
    }
    await button.click();
    const form = page.locator('app-' + kind + '-' + action + '-modal .modal-card');
    await form.waitFor();
    assert.match(await form.locator('.modal-title').innerText(), new RegExp(label));
    if (action === 'edit') assert.equal(await form.locator('input[type=text]').first().inputValue(), 'Custom 1', kind);
    await capture(page, form, kind + '-' + action);
    await form.getByRole('button', { name: 'close', exact: true }).click();
    await form.waitFor({ state: 'detached' });
    assert.ok(await card.isVisible(), kind + ' returns to its list');
  }
}

async function verifyViewport(browser, origin, viewport, issues) {
  const { page, errors } = await browserFixture(browser, origin, { enableRis: true });
  const gates = new Map();
  const samples = [];
  try {
    await page.setViewportSize(viewport);
    await page.route(/\/api\/(getAntenna|getObstacle|getPathLossModel|getRis|getRisMaterial|getRisProfiles)\//, async route => {
      const endpoint = new URL(route.request().url()).pathname.split('/')[2];
      if (route.request().method() !== 'GET') return route.fallback();
      await gates.get(endpoint);
      await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: responses[endpoint] });
    });
    await page.goto(origin + '/project/new');
    await page.getByRole('button', { name: 'menu', exact: true }).click();
    const panel = page.locator('app-topbar-panel');
    samples.push(await styleCopies(page));

    for (const catalog of catalogs) {
      const card = page.locator('app-' + catalog.kind + '-manage-modal > .modal-overlay > .modal-card');
      let release;
      gates.set(catalog.endpoint, new Promise(resolve => { release = resolve; }));
      try {
        if (catalog.kind === 'ris-config') {
          await page.locator('app-ris-manage-modal tbody tr').first().getByRole('button', { name: '查看' }).click();
        } else {
          await panel.getByRole('button', { name: catalog.label, exact: true }).click();
        }
        const spinner = card.locator('.list-loading .spinner');
        await spinner.waitFor();
        assert.ok(await spinner.evaluate(el => el.getAnimations().some(animation =>
          animation.playState === 'running' && animation.effect.getTiming().iterations === Infinity)), catalog.kind + ' animated loading');
        samples.push(await styleCopies(page));
        await capture(page, card, catalog.kind + '-loading');
      } finally {
        release();
        gates.delete(catalog.endpoint);
      }
      await card.locator('.list-loading .spinner').waitFor({ state: 'hidden' });
      await checkList(page, catalog, card, issues);
      if (catalog.kind !== 'ris') await card.getByRole('button', { name: 'close', exact: true }).click();
    }
    await page.locator('app-ris-manage-modal > .modal-overlay .close-btn').click();
    await panel.getByRole('button', { name: 'close', exact: true }).click();
    samples.push(await styleCopies(page));
    await page.getByRole('button', { name: '登出', exact: true }).click();
    await page.locator('mat-dialog-container').getByRole('button', { name: '登出', exact: true }).click();
    await page.locator('app-login').waitFor();
    assert.deepEqual(await styleCopies(page), [0, 0, 0, 0], 'release list styles when leaving the top bar');
    assert.deepEqual(errors, []);
    console.log('Checked all five lists at', viewport.width, 'pager/spinner/keyframes copies:', JSON.stringify(samples));
    return samples;
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

(async () => {
  const origin = await startEditorServer();
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
  try {
    const login = await browser.newPage();
    await login.goto(origin + '/login');
    await login.locator('app-login').waitFor();
    assert.deepEqual(await styleCopies(login), [0, 0, 0, 0]);
    await login.close();
    const issues = [], samples = [];
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      samples.push(...await verifyViewport(browser, origin, viewport, issues));
    }
    assert.deepEqual(issues, [], 'all list actions must be reachable');
    for (const sample of samples) assert.deepEqual(sample, [1, 1, 1, 8], 'one pager, spinner, animation and eight shared dialog selectors');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(stopEditorServer);
