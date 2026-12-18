const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, captureFailure } = require('./browser-ci/evidence.cjs');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

const button = (scope, name) => scope.getByRole('button', { name, exact: true });

// Material can leave its opening class in place after the transition has ended.
async function waitForDialog(card) {
  await card.waitFor();
  await card.page().waitForFunction(el => {
    if (!el.offsetWidth || Math.abs(el.getBoundingClientRect().width - el.offsetWidth) > 0.5) return false;
    for (let node = el; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) < 0.999) return false;
      if (node.getAnimations().some(a => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity)) return false;
    }
    return true;
  }, await card.elementHandle());
}

// Check the initial layout before focus, click or screenshot can scroll a clipped button into view.
async function checkDialogActions(card, footerSelector, name) {
  const layout = await card.evaluate((el, selector) => {
    const footer = el.querySelector(selector);
    const style = getComputedStyle(footer);
    const bounds = footer.getBoundingClientRect();
    const buttons = [...footer.querySelectorAll('button')];
    const rects = buttons.map(b => b.getBoundingClientRect());
    const panel = el.closest('.cdk-overlay-pane, .modal-overlay')?.getBoundingClientRect();
    const inside = (r, box) => r.left >= box.left - 1 && r.top >= box.top - 1 &&
      r.right <= box.right + 1 && r.bottom <= box.bottom + 1;
    const box = el.getBoundingClientRect();
    const actions = [...buttons, ...el.querySelectorAll('.close-btn, .dt-close-btn')];
    const clipped = actions.filter(b => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !r.width || !r.height || !inside(r, box) || (!b.disabled && !b.contains(hit));
    });
    return {
      display: style.display, justify: style.justifyContent,
      visible: inside(box, { left: 0, top: 0, right: innerWidth, bottom: innerHeight }) && (!panel || inside(box, panel)),
      clipped: clipped.map(b => b.getAttribute('aria-label') || b.textContent.trim()),
      inFooter: rects.every(r => inside(r, bounds)),
      rightGap: bounds.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight) - rects.at(-1)?.right,
      gaps: rects.slice(1).map((r, i) => r.left - rects[i].right),
    };
  }, footerSelector);
  const message = name + ' at ' + card.page().viewportSize().width + 'px ' + JSON.stringify(layout);
  assert.equal(layout.display, 'flex', message);
  assert.match(layout.justify, /^(flex|flow)-end$/, message);
  assert.ok(layout.visible && layout.inFooter && !layout.clipped.length, message);
  assert.ok(Math.abs(layout.rightGap) <= 1 && layout.gaps.every(gap => Math.abs(gap - 10) <= 1), message);
}

async function openCatalog(page, origin, label, kind) {
  await page.goto(origin + '/project/new');
  await button(page, 'menu').click();
  await button(page.locator('app-topbar-panel'), label).click();
  const list = page.locator('app-' + kind + '-manage-modal > .modal-overlay');
  await list.getByText('自訂', { exact: true }).click();
  return list;
}

async function capture(locator, name) {
  const dir = process.env.PLANNER_DIALOG_CAPTURES;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await locator.page().evaluate(() => document.fonts.ready.then(() => true));
  await locator.page().mouse.move(0, 0);
  await locator.screenshot({ path: path.join(dir, locator.page().viewportSize().width + '-' + name + '.png'),
    animations: 'disabled', caret: 'hide' });
}

async function atBothWidths(check, { scene = false, ...options } = {}) {
  const origin = await startEditorServer();
  try {
    const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE,
      args: scene ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [] });
    try {
      const results = [];
      for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
        const fixture = await browserFixture(browser, origin, options);
        try {
          await fixture.page.setViewportSize(viewport);
          results.push(await check(fixture, origin, viewport));
          assert.deepEqual(fixture.errors, []);
        } catch (error) {
          await captureFailure(error);
          throw error;
        } finally {
          await fixture.page.close();
        }
      }
      return results;
    } catch (error) {
      await captureFailure(error);
      throw error;
    } finally {
      await browser.close();
    }
  } finally {
    stopEditorServer();
  }
}

function gisHistory(settings, input = {}) {
  const bounds = { south: 24.774, west: 121.045, north: 24.77425, east: 121.04527 };
  const project = { groupId: 1, taskId: 'style-project', taskName: 'GIS styles', protocol: '5G', groupTask: [] };
  settings.history = [project];
  settings.storedResult = { ...project, metadata: { ...project, sessionId: 'fixture', result: 0 }, input: {
    map: { protocol: '5G', mapSource: { gis: { bbox: bounds } }, gpsBounds: bounds, length: 28, width: 28,
      height: [{ sliceHeight: [1.05] }], floorInfo: [{ floorHeight: 15 }], resolution: 1 }, ...input } };
}

async function openGis(page) {
  await page.getByTitle('編輯', { exact: true }).click();
  await page.locator('app-edit-scene canvas.shared-canvas').waitFor();
  await page.locator('app-edit-scene .loading-overlay').waitFor({ state: 'hidden' });
}

async function openGlb(page) {
  await button(page, '新增專案').click();
  await page.getByPlaceholder('輸入名稱').fill('GLB styles');
  await page.getByLabel('上傳 GLB 檔案').check();
  await page.locator('input[type=file]').setInputFiles(path.resolve(__dirname, '../src/assets/models/office_chair.glb'));
  await page.getByText(/已依 GLB 自動帶入場域尺寸/).waitFor();
  await button(page, '確認').click();
  await page.locator('app-glbmap canvas.shared-canvas').waitFor();
  await page.locator('app-glbmap .loading-overlay').waitFor({ state: 'hidden' });
}

module.exports = { atBothWidths, button, waitForDialog, checkDialogActions, openCatalog, capture, gisHistory, openGis, openGlb };
