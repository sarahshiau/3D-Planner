const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, captureFailure } = require('./browser-ci/evidence.cjs');
const { browserFixture, startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');
const { checkDialogActions, waitForDialog } = require('./planner-style-browser.cjs');

const bounds = { south: 24.7735, west: 121.0438, north: 24.7757, east: 121.0462 };
const project = { groupId: 1, taskId: 'goals', taskName: 'Planning goals', protocol: '5G', groupTask: [] };
const history = {
  ...project, sessionId: 'fixture', metadata: { ...project, sessionId: 'fixture', result: 0 },
  input: {
    map: { protocol: '5G', mapSource: { gis: { bbox: bounds } }, gpsBounds: bounds,
      length: 250, width: 250, height: [{ sliceHeight: [1.05] }], floorInfo: [{ floorHeight: 15 }], resolution: 1 },
    field: { subfieldList: [{ subfieldId: 1, shape: { vertices: [[10, 10], [20, 10], [20, 20], [10, 20]], rotateCenter: [15, 15] } }] },
  },
};

const button = (parent, name) => parent.getByRole('button', { name, exact: true });
const captureDir = process.env.PLANNER_DIALOG_CAPTURES;
async function sharedStyleCopies(page) {
  return page.evaluate(() => {
    let copies = 0;
    for (const sheet of document.styleSheets) {
      if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
      for (const rule of sheet.cssRules) {
        if (rule.style?.getPropertyValue('--dlg-accent-ring')) copies++;
      }
    }
    return copies;
  });
}

async function checkGoalRows(card, name) {
  const rows = await card.locator('.dt-grid-row:has(.dt-grid-field)').evaluateAll(rows => {
    const context = document.createElement('canvas').getContext('2d');
    return rows.map(row => {
      const bounds = row.getBoundingClientRect();
      const fields = [...row.querySelectorAll('input, select, .unit, button')];
      const errors = [];
      if (row.scrollWidth > row.clientWidth + 1) errors.push('row overflow');
      for (const [i, field] of fields.entries()) {
        const r = field.getBoundingClientRect();
        const s = getComputedStyle(field);
        const text = field.selectedOptions?.[0]?.text ?? (field.matches('input') ? field.value : field.innerText.trim());
        const room = field.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        context.font = s.font;
        if (!text || room + 1 < context.measureText(text).width || field.scrollWidth > field.clientWidth + 1 ||
            r.left < bounds.left - 1 || r.right > bounds.right + 1 || !r.height || s.visibility !== 'visible') {
          errors.push({ field: i, text, room });
        }
        for (const next of fields.slice(i + 1)) {
          const b = next.getBoundingClientRect();
          if (Math.min(r.right, b.right) - Math.max(r.left, b.left) > 1 &&
              Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top) > 1) errors.push('overlap at field ' + i);
        }
      }
      if (innerWidth <= 600) {
        for (const field of row.querySelectorAll('.dt-grid-field')) {
          const caption = field.querySelector('.dt-field-caption');
          if (!caption?.innerText.trim() || caption.offsetWidth <= 1 || caption.scrollWidth > caption.clientWidth + 1) {
            errors.push('missing or clipped field label');
          }
        }
      }
      return errors;
    });
  });
  assert.ok(rows.length, name + ' has editable rows');
  assert.deepEqual(rows.flat(), [], name + ' at ' + card.page().viewportSize().width + 'px');
}

async function checkAppearance(page, dialog, name, width, fixedTracks) {
  const card = dialog.locator('.dt-modal-card');
  await page.mouse.move(0, 0);
  await waitForDialog(card);
  const layout = await card.evaluate(card => {
    const rect = card.getBoundingClientRect();
    const style = element => getComputedStyle(element);
    const footer = card.querySelector('.dt-modal-footer');
    const grid = card.querySelector('.dt-grid-row, .delay-grid');
    return {
      x: rect.x, y: rect.y, width: rect.width, bottom: rect.bottom,
      radius: style(card).borderTopLeftRadius, accent: style(card).getPropertyValue('--dlg-accent').trim(),
      header: style(card.querySelector('.dt-modal-header')).display,
      buttonHeight: footer.querySelector('button').offsetHeight,
      columns: grid ? style(grid).gridTemplateColumns.split(' ').map(parseFloat) : [],
    };
  });
  const viewport = page.viewportSize();
  assert.ok(Math.abs(layout.width - Math.min(width, viewport.width - 32)) < 1, JSON.stringify({ name, layout }));
  assert.ok(layout.x >= 0 && layout.y >= 0 && layout.bottom <= viewport.height + 1, name);
  assert.equal(layout.radius, '21px', name);
  assert.equal(layout.accent, '#5ee6c8', name);
  assert.equal(layout.header, 'flex', name);
  await checkDialogActions(card, '.dt-modal-footer', name);
  assert.equal(layout.buttonHeight, 32, name);
  const editableGrid = ['overall-quality-target', 'overall-strength-target', 'overall-throughput-target', 'observe-area-goal'].includes(name);
  if (editableGrid) await checkGoalRows(card, name);
  if (!editableGrid || viewport.width > 600) {
    assert.equal(layout.columns.length, fixedTracks.length, name);
    fixedTracks.forEach((size, i) => { if (size !== null) assert.equal(layout.columns[i], size, name); });
  }
  if (captureDir) {
    fs.mkdirSync(captureDir, { recursive: true });
    const suffix = await card.evaluate(el => el.matches(':lang(en)') ? '-en' : '');
    await card.screenshot({ path: path.join(captureDir, viewport.width + '-' + name + suffix + '.png'), animations: 'disabled' });
  }
}

