// Seed only a newly created local draft, then use the editor's actual history and save actions.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const {
  openEditor,
  placeBaseStation,
  startEditorServer,
  stopEditorServer,
  tile,
} = require('./verify-gis-task-workflow-browser.cjs');

function seedSettings(body) {
  Object.assign(body.field.threshold, { rsrp: -105, sinr: 0 });
  body.solverConfig = { maxDepth: 0, reflection: false, refraction: false, diffraction: false };
  body.map.resolution = 0.5;
  const other = structuredClone(body.ueList[0]);
  other.id = 2;
  delete other.floorId;
  other.position.longitude += 0.00012;
  body.ueList.push(other);
}

function seedGeometry(body) {
  const point = (x, y) => ({ latitude: 24.7737 + y * 0.0001, longitude: 121.044 + x * 0.0001 });
  const center = point(4, 5);
  const common = { rotateAngle: 0, verticesRotated: true };
  const shape = {
    ...common,
    id: 0,
    vertices: [point(0, 0), point(2, 0), point(2, 2), point(0, 2)],
    rotateCenter: point(1, 1),
    radius: 0,
  };
  body.field.regionalDivision = [{ regionId: 1, floorId: 1, shape, pathLossModel: { id: -1 } }];
  body.field.subfieldList = [
    {
      subfieldId: 1,
      floorId: 1,
      shape: { ...common, id: 2, vertices: [center], radius: 10, rotateCenter: center },
    },
  ];
  body.obstacleList = [
    {
      floorId: 1,
      position: { ...point(3, 2), heightM: 0 },
      obstLength: 12,
      obstWidth: 8,
      obstHeight: 3,
      angle: 30,
      materialId: 2,
      shape: 3,
      color: '#cccccc',
    },
  ];
}

function seedRadio(body) {
  const station = body.bsList.defaultBs[0];
  const { dl, ul } = station.params.duplex.tddParam;
  Object.assign(dl, { frequency: 3600, bandwidth: 50, scs: 30, frameRatio: 60 });
  Object.assign(ul, { frequency: 3550, bandwidth: 20, scs: 60, frameRatio: 40, mimo: 3 });
  const first = station.antenna[0];
  Object.assign(first, { dlFrequency: 3600, ulFrequency: 3550, gain: 2 });
  const other = structuredClone(first);
  other.id = first.id + 1;
  other.gain = 0;
  other.position.longitude += 0.00001;
  if (process.env.GIS_TEST_ANTENNA_ID) {
    const custom = Number(process.env.GIS_TEST_ANTENNA_ID);
    assert(Number.isSafeInteger(custom) && custom > 0, 'Invalid test antenna id');
    first.modelId = custom;
  }
  station.antenna.push(other);
}

function seedAp(body) {
  const ap = body.apList.defaultAp[0];
  ap.params.guardInterval = 0;
  ap.antenna = [3, 8].map((id, index) => ({
    ...ap.antenna[0],
    id,
    modelId: 3 + index,
    gain: index + 2,
    position: { ...ap.position, longitude: ap.position.longitude + index * 0.00001 },
    angle: { thetaDeg: 21, phiDeg: 328, fixed: true },
  }));
}

