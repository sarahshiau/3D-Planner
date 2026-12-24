const assert = require('node:assert/strict');
const { atBothWidths, button, gisHistory, openGis, openGlb, capture } = require('./planner-style-browser.cjs');

async function railRules(page) {
  return page.evaluate(() => {
    const rules = [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
      .flatMap(s => [...s.cssRules]).filter(r => r.selectorText);
    return [rules.filter(r => r.selectorText.includes('app-left-sidebar') &&
      r.selectorText.includes('app-right-sidebar') && r.selectorText.includes('.planner-rail__btn')).length,
      rules.filter(r => /\.rs--edit\[|\.rs-modal-backdrop\[|\.stats-toolbar\[/.test(r.selectorText)).length];
  });
}

async function checkTools(page, kind) {
  const rail = page.locator('app-left-sidebar');
  const tray = rail.getByTitle('通訊元件', { exact: true });
  await tray.click();
  assert.ok(await tray.evaluate(el => el.classList.contains('active')));
  assert.equal(await tray.locator('img').evaluate(el => getComputedStyle(el).width), '22px');
  await capture(tray, kind + '-active-left');
  const grid = page.locator('.left-panel .leftsidepatal-grid');
  await grid.waitFor();
  const baseStation = grid.getByText(kind === 'GIS' ? '5G基站' : '5G 基站', { exact: true });
  await baseStation.waitFor();
  assert.equal(await grid.getByText(/Wi-Fi.*AP/).count(), 0);
  assert.equal(await grid.evaluate(el => getComputedStyle(el).display), 'grid');
  const header = page.locator('.left-panel > .panel-header');
  await capture(header, kind + '-tool-header');
  const shared = await header.evaluate(el => [...document.styleSheets].filter(s => !s.href || new URL(s.href).origin === location.origin)
    .flatMap(s => [...s.cssRules]).filter(r => r.selectorText?.includes('.left-panel') && r.selectorText.endsWith('.panel-header') && el.matches(r.selectorText)).length);
  if (kind === 'GLB') await baseStation.click();
  await tray.click();
  await grid.waitFor({ state: 'hidden' });
  return shared;
}

async function check({ page, settings }, origin, viewport) {
  gisHistory(settings);
  await page.goto(origin + '/project/new');
  await openGis(page);
  const gis = await checkTools(page, 'GIS');
  await button(page, '回專案列表').click();
  await openGlb(page);
  const glb = await checkTools(page, 'GLB');
  await page.locator('app-glbmap canvas.shared-canvas').click();
  await page.locator('app-glbmap .toolbar-btn--primary:not(.toolbar-btn--disabled)').waitFor();
  await button(page, '開始預覽').click();
  await page.locator('app-banner').getByText('GLB 預覽結果・示意資料', { exact: true }).waitFor();
  const right = page.locator('app-right-sidebar');
  const analysis = right.getByTitle('深入分析', { exact: true });
  await analysis.click();
  assert.ok(await analysis.evaluate(el => el.classList.contains('active')));
  await capture(analysis, 'GLB-active-right');
  await right.getByText('本機預覽僅提供示意資料，尚未執行網路分析。',{exact:true}).waitFor();
  const stats = button(right, '統計資訊');
  await stats.click();
  const charts = right.locator('app-result-stats-charts[group=field] .stats-chart-host');
  await charts.nth(1).waitFor();
  assert.equal(await charts.count(), 2);
  await button(right, '訊號強度統計').click();
  assert.ok(await stats.evaluate(el => el.classList.contains('active')));
  await analysis.click();
  await charts.first().waitFor({ state: 'hidden' });
  await page.locator('app-banner').getByTitle('回到編輯模式').click();
  await button(page.locator('app-confirm-dialog'), '確定').click();
  await button(page, '開始預覽').waitFor();
  await button(page, '回專案列表').click();
  await openGis(page);
  await page.locator('app-edit-scene .toolbar-project-name').getByText('GIS styles').waitFor();
  const rails = await railRules(page);
  console.log(viewport.width, 'GIS/GLB tool grids, GLB upload, preview, statistics navigation and return passed');
  return [gis, glb, rails];
}

atBothWidths(check, { scene: true }).then(results => {
  for (const copies of results) assert.deepEqual(copies, [1, 1, [3, 0]]);
}).catch(error => { console.error(error); process.exitCode = 1; });
