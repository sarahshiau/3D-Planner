// Intercept every service call. Chromium exercises the compiled templates and their real handlers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const {
  browserFixture,
  openEditor,
  placeBaseStation,
  startEditorServer,
  stopEditorServer,
} = require('../verify-gis-task-workflow-browser.cjs');
const { button, gisHistory, openGis, openGlb } = require('../planner-style-browser.cjs');
const results = [];
const folder = process.argv[2] || '.';
const wanted = new Set(process.argv.slice(3));
async function main() {
  const origin = await startEditorServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  async function test(id, label, run) {
    if (wanted.size && !wanted.has(id)) return;
    const site = id === 'F33' ? 'https://planner.test' : origin;
    const fixture = await browserFixture(browser, site, { enableRis: true });
    const { page, errors } = fixture;
    page.setDefaultTimeout(25000);
    if (site !== origin)
      await page.route(site + '/**', async (route) => {
        const { pathname, search } = new URL(route.request().url());
        if (/^\/(api|tile)\//.test(pathname)) return route.fallback();
        return route.fulfill({ response: await page.request.get(origin + pathname + search) });
      });
    try {
      await run(fixture, site);
      assert.deepEqual(errors, []);
      results.push({ id, label, status: 'PASS' });
      console.log('PASS', id);
    } catch (error) {
      const message = String(error.stack).slice(0, 600);
      results.push({ id, label, status: 'FAIL', error: message });
      console.error('FAIL', id, message);
    } finally {
      await page.close();
      fs.writeFileSync(path.join(folder, 'review-browser.json'), JSON.stringify(results, null, 2));
    }
  }
  const setLanguage = async (page, lang) => {
    await page.evaluate((l) => window.__editScene.language.switchLang(l), lang);
    await page.waitForFunction((l) => document.documentElement.lang.startsWith(l), lang);
  };
  const position = (xM, yM = 6, heightM = 3) => ({ xM, yM, heightM });
  const station = (id) => ({
    id,
    position: position(id * 3),
    protocol: '5G',
    params: { band: 'n78' },
    antenna: [],
  });
  const ap = {
    id: 7,
    position: position(19),
    params: { band: '5G', channel: '36', wifiProtocol: 'Wi-Fi 5', bandwidth: 20 },
    antenna: [],
  };
  async function history({ page, settings }, input = {}, protocol = '5G') {
    settings.deviceCatalog = true;
    gisHistory(settings, input);
    Object.assign(settings.storedResult.input.map, { protocol, coordinateSystem: 'cartesian' });
    await page.goto(origin + '/project/new');
    await openGis(page);
  }
  async function section(page, name) {
    await page.locator('app-right-sidebar button[title="場域設定"]').click();
    const box = page.locator('app-edit-field-panel .field-accordion-item').filter({ hasText: name }).first();
    await box.locator('.field-accordion-header').click();
    await box.locator('.simple-item').first().waitFor();
    return box;
  }
  async function onExpired(page) {
    await page.waitForURL(origin + '/login');
    await page.locator('.login-panel .error').waitFor();
    assert.match(await page.locator('.login-panel .error').innerText(), /登入已逾時|登入已失效/);
    assert.equal(
      await page.evaluate(
        () =>
          !window.__sonSession &&
          ['son_auth_state', 'son_session', 'sessionId', 'session', '__sonSession'].every(
            (k) => !localStorage.getItem(k),
          ),
      ),
      true,
    );
  }
  try {
    await test('F20', '清單遇到 401 時要求重新登入，不顯示空清單', async ({ page }) => {
      await page.route('**/api/history/**', (r) =>
        r.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*' }, json: {} }),
      );
      await page.goto(origin + '/project/new');
      await onExpired(page);
      assert.doesNotMatch(await page.locator('body').innerText(), /無任何資料/);
    });
    await test('F30', '編輯頁儲存時逾時清除 session，同帳號登入後回到原專案', async (fixture) => {
      const { page } = fixture;
      await history(fixture, { bsList: { defaultBs: [station(2)] } });
      await page.route('**/api/storeTask', (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fallback()
          : route.fulfill({ status: 401, headers: { 'Access-Control-Allow-Origin': '*' }, json: {} }),
      );
      await page.evaluate(async () => {
        try {
          await window.__editScene.executeStoreTask('update');
        } catch {}
      });
      await onExpired(page);
      await page.route('**/api/login', (r) =>
        r.request().method() === 'OPTIONS'
          ? r.fallback()
          : r.fulfill({
              headers: { 'Access-Control-Allow-Origin': '*' },
              json: { sessionId: 'renewed', license: { enable_cellular: 1, enable_add_delete: 1 } },
            }),
      );
      await page.locator('input[name=userId]').fill('gis-test');
      await page.locator('input[name=key]').fill('fixture');
      await page.locator('button[type=submit]').click();
      await page.waitForURL(origin + '/editscene');
      await page.waitForFunction(
        () => window.__editScene?.storedTaskId === 'style-project' && !window.__editScene.loading,
      );
      assert.equal(await page.evaluate(() => window.__editScene.auth.getSessionInfo()), 'renewed');
    });
    await test('F33', 'HTTPS 入口的專案、圖磚、建物及儲存請求均使用同源加密網址', async ({ page }, site) => {
      const urls = [];
      page.on('request', (r) => {
        if (/^https?:/.test(r.url())) urls.push(new URL(r.url()));
      });
      await openEditor(page, site, '5G');
      assert.ok(urls.some((u) => u.pathname.startsWith('/api/history/')));
      assert.ok(urls.some((u) => u.pathname === '/api/interpreter'));
      assert.ok(urls.some((u) => u.pathname === '/api/storeTask'));
      assert.deepEqual([...new Set(urls.map((u) => u.origin))], [site]);
    });
    await test('F34', '同源地名搜尋逾時可重試，不把關鍵字交給公用站點', async ({ page }) => {
      const searches = [];
      await page.route('**/search?**', (r) => {
        searches.push(new URL(r.request().url()));
        if (searches.length > 1)
          return r.fulfill({ json: [{ display_name: 'Result', lat: '24', lon: '121' }] });
      });
      await page.goto(origin + '/project/new');
      await button(page, '新增專案').click();
      await page.getByPlaceholder('輸入名稱').fill('Search test');
      await page.getByLabel('使用 GIS 地圖').check();
      await button(page, '確認').click();
      const picker = page.locator('app-map-picker');
      await picker.locator('[name=searchQuery]').fill('A & B');
      const search = button(picker, '搜尋');
      await search.click();
      await page.waitForFunction(() => document.querySelector('app-map-picker [type=submit]')?.disabled);
      assert.equal(searches[0]?.origin, origin);
      await picker.locator('.tool-hint').filter({ hasText: /逾時/ }).waitFor({ timeout: 14000 });
      assert.ok(await search.isEnabled());
      await search.click();
      await picker.getByText('Result', { exact: true }).waitFor();
      assert.deepEqual(
        searches.map((u) => [u.origin, u.searchParams.get('q')]),
        [
          [origin, 'A & B'],
          [origin, 'A & B'],
        ],
      );
    });
    await test('F37', '冷啟動離線載入圖示，不依賴外部字型', async ({ page }) => {
      const external = [];
      page.on('request', (req) => {
        if (/fonts\.(googleapis|gstatic)\.com/.test(req.url())) external.push(req.url());
      });
      await page.goto(origin + '/project/new');
      await button(page, 'menu').waitFor();
      assert.deepEqual(external, []);
      const icon = await button(page, 'menu').evaluate((el) =>
        [el, ...el.querySelectorAll('*')]
          .flatMap((e) => [getComputedStyle(e), getComputedStyle(e, '::before')])
          .map((s) => s.maskImage)
          .find((s) => s.includes('url(')),
      );
      assert.ok(icon && (!icon.includes('http') || icon.includes(origin)), String(icon));
    });
    await test('F45', '封鎖建物服務後重開，刪除的建物不復活，保留輪廓、高度及材質', async (fixture) => {
      const { page, requests } = fixture;
      let calls = 0;
      await page.route('**/interpreter', (r) => {
        calls++;
        return r.abort();
      });
      const footprintPoints = [
        { xM: 7, yM: 3 },
        { xM: 13, yM: 12 },
        { xM: 7, yM: 10 },
      ];
      await history(fixture, {
        obstacleList: [
          {
            name: 'building_006',
            shape: 4,
            angle: 30,
            obstHeight: 15,
            materialId: 17,
            position: position(10, 7.5, 2),
            footprintPoints,
          },
        ],
      });
      await page.evaluate(() => window.__editScene.executeStoreTask('update'));
      const rows = requests.findLast((r) => r.endpoint === '/api/storeTask').body.obstacleList;
      assert.equal(calls, 0);
      assert.equal(rows.length, 1);
      assert.deepEqual([rows[0].obstHeight, rows[0].materialId], [15, 17]);
      assert.equal(rows[0].footprintPoints.length, 3);
      rows[0].footprintPoints.forEach(({ xM, yM }, i) =>
        assert.ok(Math.hypot(xM - footprintPoints[i].xM, yM - footprintPoints[i].yM) < 0.01),
      );
    });
    await test('F46', '混合場域中英文清單區分 AP 和基站，參數對應所選 AP', async (fixture) => {
      const { page } = fixture;
      await history(fixture, { bsList: { defaultBs: [station(2)] }, apList: { defaultAp: [ap] } }, '5G+WiFi');
      await section(page, /場域內既有.*(?:基站|AP)/);
      const box = page
        .locator('app-edit-field-panel .field-accordion-item')
        .filter({ has: page.locator('.simple-item:visible') });
      for (const lang of ['zh', 'en']) {
        await setLanguage(page, lang);
        const names = await box.locator('.simple-item-header>span').allTextContents();
        assert.ok(
          names.some((n) => /AP\s*7/.test(n)),
          String(names),
        );
        assert.ok(
          names.some((n) => (lang === 'zh' ? /基站\s*2/ : /Base station\s*2/i).test(n)),
          String(names),
        );
      }
      await box
        .locator('.simple-item')
        .filter({ hasText: /AP\s*7/ })
        .locator('.settings-btn')
        .click();
      assert.match(
        await page.locator('app-existing-bs-settings-modal .modal-title').innerText(),
        /(AP|Access point).*7/i,
      );
    });
    await test('F52', 'Wi-Fi 與混合場域在填表和放置前看得到 5G 規劃限制', async ({ page }) => {
      await openEditor(page, origin, 'WiFi');
      await page.locator('app-left-sidebar button[title="通訊元件"]').click();
      await page.locator('app-right-sidebar button[title="規劃目標"]').click();
      for (const network of ['WiFi', '5G+WiFi', '5G']) {
        await page.evaluate((n) => {
          const e = window.__editScene;
          e.fieldSettingsState.networkType = n;
          window.ng.applyChanges(e);
        }, network);
        const count = await page.getByText('規劃僅支援 5G 場域', { exact: true }).count();
        assert.equal(count, network === '5G' ? 0 : 2, network);
      }
    });
    await test('F57', 'GLB 三種網路在通訊元件入口說明只提供 5G 裝置預覽', async ({ page }) => {
      await page.goto(origin + '/project/new');
      await openGlb(page);
      await page.locator('app-left-sidebar button[title="通訊元件"]').click();
      for (const network of ['WiFi', '5G+WiFi', '5G']) {
        await page.evaluate((n) => {
          const e = window.ng.getComponent(document.querySelector('app-glbmap'));
          e.fieldSettingsState.networkType = n;
          window.ng.applyChanges(e);
        }, network);
        assert.match(await page.locator('app-glbmap').innerText(), /GLB.*5G.*AP/);
        assert.ok(await page.getByText('5G 基站', { exact: true }).count());
      }
      const glb = page.locator('app-glbmap'),
        right = glb.locator('app-right-sidebar');
      await glb.evaluate((host) => {
        const e = window.ng.getComponent(host);
        e.fieldDomainStore.addExistingBs({ x: 2, y: 3, z: 4, protocol: '5G' }, 2);
      });
      for (const network of ['WiFi', '5G+WiFi', '5G']) {
        await glb.evaluate(async (host, n) => {
          const e = window.ng.getComponent(host);
          if (!e.isEditMode()) e.onBackToEditMode();
          e.fieldSettingsState.networkType = n;
          await e.onStartCompute();
          window.ng.applyChanges(e);
        }, network);
        for (const lang of ['zh', 'en']) {
          await glb.evaluate((host, l) => window.ng.getComponent(host).language.switchLang(l), lang);
          const zh = lang === 'zh';
          const open = (title) => right.locator('button[title="' + title + '"]').click();
          await open(zh ? '場域設定' : 'Site settings');
          const settings = await right.locator('.setting-layout').innerText();
          assert.ok(settings.includes(network.replace('WiFi', 'Wi-Fi')), settings);
          assert.match(settings, zh ? /共1台/ : /1 device/i);
          await open(zh ? '場域物件' : 'Site objects');
          const card = right.locator('.object-card').first();
          const name = zh ? /基站\s*2/ : /base station\s*2/i;
          assert.match(await card.innerText(), name);
          await card.click();
          const left = await glb.locator('.left-panel').innerText();
          assert.match(left, name);
          assert.match(left, /BS-2/);
          await open(zh ? '深入分析' : 'Detailed analysis');
          assert.match(await right.innerText(), zh ? /尚未執行網路分析/ : /No network analysis/i);
          await open(zh ? '深入分析' : 'Detailed analysis');
        }
      }
    });
    await test('F69', '空場域運算提示及檢視項目依設備協定顯示', async ({ page }) => {
      await openEditor(page, origin, '5G');
      for (const [network, terms] of [
        ['5G', ['基站']],
        ['WiFi', ['AP']],
        ['5G+WiFi', ['基站', 'AP']],
      ]) {
        const hint = await page.evaluate((n) => {
          const e = window.__editScene;
          e.fieldSettingsState.networkType = n;
          window.ng.applyChanges(e);
          return e.startComputeHint;
        }, network);
        for (const term of terms) assert.ok(hint.includes(term), network + ' ' + hint);
        if (network === 'WiFi') assert.doesNotMatch(hint, /基站/);
      }
    });
    await test('F74', '英文與中文刪除對話框翻譯設備名稱，取消保留原設備', async (fixture) => {
      const { page } = fixture;
      await history(fixture, { bsList: { defaultBs: [station(2)] }, apList: { defaultAp: [ap] } }, '5G+WiFi');
      for (const lang of ['en', 'zh']) {
        await setLanguage(page, lang);
        for (const wifi of [false, true]) {
          await page.evaluate((wifi) => {
            const e = window.__editScene;
            const row = e.fieldDomainStore.snapshot.existingBs.find((r) => (r.protocol === 'Wi-Fi') === wifi);
            const entry = e.sceneObjectRegistry.get(row.id);
            e.clearCurrentSelection();
            e.onFieldCardSelect({ kind: 'existingBs', sectionId: 'existingBs', rowId: row.id });
            e.selectionVisuals.selectedMesh = entry.rootMesh ?? entry.ownerNode;
            e.onMenuAction('delete');
            window.ng.applyChanges(e);
          }, wifi);
          const card = page.locator('.planner-modal-card.type-question');
          const body = await card.innerText();
          assert.match(body, lang === 'en' ? /delete/i : /刪除/);
          assert.match(body, wifi ? /AP\s*7/i : lang === 'en' ? /base station\s*2/i : /基站\s*2/);
          await button(card, lang === 'en' ? 'Cancel' : '取消').click();
          await card.waitFor({ state: 'hidden' });
          assert.equal(
            await page.evaluate(() => window.__editScene.fieldDomainStore.snapshot.existingBs.length),
            2,
          );
        }
      }
    });
    await test(
      'F78',
      '整體規劃兩項自訂數量為零時先確認，可取消並改為一台',
      async ({ page, settings, requests }) => {
        settings.deviceCatalog = true;
        await openEditor(page, origin, '5G');
        await placeBaseStation(page);
        await page.evaluate(() => window.__editScene.handleRightPanelChange('task'));
        const panel = page.locator('app-edit-task-panel');
        await panel.getByText('以整體場域為主進行規劃', { exact: true }).click();
        await panel.getByRole('button', { name: '基站參數設定' }).click();
        await page.evaluate(() =>
          window.__editScene.spawnPlaceablePinMarkerAt(
            'antenna_placeable',
            window.__gisTestCoordinates.worldPoint([42, 30, 3]),
            'ground',
          ),
        );
        const toggle = () => page.locator('app-right-sidebar button[title=規劃目標]').click();
        await toggle();
        const start = button(page, '開始規劃');
        await start.click();
        const card = page.locator('.planner-modal-card.type-question');
        assert.match(await card.innerText(), /不會新增/);
        await button(card, '取消').click();
        assert.equal(requests.filter((r) => r.endpoint === '/api/calculate').length, 0);
        await toggle();
        await panel.getByRole('button', { name: '基站參數設定' }).click();
        await panel
          .locator('.cfg-item')
          .filter({ has: page.locator('input[name=bsCountMode]') })
          .getByRole('spinbutton')
          .fill('1');
        await toggle();
        const [request] = await Promise.all([
          page.waitForRequest('**/api/calculate', { timeout: 7000 }),
          start.click(),
        ]);
        const bs = request.postDataJSON().algorithm.bs;
        assert.equal(bs.plannedCount, 1, JSON.stringify(bs));
      },
    );
    await test('F104', '行動終端的設定按鈕有圖示與名稱，點擊開啟該筆資料', async (fixture) => {
      const { page } = fixture;
      await history(fixture, { ueList: [{ id: 1, position: position(4), rxGain: 3 }] });
      const box = await section(page, /行動終端分佈/);
      const gear = box.locator('.settings-btn').first();
      assert.equal(await gear.getAttribute('aria-label'), '設定');
      assert.ok(
        await gear.evaluate((b) =>
          [b, ...b.querySelectorAll('*')].some((el) =>
            [getComputedStyle(el), getComputedStyle(el, '::before')].some((s) =>
              s.maskImage.includes('url('),
            ),
          ),
        ),
      );
      await gear.click();
      await page.locator('app-ue-settings-modal .modal-overlay:visible').waitFor();
      assert.equal(
        await page.evaluate(() => {
          const p = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
          return p.ueSettingsTarget.id === p.ueDistributionList[0].id;
        }),
        true,
      );
    });
    await test('F114', '依序點選兩個 3D 基站再點清單，選取雙向同步', async (fixture) => {
      const { page } = fixture;
      await history(fixture, { bsList: { defaultBs: [station(2), station(5)] } });
      const box = await section(page, /場域內既有.*基站/);
      for (const seq of [2, 5]) {
        await page.evaluate((n) => {
          const e = window.__editScene;
          const row = e.fieldDomainStore.snapshot.existingBs.find((r) => r.seq === n);
          const entry = e.sceneObjectRegistry.get(row.id);
          const selection = e.selectionVisuals;
          const pick = selection.pickOwner;
          // Inject only ray picking. Use the actual Babylon pointer handler and panel bindings.
          selection.pickOwner = () => entry.ownerNode;
          try {
            e.handleSelectionPointer({
              type: 1,
              event: { button: 0, altKey: false },
              pickInfo: { pickedMesh: entry.rootMesh },
            });
          } finally {
            selection.pickOwner = pick;
          }
          window.ng.applyChanges(e);
        }, seq);
        assert.equal(await box.locator('.simple-item.is-selected').count(), 1);
        assert.match(await box.locator('.simple-item.is-selected').innerText(), new RegExp('基站\\s*' + seq));
      }
      await box
        .locator('.simple-item-header>span')
        .filter({ hasText: /基站\s*2/ })
        .click();
      assert.equal(
        await page.evaluate(() => {
          const e = window.__editScene;
          return (
            e.selectionVisuals.activeOwner()?.metadata?.fieldRowId ===
            e.fieldDomainStore.snapshot.existingBs.find((r) => r.seq === 2).id
          );
        }),
        true,
      );
    });
  } finally {
    await browser.close();
    stopEditorServer();
  }
  if (results.some((v) => v.status !== 'PASS')) process.exitCode = 1;
}
main().catch((err) => {
  console.error(err);
  stopEditorServer();
  process.exitCode = 1;
});
