// Extra checks use the repository's intercepted HTTP fixtures. Run after the development build.
const path = require('node:path'),
  fs = require('node:fs');
const req = require('node:module').createRequire(path.resolve('package.json'));
const assert = require('node:assert/strict');
const { chromium } = req('playwright');
const { browserFixture, startEditorServer, stopEditorServer } = req(
  './scripts/verify-gis-task-workflow-browser.cjs',
);
const { gisHistory, openGis, button } = req('./scripts/planner-style-browser.cjs');
const output = process.argv[2] || '.',
  results = [];
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': '*',
};
const record = (id, label, expected, actual, pass) => {
  const status = pass ? 'PASS' : 'FAIL';
  results.push({ id, label, status, expected, actual });
  console.log(id, status, JSON.stringify(actual));
};
(async () => {
  const origin = await startEditorServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  console.log('Chromium', browser.version());
  async function run(id, exercise) {
    const fixture = await browserFixture(browser, origin);
    fixture.page.setDefaultTimeout(30000);
    try {
      await exercise(fixture);
    } catch (e) {
      console.error(id, String(e.message).slice(0, 380));
      results.push({
        id,
        status: 'ERROR',
        error: String(e.message).slice(0, 380),
      });
    } finally {
      await fixture.page.close();
    }
  }
  try {
    const position = (xM, yM = 6, heightM = 3) => ({ xM, yM, heightM });
    const history = async ({ page, settings }, input, protocol = '5G') => {
      settings.deviceCatalog = true;
      settings.antennas = [21, 22, 23, 31, 32].map((antennaID) => ({
        antennaID,
        antennaName: 'Model ' + antennaID,
        antennaType: 'omnidirectional',
        protocol: antennaID < 30 ? '5G' : 'Wi-Fi',
        property: 'default',
      }));
      gisHistory(settings, input);
      Object.assign(settings.storedResult.input.map, { protocol, coordinateSystem: 'cartesian' });
      await page.goto(origin + '/project/new');
      await openGis(page);
    };
    const saveDraft = async ({ page, requests }) => {
      const initial = requests.length;
      await page.evaluate(() => window.__editScene.executeStoreTask('update'));
      const body = requests.slice(initial).findLast((r) => r.endpoint === '/api/storeTask')?.body;
      assert.ok(body, 'missing storeTask request');
      return body;
    };
    const openDevice = async (page, index = 0) => {
      await page.evaluate((n) => {
        const e = window.__editScene;
        e.openExistingBsSettings(e.fieldDomainStore.snapshot.existingBs[n]);
      }, index);
      const modal = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
      await modal
        .locator('select[formcontrolname=antennaId] option:not([disabled])')
        .first()
        .waitFor({ state: 'attached' });
      return modal;
    };
    const field = (modal, key) => modal.locator('[formcontrolname="' + key + '"]');
    const selected = async (modal, key) =>
      (await field(modal, key).locator('option:checked').innerText()).trim();
    const submit = async (modal) => {
      await button(modal, '確定').click();
      await modal.waitFor({ state: 'hidden', timeout: 6000 });
    };
    await run('F03', async (fixture) => {
      const { page } = fixture;
      const fddParam = {
        dl: { frequency: 2140, bandwidth: 5, scs: 15 },
        ul: { frequency: 1950, bandwidth: 10, scs: 30 },
      };
      const station = {
        id: 7,
        protocol: '5G',
        position: position(5),
        txPower: 24,
        params: { band: 'n1', duplex: { isTdd: false, isFdd: true, fddParam } },
        antenna: [],
      };
      await history(fixture, { bsList: { defaultBs: [station] } });
      const m = await openDevice(page);
      await field(m, 'antennaId').selectOption({ label: 'Model 22' });
      await field(m, 'centerFrequency').fill('2110.1236');
      await field(m, 'ulFrequency').fill('1980.001');
      await m.locator('[role=alert]').filter({ hasText: '1920' }).waitFor();
      await field(m, 'ulFrequency').fill('1980.0004');
      await submit(m);
      const body = await saveDraft(fixture);
      const bs = body.bsList.defaultBs[0];
      assert.deepEqual(
        bs.antenna.map((x) => [x.id, x.modelId]),
        [[1, 22]],
      );
      const { dl, ul } = bs.params.duplex.fddParam;
      assert.deepEqual(
        [dl.frequency, dl.scs, dl.bandwidth, ul.frequency, ul.scs, ul.bandwidth],
        [2110.124, 15, 5, 1980, 30, 10],
      );
      await history(fixture, body);
      const reopened = await openDevice(page);
      const actual = await Promise.all(
        ['centerFrequency', 'ulFrequency'].map((n) => field(reopened, n).inputValue()),
      );
      record(
        'F03',
        'FDD 小數頻率邊界、空天線清單選型與存檔重開',
        ['2110.124', '1980'],
        actual,
        actual.join('/') === '2110.124/1980',
      );
    });
    await run('F42', async (fixture) => {
      const { page } = fixture;
      const antenna = [21, 22].map((modelId, i) => ({
        id: i + 1,
        modelId,
        gain: 8 + i,
        position: position(5 + i),
        installation: 'Ceiling',
        angle: { thetaDeg: 4, phiDeg: 8, fixed: true },
      }));
      const tddParam = {
        dl: { frequency: 3600, scs: 30, bandwidth: 100, frameRatio: 60, mimo: 2 },
        ul: { frequency: 3500, scs: 15, bandwidth: 20, frameRatio: 40, mimo: 3 },
      };
      const station = {
        id: 7,
        protocol: '5G',
        position: position(5),
        txPower: 24,
        params: { band: 'n78', duplex: { isTdd: true, isFdd: false, tddParam } },
        antenna,
      };
      await history(fixture, { bsList: { defaultBs: [station] } });
      const m = await openDevice(page);
      assert.equal(await selected(m, 'ulLayers'), '3');
      await field(m, 'subcarrierSpacing').selectOption({ label: '15' });
      assert.equal(await selected(m, 'bandwidth'), '請重新選擇頻寬');
      await m.locator('[role=alert]').filter({ hasText: '頻寬' }).waitFor();
      await field(m, 'bandwidth').selectOption({ label: '50' });
      await field(m, 'subcarrierSpacing').selectOption({ label: '60' });
      assert.equal(await selected(m, 'bandwidth'), '50');
      assert.equal(await selected(m, 'ulLayers'), '3');
      await submit(m);
      const openAntenna = async () => {
        await page.evaluate(() => {
          const e = window.__editScene;
          e.openAntennaSettings(e.fieldDomainStore.snapshot.existingBs[0]);
        });
        const card = page.locator('app-antenna-settings-modal .modal-overlay:visible');
        await card.locator('select:not([formcontrolname])').selectOption({ label: '2' });
        await card
          .locator('.modal-title')
          .filter({ hasText: /基站\s*7.*天線\s*2/ })
          .waitFor();
        await field(card, 'modelId').getByRole('option', { name: 'Model 23' }).waitFor({ state: 'attached' });
        return card;
      };
      const card = await openAntenna();
      assert.equal(await selected(card, 'modelId'), 'Model 22');
      await field(card, 'modelId').selectOption({ label: 'Model 23' });
      await submit(card);
      const body = await saveDraft(fixture);
      const saved = body.bsList.defaultBs[0];
      const { dl, ul } = saved.params.duplex.tddParam;
      assert.deepEqual(
        [dl.scs, dl.bandwidth, dl.frameRatio, ul.frequency, ul.scs, ul.bandwidth, ul.frameRatio, ul.mimo],
        [60, 50, 60, 3500, 15, 20, 40, 3],
      );
      assert.deepEqual(
        [saved.antenna[1].angle.thetaDeg, saved.antenna[1].angle.phiDeg, saved.antenna[1].angle.fixed],
        [4, 8, true],
      );
      const actual = saved.antenna.map((x) => [x.id, x.modelId, x.gain]);
      assert.deepEqual(actual, [
        [1, 21, 8],
        [2, 23, 9],
      ]);
      await history(fixture, body);
      const restored = await openAntenna();
      assert.equal(await selected(restored, 'modelId'), 'Model 23');
      assert.equal(await selected(restored, 'installation'), '吸頂');
      for (const [key, value] of [
        ['theta', '4'],
        ['phi', '8'],
        ['gain', '9'],
      ])
        assert.equal(
          await (key === 'gain' ? field(restored, key) : restored.locator('#antenna-' + key)).inputValue(),
          value,
        );
      record(
        'F42',
        '換第二支天線後重開並核對型號、增益、角度與安裝方式',
        [
          [1, 21, 8],
          [2, 23, 9],
        ],
        actual,
        true,
      );
    });
    await run('F83', async (fixture) => {
      const { page, settings } = fixture;
      const params = {
        band: '5G',
        channel: '36',
        bandwidth: 20,
        wifiProtocol: 'Wi-Fi 6',
        guardInterval: 0,
        noiseFigure: 2,
      };
      const antenna = [31, 32].map((modelId, i) => ({
        id: i + 1,
        modelId,
        gain: i + 1,
        position: position(5 + i),
      }));
      const ap = { id: 3, position: position(5), params, antenna };
      await history(
        fixture,
        { apList: { defaultAp: [ap], candidateAp: { position: [{ id: 1, ...position(10) }] } } },
        'Wi-Fi',
      );
      assert.equal(await page.evaluate(() => window.__editScene.goalMode), 'simulation');
      await page.evaluate(() => {
        const e = window.__editScene;
        const store = e.fieldDomainStore,
          row = store.snapshot.existingBs[0];
        store.updateExistingBs(row.id, { x: row.x + 1 });
      });
      const modal = await openDevice(page);
      assert.equal(await selected(modal, 'guardInterval'), '0');
      await field(modal, 'noiseFigure').fill('4');
      await submit(modal);
      const wifi = await saveDraft(fixture);
      const savedAp = wifi.apList.defaultAp[0];
      assert.deepEqual(
        [
          savedAp.params.noiseFigure,
          savedAp.params.guardInterval,
          savedAp.position.xM,
          ...savedAp.antenna.map((a) => a.position.xM),
        ],
        [4, 0, 6, 6, 7],
      );
      const candidate = {
        position: [
          { id: 1, ...position(4) },
          { id: 2, ...position(9) },
        ],
        antenna: { modelId: 21 },
      };
      const tddParam = {
        dl: { frequency: 3700, scs: 30, bandwidth: 100, frameRatio: 60 },
        ul: { frequency: 3550, scs: 60, bandwidth: 40, frameRatio: 40 },
      };
      const algorithm = {
        enabled: { das: false },
        bs: { plannedCount: 1, setting: { duplex: { isFdd: false, isTdd: true, tddParam } } },
        evaluationFunc: {
          subfield: [
            {
              id: 2,
              func: [
                { type: 'ulThroughput', value: 12 },
                { type: 'dlThroughput', value: 30 },
              ],
            },
          ],
        },
      };
      const shape = {
        id: 2,
        radius: 10,
        vertices: [{ xM: 13, yM: 14 }],
        rotateAngle: 0,
        verticesRotated: true,
      };
      const rect = {
        id: 0,
        verticesRotated: true,
        rotateAngle: 0,
        vertices: [
          [1, 1],
          [5, 1],
          [5, 5],
          [1, 5],
        ].map(([xM, yM]) => ({ xM, yM })),
      };
      settings.pathLossModels = [{ id: 27, name: 'Model 27', distancePowerLoss: 2, floorPenetrationLoss: 1 }];
      gisHistory(settings);
      const map = { ...settings.storedResult.input.map, resolution: 0.5, coordinateSystem: 'cartesian' };
      const draft = {
        map,
        bsList: { candidateBs: candidate },
        algorithm,
        ueList: [
          { id: 1, floorId: 1, position: position(12, 8, 1) },
          { id: 2, position: position(14, 8, 1) },
        ],
        obstacleList: [
          {
            id: 1,
            position: position(12, 12, 0),
            shape: 3,
            obstLength: 12,
            obstWidth: 8,
            obstHeight: 3,
            angle: 30,
            materialId: 2,
          },
        ],
        field: {
          ueScalingFactor: 0.75,
          defaultPathLossModel: { '5g': 27, wifi: -1 },
          subfieldList: [{ subfieldId: 2, floorId: 1, shape }],
          regionalDivision: [{ regionId: 1, floorId: 1, shape: rect, pathLossModel: { id: -1 } }],
        },
      };
      await history(fixture, draft);
      await page.getByRole('button', { name: '開始規劃', exact: true }).waitFor();
      const view = await page.evaluate(() => {
        const e = window.__editScene,
          s = e.fieldDomainStore.snapshot;
        const o = s.obstacles.find((r) => r.shape === 'trapezoid'),
          mesh = e.sceneObjectRegistry.get(o.id).ownerNode;
        const vertices = mesh.getVerticesData('position');
        const corners = new Set();
        for (let i = 0; i < vertices.length; i += 3) corners.add([vertices[i], vertices[i + 2]].join(','));
        const circle = e.sceneObjectRegistry.get(s.observes[0].id).ownerNode;
        const box = circle.getBoundingInfo().boundingBox;
        const rotation = (mesh.rotation.y * 180) / Math.PI;
        e.openZonePathLoss(s.zones[0].id);
        return [
          e.fieldSettingsState.heatmapGrid,
          s.ueList.length,
          corners.size,
          ...new Set([...corners].map((p) => Math.abs(Number(p.split(',')[0])))),
          box.extendSizeWorld.x * 2,
          box.extendSizeWorld.z * 2,
          rotation,
        ];
      });
      assert.deepEqual(view.slice(0, 3), ['0.5x0.5', 2, 4]);
      assert.deepEqual(
        view.slice(3, 5).sort((a, b) => a - b),
        [5, 10],
      );
      for (const diameter of view.slice(5, 7))
        assert.ok(Math.abs(diameter - 20) < 0.001, 'circle diameter ' + diameter);
      assert.ok(
        Math.abs((view[7] + 390) % 360) < 0.001 || Math.abs(view[7] - 30) < 0.001,
        'angle ' + view[7],
      );
      const zone = page.locator('app-zone-pathloss-settings-modal .modal-overlay:visible');
      await zone.locator('option:checked').filter({ hasText: '沿用場域模型' }).waitFor({ state: 'attached' });
      await submit(zone);
      const result = await saveDraft(fixture);
      const { dl, ul } = result.algorithm.bs.setting.duplex.tddParam;
      const actual = [
        dl.frequency,
        dl.scs,
        dl.bandwidth,
        ul.frequency,
        ul.scs,
        ul.bandwidth,
        result.field.ueScalingFactor,
      ];
      assert.deepEqual(actual, [3700, 30, 100, 3550, 60, 40, 0.75]);
      assert.equal(result.bsList.candidateBs.position.length, 2);
      assert.equal(result.algorithm.bs.plannedCount, 1);
      assert.deepEqual(
        result.algorithm.evaluationFunc.subfield[0].func.map((v) => [v.type, v.value]),
        [
          ['ulThroughput', 12],
          ['dlThroughput', 30],
        ],
      );
      assert.equal(result.field.regionalDivision[0].pathLossModel.id, -1);
      const o = result.obstacleList[0];
      assert.deepEqual([o.shape, o.obstLength, o.obstWidth, o.obstHeight, o.angle], [3, 12, 8, 3, 30]);
      const circle = result.field.subfieldList[0].shape;
      assert.deepEqual(
        [circle.id, circle.radius, circle.vertices[0].xM, circle.vertices[0].yM],
        [2, 10, 13, 14],
      );
      assert.equal(result.map.resolution, 0.5);
      assert.deepEqual(
        result.ueList.map((t) => Object.hasOwn(t, 'floorId')),
        [true, false],
      );
      record(
        'F83',
        'Wi-Fi 草稿維持模擬，規劃草稿還原候選點、上下行、觀測區與場景',
        [3700, 30, 100, 3550, 60, 40, 0.75],
        actual,
        true,
      );
    });
    await run('F15', async ({ page, settings }) => {
      settings.history = [1, 2].map((id) => ({
        taskName: 'Audit ' + id,
        groupId: id,
        groupTask: [],
      }));
      let attempts = 0;
      await page.route('**/api/deleteTask*/**', (route) => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
        attempts++;
        return route.fulfill({ headers, status: 409, json: { msg: 'In use' } });
      });
      await page.goto(origin + '/project/new');
      const del = page.locator('.project-group .parent-row .delete-btn');
      await del.first().click();
      await button(page.locator('.type-question'), '確定').click();
      await button(page.locator('.type-error'), '確定').click();
      const locked = await del.evaluateAll((xs) => xs.map((n) => n.disabled));
      record(
        'F15',
        '模擬 409 並關閉提示後，兩組專案的刪除鈕不應停用',
        [false, false],
        locked,
        attempts === 1 && locked.length === 2 && locked.every((x) => !x),
      );
    });
    await run('F82', async ({ page }) => {
      let tiles = 0,
        external = 0;
      page.on('request', (r) => {
        const u = new URL(r.url());
        if (u.pathname.startsWith('/tile/')) tiles++;
        if (u.hostname.includes('tile.openstreetmap.org')) external++;
      });
      await page.goto(origin + '/project/new');
      await button(page, '新增專案').click();
      await page.getByPlaceholder('輸入名稱').fill('AuditMap');
      await button(page, '確認').click();
      const picker = page.locator('app-map-picker'),
        map = picker.locator('.leaflet-container');
      await map.locator('.leaflet-draw-draw-rectangle').click();
      const box = await map.boundingBox(),
        x = box.x + box.width / 2,
        y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 50, y + 50, { steps: 6 });
      await page.mouse.up();
      await button(picker, '預覽確認').click();
      const canvas = picker.locator('.preview-canvas');
      await canvas.waitFor({ state: 'visible' });
      await page.waitForTimeout(950);
      const [w, h, cw, ch] = await canvas.evaluate((c) => [c.width, c.height, c.clientWidth, c.clientHeight]);
      record(
        'F82',
        '首次顯示預覽一秒後，繪圖長寬比與顯示長寬比相符',
        '相差小於 2%',
        [w, h, cw, ch],
        w > 0 && h > 0 && Math.abs(((w / h) * ch) / cw - 1) < 0.02,
      );
      record(
        'F28',
        '本機 2D 與 3D 預覽有圖磚請求且公用 OSM 圖磚請求為 0',
        '本地 > 0，公用 0',
        { tiles, external },
        tiles > 0 && external === 0,
      );
    });
    await run('F102', async ({ page, settings, requests }) => {
      const station = {
        id: 19,
        position: { xM: 11, yM: 10, heightM: 3 },
        protocol: '5G',
        params: { band: 'n78' },
        txPower: 24,
        antenna: [{ id: 1, modelId: 1, position: { xM: 11, yM: 10, heightM: 4 } }],
      };
      gisHistory(settings, {
        bsList: { defaultBs: [station] },
        zValue: '[1.05]',
      });
      settings.progressStatus = 500;
      await page.goto(origin + '/project/new');
      await openGis(page);
      await page.evaluate(async () => window.__editScene.onStartCompute());
      await page.locator('.loading-error').waitFor();
      if (!requests.some((r) => r.endpoint.startsWith('/api/progress/'))) throw Error('did not reach poll');
      const title = await page.locator('.loading-overlay .loading-title').innerText();
      record(
        'F102',
        '模擬進度 500 後失敗視窗的標題應離開進行中',
        '失敗標題',
        title,
        !title.includes('運算中') && title.includes('失敗'),
      );
    });
    await run('F103', async ({ page, settings, requests }) => {
      const station = {
        id: 19,
        position: { xM: 11, yM: 10, heightM: 3 },
        protocol: '5G',
        params: { band: 'n78' },
        txPower: 24,
        antenna: [{ id: 1, modelId: 1, position: { xM: 11, yM: 10, heightM: 4 } }],
      };
      gisHistory(settings, {
        bsList: { defaultBs: [station] },
        zValue: '[1.05]',
      });
      let hits = 0;
      page.on('request', (r) => {
        if (r.method() === 'GET' && new URL(r.url()).pathname.startsWith('/api/getRis/')) hits++;
      });
      await page.goto(origin + '/project/new');
      await openGis(page);
      const before = hits;
      await page.evaluate(async () => window.__editScene.onStartCompute());
      const save = button(page.locator('app-banner'), '儲存結果');
      await save.waitFor();
      await page.waitForTimeout(600);
      if (!requests.some((r) => r.endpoint.startsWith('/api/completeCalcResult/')))
        throw Error('did not obtain result');
      record('F103', 'RIS 授權關閉，進入結果畫面後新增的 getRis 請求數', 0, hits - before, hits === before);
      settings.storeResultStatus = 404;
      await save.click();
      await button(
        page.locator('.planner-modal-card').filter({ hasText: '是否儲存運算結果？' }),
        '確定',
      ).click();
      await page.locator('.type-error').waitFor();
      const message = await page.locator('.type-error').innerText();
      if (!requests.some((r) => r.endpoint === '/api/storeResult')) throw Error('did not reach storeResult');
      record(
        'F108',
        '儲存結果回 404 後須說明重新運算',
        '提示重算',
        message.replace(/\s+/g, ' '),
        /重新運算|重新計算|重算/.test(message),
      );
      for (const [body, expected] of [
        ['internal error', '服務內部錯誤'],
        ['pathLoss stored but rayTracing not stored', '重試本輪儲存'],
      ]) {
        await button(page.locator('.type-error'), '確定').click();
        await page.locator('.type-error').waitFor({ state: 'hidden' });
        settings.storeResultStatus = 500;
        settings.storeResultMessage = body;
        await save.click();
        await button(
          page.locator('.planner-modal-card').filter({ hasText: '是否儲存運算結果？' }),
          '確定',
        ).click();
        const actual = await page.locator('.type-error').innerText();
        if (!actual.includes(expected)) throw Error('F108 missing recovery message ' + expected);
      }
    });
    await run('F11', async ({ page, settings }) => {
      gisHistory(settings);
      let user = 'A',
        reads = 0;
      await page.route('**/api/getObstacle/**', (route) => {
        if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
        reads++;
        return route.fulfill({
          headers,
          json: [
            {
              id: user === 'A' ? 101 : 102,
              name: 'Material ' + user,
              property: 'customized',
              decayCoefficient: 6,
            },
          ],
        });
      });
      await page.route('**/api/login', (route) =>
        route.fulfill({
          headers,
          json: {
            sessionId: 'fixture-B',
            license: { enable_add_delete: 1, enable_cellular: 1 },
          },
        }),
      );
      await page.goto(origin + '/project/new');
      await openGis(page);
      const material = () =>
        page.evaluate(async () => {
          const c = window.__editScene;
          return await new Promise((resolve, reject) =>
            c.obstacleMasterService.getObstacles().subscribe({
              next: (rows) => resolve(rows[0]?.name),
              error: reject,
            }),
          );
        });
      const before = await material(),
        initial = reads;
      await page.locator('button:has(.topbar-icon--logout)').click();
      await button(page.locator('app-confirm-dialog'), '登出').click();
      await page.locator('input[name=userId]').waitFor();
      user = 'B';
      settings.storedResult.metadata.sessionId = 'fixture-B';
      await page.locator('input[name=userId]').fill('testB');
      await page.locator('input[name=key]').fill('fixture');
      await page.locator('button[type=submit]').click();
      await openGis(page);
      const after = await material(),
        account = await page.evaluate(() => window.__editScene.auth.getUserId() === 'testB');
      if (!account || before !== 'Material A') throw Error('fixture account switch incomplete');
      record(
        'F11',
        '同一分頁 A 登出後以測試 B 登入，再次開啟 GIS，讀取編輯器材質服務',
        'B 有新請求且讀到 Material B',
        { before, after, secondReads: reads - initial },
        after === 'Material B' && reads > initial,
      );
    });
  } finally {
    await browser.close();
    stopEditorServer();
  }
  fs.writeFileSync(path.join(output, 'extra-browser.json'), JSON.stringify(results, null, 2));
  process.exitCode = results.some((r) => r.status === 'ERROR')
    ? 2
    : results.some((r) => r.status === 'FAIL')
      ? 1
      : 0;
})().catch((e) => {
  stopEditorServer();
  console.error(e);
  process.exitCode = 2;
});