async function stationAction(page, action) {
  await page.evaluate((action) => {
    const editor = window.__editScene;
    const row = editor.fieldDomainStore.snapshot.existingBs[0];
    editor.clearCurrentSelection();
    editor.onFieldCardSelect({ kind: row.category, sectionId: 'existingBs', rowId: row.id });
    const target = editor.sceneObjectRegistry.get(row.id);
    editor.selectionVisuals.selectedMesh = target.rootMesh ?? target.ownerNode;
    editor.onMenuAction(action);
    editor.cdr.detectChanges();
  }, action);
  if (action === 'bsParams') {
    const dialog = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
    await dialog.getByRole('button', { name: '確定', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
}
function verifyAntennas(seed, input, count) {
  const models = (bs) => bs.antenna.map((a) => [a.modelId, a.gain]);
  const stations = input.bsList.defaultBs;
  assert.equal(stations.length, count, 'F87 station count');
  const expected = models(seed.bsList.defaultBs[0]);
  assert.equal(expected.length, 2, 'F87 two source antennas');
  for (const station of stations)
    assert.deepEqual(models(station), expected, 'F87 antenna model or gain lost');
}

function verifyDraft(kind, seed, input) {
  if (kind === 'settings') {
    const { rsrp, sinr } = input.field.threshold;
    assert.deepEqual([rsrp, sinr], [-105, 0], 'F84 thresholds');
    for (const [key, value] of Object.entries(seed.solverConfig))
      assert.equal(input.solverConfig[key], value, 'F85 ' + key);
    assert.equal(input.map.resolution, 0.5, 'F96 grid size');
    assert.equal(input.ueList.length, 2);
    assert.equal(input.ueList.find((u) => u.id === seed.ueList[0].id)?.floorId, 1);
    const other = input.ueList.find((u) => u.id === 2);
    assert(other && other.floorId == null, 'F97 floorless UE');
  } else if (kind === 'geometry') {
    assert.equal(input.field.regionalDivision[0].pathLossModel.id, -1, 'F93 inheritance');
    const o = input.obstacleList[0];
    assert.deepEqual(
      [o.shape, o.obstLength, o.obstWidth, o.obstHeight, o.angle],
      [3, 12, 8, 3, 30],
      'F94 trapezoid',
    );
    const circle = input.field.subfieldList[0].shape;
    assert.deepEqual([circle.id, circle.radius, circle.vertices.length], [2, 10, 1], 'F95 circle');
    for (const key of ['latitude', 'longitude']) {
      assert(
        Math.abs(circle.vertices[0][key] - seed.field.subfieldList[0].shape.vertices[0][key]) < 1e-6,
        'F95 center',
      );
    }
  } else if (kind === 'radio') {
    const { dl, ul } = input.bsList.defaultBs[0].params.duplex.tddParam;
    assert.deepEqual(
      [
        dl.frequency,
        dl.bandwidth,
        dl.scs,
        dl.frameRatio,
        ul.frequency,
        ul.bandwidth,
        ul.scs,
        ul.frameRatio,
        ul.mimo,
      ],
      [3600, 50, 30, 60, 3550, 20, 60, 40, 3],
      'F91/F92 independent uplink',
    );
  } else {
    const ap = input.apList.defaultAp[0];
    assert.deepEqual(
      [ap.params.band, ap.params.channel, ap.params.bandwidth, ap.params.guardInterval],
      ['5G', '36', 20, 0],
      'F86/F92 AP settings',
    );
    assert.deepEqual(
      ap.antenna.map((a) => [a.id, a.modelId, a.gain, a.angle.thetaDeg, a.angle.phiDeg, a.angle.fixed]),
      [
        [3, 3, 2, 21, 328, true],
        [8, 4, 3, 21, 328, true],
      ],
      'F04 AP antennas',
    );
    for (const [i, a] of ap.antenna.entries()) {
      // Longitude degrees at the fixture latitude correspond to about 101 km.
      const dx = (a.position.longitude - seed.apList.defaultAp[0].antenna[i].position.longitude) * 101000;
      assert(Math.abs(dx - 1) < 0.04, 'F04 antenna moved by a different distance');
    }
  }
}

async function withEditor({ apiOrigin, signIn }, run) {
  const origin = await startEditorServer();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_EXECUTABLE || undefined,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage();
    await installGisEditorAccess(page);
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/tile/')) return route.fulfill({ contentType: 'image/png', body: tile });
      if (url.pathname === '/api/interpreter') return route.fulfill({ json: { elements: [] } });
      if (!url.pathname.startsWith('/api/')) return route.continue();
      const response = await route.fetch({ url: apiOrigin + url.pathname + url.search, maxRedirects: 0 });
      await route.fulfill({ response });
    });
    await page.goto(origin + '/login');
    await signIn(page);
    await page.waitForURL(origin + '/project/new');
    await run(page, origin);
  } finally {
    try {
      await browser?.close();
    } finally {
      stopEditorServer();
    }
  }
}

