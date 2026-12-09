const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { atBothWidths, button, openGlb } = require('./planner-style-browser.cjs');

const dist = process.env.PLANNER_BROWSER_DIST || path.resolve(__dirname, '../dist/digital-twin-ui');
const mapStyles = fs.readdirSync(dist).filter(name => name.endsWith('.js') &&
  /\.leaflet-draw-tooltip-subtext\s*\{/.test(fs.readFileSync(path.join(dist, name), 'utf8')));
assert.equal(mapStyles.length, 1, 'one compiled Leaflet stylesheet chunk');

function copies(page) {
  return page.evaluate(() => [...document.querySelectorAll('style')].filter(el =>
    el.textContent.includes('.leaflet-draw-tooltip-subtext') && el.textContent.includes('.leaflet-pane')).length);
}

async function check({ page, settings, requests }, origin, viewport) {
  settings.buildings = [];
  const loads = [];
  page.on('request', r => { if (mapStyles.includes(path.basename(new URL(r.url()).pathname))) loads.push(r.url()); });
  await page.goto(origin + '/project/new');
  await button(page, '新增專案').click();
  await page.getByPlaceholder('輸入名稱').fill('GIS rectangle');
  await page.getByLabel('使用 GIS 地圖').check();
  assert.equal(await copies(page), 0);
  assert.equal(loads.length, 0);
  await button(page, '確認').click();
  const picker = page.locator('app-map-picker'), map = picker.locator('.leaflet-container');
  const draw = map.locator('.leaflet-draw-draw-rectangle');
  await draw.click();
  assert.equal(await copies(page), 1);
  assert.equal(loads.length, 1);
  const previousStyles = await picker.evaluate(el => [...document.querySelectorAll('style')].some(s => s.textContent.includes('.picker-placeholder')));
  await map.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const start = await map.evaluate(el => {
    const b = el.getBoundingClientRect(), body = el.closest('.picker-body').getBoundingClientRect();
    const top = Math.max(b.top, body.top), bottom = Math.min(b.bottom, body.bottom);
    return { x: Math.round(b.left + b.width * .45), y: Math.round((top + bottom) / 2) - 15 };
  });
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  };
  await drag(start.x, start.y, 52, 36);
  const handle = map.locator('.leaflet-edit-resize').first(), polygon = map.locator('.leaflet-overlay-pane path');
  await handle.waitFor();
  assert.equal(await map.locator('.leaflet-edit-resize').count(), 4);
  assert.equal(await handle.evaluate(el => getComputedStyle(el).cursor), 'pointer');
  const before = await polygon.getAttribute('d');
  const corner = await handle.boundingBox();
  await drag(corner.x + corner.width / 2, corner.y + corner.height / 2, 12, 8);
  assert.notEqual(await polygon.getAttribute('d'), before);
  await button(picker, '預覽確認').click();
  await button(picker, '確認並建立').click();
  await page.locator('app-edit-scene canvas.shared-canvas').waitFor();
  await page.locator('app-edit-scene .loading-overlay').waitFor({ state: 'hidden' });
  assert.ok(requests.some(r => r.endpoint === '/api/storeTask' && r.body.action === 'create'));
  assert.equal(await copies(page), 0);
  await page.goto(origin + '/project/new');
  await openGlb(page);
  assert.equal(await copies(page), 0);
  assert.equal(loads.length, 1);
  console.log(viewport.width, 'map stylesheet loaded once on entry, rectangle drawn and resized, GIS created, GLB uploaded and measured');
  return previousStyles;
}
atBothWidths(check, { scene: true }).then(results => {
  assert.deepEqual(results, [false, false], 'retired picker placeholder styles still ship');
}).catch(error => { console.error(error); process.exitCode = 1; });
