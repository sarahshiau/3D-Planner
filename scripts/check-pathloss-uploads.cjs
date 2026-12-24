const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { button, openCatalog } = require('./planner-style-browser.cjs');
const { startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

function measurements(slope, count = 25) {
  const xlsx = require('xlsx');
  const book = xlsx.utils.book_new();
  const template = xlsx.readFile(
    require('node:path').join(__dirname, '../src/assets/templates/ITRI_pathlossmodel_template.xlsx'),
  );
  const data = xlsx.utils.sheet_to_json(template.Sheets[template.SheetNames[0]], { header: 1 }).slice(0, 7);
  data[4] = [null, 0, 0, 3, 23, 3500];
  for (let i = 1; i <= count; i++) {
    const d = slope ? i : 1;
    data.push([null, 2 * d, 1.5 * d, 1.5, 23 - slope * Math.log10(3 * d)]);
  }
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet(data), 'Sheet1');
  return {
    name: 'measurements.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }),
  };
}

async function checkUploads({ apiOrigin, database, signIn, user }) {
  const origin = await startEditorServer();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_EXECUTABLE || undefined,
    });
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const response = await route.fetch({ url: apiOrigin + url.pathname + url.search, maxRedirects: 0 });
      await route.fulfill({ response });
    });
    await page.goto(origin + '/login');
    await signIn(page);
    await page.waitForURL(origin + '/project/new');
    const list = await openCatalog(page, origin, '無線衰減模型管理', 'pathloss-model');
    const add = page.locator('app-pathloss-model-add-modal .modal-card');
    const edit = page.locator('app-pathloss-model-edit-modal .modal-card');
    const alert = page.locator('.planner-modal-card');
    const prefix = 'QA' + Date.now().toString(36);
    const row = (name) => list.locator('tbody tr').filter({ has: page.getByText(name, { exact: true }) });
    const read = async () =>
      (
        await database.execute(
          'SELECT id, name, distance_power_loss, floor_penetration_loss FROM lib_indoor_pathloss_model WHERE user_id=? AND name LIKE ? ORDER BY id',
          [user, prefix + '%'],
        )
      )[0];
    const upload = async (name, file, original, expectedStatus, rejectionCode) => {
      const modal = original ? edit : add;
      if (original) await button(row(original), '編輯').click();
      else {
        await button(list, '新增').click();
        await add.getByRole('radio', { name: '匯入檔案' }).check();
      }
      await modal.getByRole('textbox').first().fill(name);
      await modal.locator('input[type=file]').setInputFiles(file);
      const response = page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().includes('/calculatePathLossModel/'),
      );
      await button(modal, '確定').click();
      const reply = await response;
      assert.equal(reply.status(), expectedStatus, 'Path loss upload status');
      const rows = await read();
      if (expectedStatus === 200) {
        const result = await reply.json();
        assert(
          rows.some((r) => r.id === result.id && r.name === name),
          'Upload acknowledged before persistence',
        );
        if (!original) await button(alert, '確定').click();
        await row(name).waitFor();
      } else {
        if (rejectionCode) {
          assert.equal((await reply.json()).statusCode, rejectionCode);
          await alert.getByText(new RegExp(rejectionCode)).first().waitFor();
        }
        await button(alert, '確定').click();
        if (await modal.isVisible()) await button(modal, '取消').click();
      }
      return rows;
    };
    const first = prefix + 'A',
      renamed = prefix + 'B';
    assert.equal((await read()).length, 0);
    let rows = await upload(first, measurements(20), null, 200);
    const [initial] = rows;
    for (const [name, slope] of [
      [first, 25],
      [renamed, 30],
    ]) {
      const before = rows[0];
      rows = await upload(name, measurements(slope), first, 200);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, initial.id);
      assert.notEqual(rows[0].distance_power_loss, before.distance_power_loss);
    }
    for (const [name, file, target, status, code] of [
      [renamed, measurements(0), renamed, 422, '400_009'],
      [prefix + 'C', measurements(30, 2), null, 422, '400_007'],
      [renamed, measurements(20), null, 409],
    ]) {
      const after = await upload(name, file, target, status, code);
      assert.deepEqual(after, rows, 'Rejected upload changed the model');
    }
    return { imported: 1, replaced: 2, rejected: 3 };
  } finally {
    try {
      await browser?.close();
    } finally {
      stopEditorServer();
    }
  }
}
module.exports = { checkUploads };