async function checkHistory(options) {
  const { apiOrigin } = options;
  return withEditor(options, async (page, origin) => {
    const save = async () => {
      const received = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/storeTask');
      await page.evaluate(() => window.__editScene.executeStoreTask('update'));
      const reply = await received;
      assert(reply.ok(), 'Draft update rejected');
      return reply.request().postDataJSON();
    };
    const reopen = async (task) => {
      await page.goto(origin + '/project/new');
      await page.locator('app-new-project').waitFor();
      const received = page.waitForResponse((r) =>
        new URL(r.url()).pathname.startsWith('/api/historyDetail/'),
      );
      await page.evaluate(
        (t) => window.ng.getComponent(document.querySelector('app-new-project')).onEditHistoryTask(t),
        task,
      );
      await page.waitForFunction((id) => {
        const editor = window.__editScene;
        return editor?.storedTaskId === id && editor.floorMesh && !editor.loading && !editor.loadingError;
      }, task.taskId);
      const detail = await (await received).json();
      assert.equal(detail.metadata.taskId, task.taskId);
      assert.equal(detail.metadata.taskName, task.taskName, 'Reopened name differs');
      return detail.input;
    };
    for (const [kind, seed] of Object.entries({
      settings: seedSettings,
      geometry: seedGeometry,
      radio: seedRadio,
      ap: seedAp,
    })) {
      const taskName = 'GISQA' + kind + Date.now().toString(36);
      const created = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/storeTask' && r.request().postDataJSON()?.action === 'create',
      );
      await openEditor(page, origin, kind === 'ap' ? 'WiFi' : '5G', taskName, '', {
        bbox: { south: 24.7735, west: 121.0438, north: 24.7745, east: 121.0449 },
        settings: { heatmapGrid: '2x2', cutHeights: ['1.05', '', ''] },
      });
      const { taskId } = await (await created).json();
      await placeBaseStation(page);
      if (kind === 'settings')
        await page.evaluate(async () => {
          const editor = window.__editScene;
          await editor.sceneRuntime.models.ensure('terminal');
          editor.spawnTerminalAt(window.__gisTestCoordinates.worldPoint([50, 66, 1.05]), 'ground');
        });
      const draft = await save();
      assert(
        taskId && taskId === draft.taskId && taskName === draft.taskName && draft.action === 'update',
        'Expected a new QA draft',
      );
      seed(draft);
      const seeded = await page.request.post(apiOrigin + '/api/storeTask', { data: draft, maxRedirects: 0 });
      assert(seeded.ok() && (await seeded.json()).taskId === taskId, kind + ' fixture rejected');
      const task = { taskId, taskName };
      await reopen(task);
      if (kind === 'radio' || kind === 'ap') await stationAction(page, 'bsParams');
      if (kind === 'radio') {
        const confirmed = await save();
        verifyDraft(kind, draft, confirmed);
        verifyAntennas(draft, confirmed, 1);
        await stationAction(page, 'duplicate');
      }
      if (kind === 'ap')
        await page.evaluate(() => {
          const editor = window.__editScene,
            store = editor.fieldDomainStore;
          const row = store.snapshot.existingBs[0];
          store.updateExistingBs(row.id, { x: row.x + 1 });
        });
      for (const input of [await save(), await reopen(task)]) {
        verifyDraft(kind, draft, input);
        if (kind === 'radio') verifyAntennas(draft, input, 2);
      }
      if (kind === 'settings') {
        const newName = taskName + 'B';
        const sameId = await page.evaluate(
          (name) => window.__editScene.executeStoreTask('rename', name),
          newName,
        );
        assert.equal(sameId, taskId, 'F41 rename must retain draft ID');
        const reloaded = await reopen({ taskId, taskName: newName });
        verifyDraft(kind, draft, reloaded);
        console.log(JSON.stringify({ check: 'F41', sameId: true, newName: true }));
      }
      console.log(JSON.stringify({ check: 'history', kind, matched: true }));
    }
  });
}