async function finish(dialog, action) {
  await button(dialog, action).click();
  await dialog.waitFor({ state: 'detached' });
}

async function verifyGoals(browser, origin, viewport) {
  const { page, settings, errors } = await browserFixture(browser, origin);
  page.setDefaultTimeout(10000);
  settings.history = [project];
  settings.storedResult = history;
  try {
    await page.setViewportSize(viewport);
    await page.goto(origin + '/project/new');
    await page.getByTitle('編輯', { exact: true }).waitFor();
    assert.equal(await sharedStyleCopies(page), 0, 'the project list has no planning-dialog styles');
    await page.getByTitle('編輯', { exact: true }).click();
    await page.locator('app-edit-scene canvas.shared-canvas').waitFor();
    await page.locator('app-edit-scene .loading-overlay').waitFor({ state: 'hidden' });
    await page.locator('app-right-sidebar button[title="規劃目標"]').click();
    const panel = page.locator('app-edit-task-panel');
    await panel.getByText('以整體場域為主進行規劃', { exact: true }).click();

    for (const [label, name, width, tracks] of [
      ['強化整體場域內訊號覆蓋量', 'overall-area-planning', 480, []],
      ['強化整體場域訊號品質', 'overall-quality-target', 760, [null, 108, null, 76]],
      ['強化整體場域訊號強度', 'overall-strength-target', 760, [null, 108, null, 76]],
      ['強化整體場域訊號穩定度', 'overall-throughput-target', 960, [null, 96, 96, null, 76]],
      ['強化行動終端延遲表現', 'ue-delay-target', 560, [null, 48, null]],
    ]) {
      if (name === 'ue-delay-target') await panel.getByText('以行動終端為主進行規劃', { exact: true }).click();
      const open = button(panel.locator('.objective-item').filter({ hasText: label }), '設定');
      const dialog = page.locator('app-' + name + '-dialog');
      const input = dialog.getByRole('spinbutton').first();
      await open.click();
      await checkAppearance(page, dialog, name, width, tracks);
      const original = await input.inputValue();
      await input.fill('81');
      await finish(dialog, '取消');
      await open.click();
      assert.equal(await input.inputValue(), original, name + ' cancel');
      await input.fill('84');
      await finish(dialog, '確定');
      await open.click();
      assert.equal(await input.inputValue(), '84', name + ' confirm');
      await finish(dialog, '取消');
    }

    await panel.getByText('以觀測區域為主進行規劃', { exact: true }).click();
    const openList = button(panel, '觀測區域規劃目標列表');
    const list = page.locator('app-area-planning-goal-list-dialog');
    const goal = page.locator('app-observe-area-goal-dialog');
    const edit = button(list, '編輯');
    const amount = goal.getByRole('spinbutton');
    await openList.click();
    await checkAppearance(page, list, 'area-planning-goal-list', 640, [null, 140, 90]);
    await edit.click();
    await checkAppearance(page, goal, 'observe-area-goal', 720, [null, 96, null, 76]);
    const copies = await sharedStyleCopies(page);
    const original = await amount.inputValue();
    await amount.fill('32');
    await finish(goal, '取消');
    await edit.click();
    assert.equal(await amount.inputValue(), original);
    await goal.getByRole('combobox').first().selectOption('strength');
    await amount.fill('-75');
    await finish(goal, '確定');
    await edit.click();
    assert.equal(await amount.inputValue(), '-75');
    await finish(goal, '取消');
    await finish(list, '取消');
    await openList.click();
    await edit.click();
    assert.equal(await amount.inputValue(), original, 'cancel on the parent discards edits in the child');
    await amount.fill('38');
    await finish(goal, '確定');
    await finish(list, '確定');
    await openList.click();
    await edit.click();
    assert.equal(await amount.inputValue(), '38', 'confirm on the parent keeps the edited goal');
    await finish(goal, '取消');
    await finish(list, '取消');
    if (viewport.width <= 600) {
      await button(page, 'English').click();
      await button(panel, 'Observation area goal list').click();
      await button(list, 'Edit').click();
      await checkAppearance(page, goal, 'observe-area-goal', 720, []);
      await finish(goal, 'Cancel');
      await finish(list, 'Cancel');
      await panel.getByText('Plan for the entire site', { exact: true }).click();
      for (const [label, name, width] of [
        ['Improve overall signal quality', 'overall-quality-target', 760],
        ['Improve overall signal strength', 'overall-strength-target', 760],
        ['Improve overall signal stability', 'overall-throughput-target', 960],
      ]) {
        await button(panel.locator('.objective-item').filter({ hasText: label }), 'Settings').click();
        const dialog = page.locator('app-' + name + '-dialog');
        await checkAppearance(page, dialog, name, width, []);
        await finish(dialog, 'Cancel');
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS seven dialog layouts, inputs, confirm and cancel at', viewport, 'active shared styles', copies);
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
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const copies = [];
    for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      copies.push(await verifyGoals(browser, origin, viewport));
    }
    assert.deepEqual(copies, [1, 1], 'a nested planning dialog must reuse the parent dialog stylesheet');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(stopEditorServer);
