const assert = require('node:assert/strict');
const { atBothWidths, gisHistory, openGis, button } = require('./planner-style-browser.cjs');
const english = require('../src/assets/i18n/en.json');

async function check({ page, settings }, origin, viewport) {
  gisHistory(settings);
  await page.goto(origin + '/project/new');
  await openGis(page);
  const canvas = page.locator('app-edit-scene canvas.shared-canvas');
  const menu = page.locator('app-gis-context-menu .floating-menu');
  const shared = [], bounds = [];
  for (const [shape, offset, axes, en] of [['立方體', -40, ['長', '寬']], ['圓柱體', 40, ['直徑']], ['立方體', 0, ['長', '寬'], true]]) {
    const label = key => en ? english[key] : key;
    if (en) {
      await page.goto(origin + '/project/new');
      await openGis(page);
      await button(page, 'English').click();
      if (viewport.width < 600) await page.setViewportSize({ width: 320, height: 568 });
    }
    const tray = page.locator('app-left-sidebar').getByTitle(label('基本物件'), { exact: true });
    await tray.click();
    await page.locator('.leftsidepatal-btn').filter({ hasText: label(shape) }).click();
    await tray.click();
    const rect = await canvas.boundingBox();
    const position = { x: Math.round(rect.width / 2 + offset), y: Math.round(rect.height * .56) };
    await canvas.click({ position });
    const open = async () => {
      if (!await menu.isVisible()) await canvas.click({ position: { ...position, y: position.y - 2 }, button: 'right' });
      await menu.getByText(label('物件大小/位置設定'), { exact: true }).click();
    };
    await open();
    const field = name => menu.locator('.axis-input').filter({ has: page.getByText(label(name), { exact: true }) }).getByRole('spinbutton');
    for (const axis of axes) assert.ok(Number(await field(axis).inputValue()) > 0);
    if (en) {
      const rows = menu.locator('.property-group');
      const size = await rows.first().locator('input').evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect().y));
      assert.equal(size.length, 3);
      assert.ok(size.every(y => Math.abs(y - size[0]) < 1));
      assert.ok((await rows.nth(1).getByText('Angle', { exact: true }).boundingBox()).y > size[0]);
      await button(menu, 'GPS').click();
      const gps = menu.locator('.coord-field');
      assert.equal(await gps.count(), 3);
      assert.ok(await gps.evaluateAll(fields => fields.every(field => {
        const label = field.querySelector('span').getBoundingClientRect();
        const input = field.querySelector('input').getBoundingClientRect();
        return label.bottom <= input.top + 1 && input.right <= field.getBoundingClientRect().right + 1;
      })), 'GPS labels and numeric fields fit without overlap');
    }
    bounds.push(await menu.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
    }));
    const widths = await menu.locator('.action-buttons button').evaluateAll(els => els.map(el => [getComputedStyle(el).height, getComputedStyle(el).minWidth]));
    assert.deepEqual(widths, [['32px', '80px'], ['32px', '80px']]);
    shared.push(await menu.evaluate(el => {
      const scope = el.getAttributeNames().find(n => n.startsWith('_ngcontent-'));
      const rules = [...document.querySelectorAll('style')].filter(s => s.textContent.includes(scope)).flatMap(s => [...s.sheet.cssRules]);
      return rules.filter(r => r.selectorText?.includes('.confirm-btn') && r.selectorText.includes('.cancel-btn') && r.style.height === '32px').length;
    }));
    const height = field('高度'), dimension = field(axes[0]);
    await height.fill('4');
    await dimension.fill('3');
    await button(menu, label('確定')).click();
    await menu.waitFor({ state: 'hidden' });
    await open();
    assert.equal(Number(await height.inputValue()), 4);
    assert.equal(Number(await dimension.inputValue()), 3);
    await button(menu, label('取消')).click();
    await menu.waitFor({ state: 'hidden' });
  }
  console.log(viewport.width, 'box/cylinder menu, height and dimensions passed', { bounds, shared });
  return { bounds, shared };
}

atBothWidths(check, { scene: true }).then(results => {
  for (const { bounds, shared } of results) {
    assert.deepEqual(bounds, [true, true, true], 'properties must stay inside the viewport');
    assert.deepEqual(shared, [1, 1, 1], 'one button base in the context menu');
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