// Both accounts must be dedicated fixtures on the same disposable instance.
async function checkSessions(options) {
  const { apiOrigin, signIn, secondUser, secondKey } = options;
  return withEditor(options, async (page, origin) => {
    const name = 'GISQA' + Date.now().toString(36);
    const current = () => page.evaluate(() => window.__sonSession);
    const first = await current();
    assert(first, 'Expected the first test session');
    const added = await page.request.post(apiOrigin + '/api/addObstacle/' + encodeURIComponent(first), {
      data: { name, decayCoefficient: 6 },
      maxRedirects: 0,
    });
    assert(added.ok(), 'Material setup was rejected');
    const material = () =>
      page.evaluate(
        (target) =>
          new Promise((resolve, reject) => {
            window.__editScene.obstacleMasterService.getObstacles().subscribe({
              next: (rows) => resolve({ count: rows.length, found: rows.some((r) => r.name === target) }),
              error: reject,
            });
          }),
        name,
      );
    await openEditor(page, origin, '5G', name + 'A');
    const previousId = await page.evaluate(() => window.__editScene.storedTaskId);
    assert((await material()).found, 'F11 missing test material');
    await page.evaluate(() => (window.__materialCheckActive = true));
    await page.locator('button:has(.topbar-icon--logout)').click();
    await page.locator('app-confirm-dialog').getByRole('button', { name: '登出' }).click();
    await page.waitForURL(origin + '/login');
    await signIn(page, secondUser, secondKey);
    await page.waitForURL(origin + '/project/new');
    const second = await current();
    assert(second && second !== first, 'Expected a distinct session');
    const getMaterials = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/getObstacle/' + second,
    );
    await openEditor(page, origin, '5G', name + 'B', previousId);
    const readBack = await material();
    assert((await getMaterials).ok() && readBack.count && !readBack.found, 'F11 material isolation');
    assert(
      await page.evaluate(
        (id) => window.__materialCheckActive && window.__editScene.auth.getUserId() === id,
        secondUser,
      ),
      'F11 expected same document',
    );
    console.log(JSON.stringify({ check: 'F11', sameDocument: true, refetched: true, isolated: true }));

    const invalidate = async (sessionId) => {
      const reply = await page.request.post(apiOrigin + '/api/logout', {
        data: { sessionId },
        maxRedirects: 0,
      });
      assert(reply.ok(), 'Could not end test session');
    };
    const expired = async () => {
      await page.waitForURL(origin + '/login');
      const message = page.locator('.login-panel .error');
      await message.waitFor();
      assert(/登入已逾時|登入已失效/.test(await message.innerText()), 'No expiry notice');
      assert(
        await page.evaluate(
          () =>
            !window.__sonSession &&
            ['son_auth_state', 'son_session', 'sessionId', 'session', '__sonSession'].every(
              (k) => !localStorage.getItem(k),
            ),
        ),
        'Session survived expiry',
      );
    };
    const activeTask = await page.evaluate(() => window.__editScene.storedTaskId);
    let leaked = false;
    const sessions = [first, second];
    page.on('console', (msg) => {
      if (sessions.some((id) => msg.text().includes(id))) leaked = true;
    });
    await invalidate(second);
    const rejected = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/storeTask');
    await page.evaluate(async () => {
      try {
        await window.__editScene.executeStoreTask('update');
      } catch {}
    });
    assert.equal((await rejected).status(), 401, 'F30 expected expired save');
    await expired();
    await signIn(page, secondUser, secondKey);
    await page.waitForURL(origin + '/editscene');
    await page.waitForFunction(
      (id) =>
        window.__editScene?.storedTaskId === id &&
        !window.__editScene.loading &&
        !window.__editScene.loadingError,
      activeTask,
    );
    const renewed = await current();
    assert(renewed && !sessions.includes(renewed), 'F30 expected a new session');
    sessions.push(renewed);
    console.log(JSON.stringify({ check: 'F30', expired: 401, cleared: true, sameProject: true }));
    await invalidate(renewed);
    const history = page.waitForResponse((r) => new URL(r.url()).pathname.startsWith('/api/history/'));
    await page.goto(origin + '/project/new');
    assert.equal((await history).status(), 401, 'F20 expected expired history');
    await expired();
    assert(!/無任何資料/.test(await page.locator('body').innerText()), 'F20 false empty state');
    assert(!leaked, 'F27 session in logged message');
    console.log(
      JSON.stringify({ check: 'F20/F27', expired: 401, emptyState: false, sessionInConsole: false }),
    );
  });
}

module.exports = { checkHistory, checkSessions, verifyDraft, verifyAntennas };
