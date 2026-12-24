const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { openEditor, startEditorServer, stopEditorServer, tile } = require('./verify-gis-task-workflow-browser.cjs');

const protocols = { '5G': '5G', WiFi: 'Wi-Fi', '5G+WiFi': '5G + Wi-Fi' };
const measuredEndpoints = new Set(['storeTask', 'simulation', 'calculate', 'progress', 'completeCalcResult', 'getHeatmap', 'storeResult', 'historyDetail']);
const goalLabels = { field: '以整體場域為主進行規劃', ue: '以行動終端為主進行規劃', subfield: '以觀測區域為主進行規劃' };
const taskId = body => String(body?.metadata?.taskId ?? body?.taskId ?? body?.taskid ?? '').trim();
const resultFlag = body => body?.metadata?.result ?? body?.result;

function parseOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Set GIS_ACCEPTANCE_API_ORIGIN to the authorized test backend origin'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('The test backend must be an HTTP(S) origin without credentials, a path, query, or fragment');
  }
  return url.origin;
}

function rejectionDetails({ status, reply, request }) {
  if (status < 400 || !reply) return undefined;
  const sessionId = request?.sessionId;
  const redact = value => {
    if (typeof value !== 'string') return undefined;
    return (sessionId ? value.replaceAll(sessionId, '[session]') : value).slice(0, 300);
  };
  const detail = reply.errors ?? reply.detail ?? reply.violations ?? reply.msg ?? reply.message;
  return Array.isArray(detail) ? detail.map(item => typeof item === 'string' ? { reason: redact(item) } : ({
    field: Array.isArray(item?.loc) ? item.loc.join('.') : item?.entity,
    reason: redact(item?.msg ?? item?.message),
    type: item?.type,
  })) : redact(detail);
}

async function openSession(headless) {
  const origin = await startEditorServer();
  let browser;
  try {
    browser = await chromium.launch({ headless, executablePath: process.env.CHROME_EXECUTABLE || undefined,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    return { origin, context, signedIn: false, close: async () => {
      try { await browser.close(); } finally { stopEditorServer(); }
    } };
  } catch (error) {
    try { await browser?.close(); } finally { stopEditorServer(); }
    throw error;
  }
}

async function verifyBackend({ apiOrigin, network = '5G', goal, headless = false, signIn, onTrace, database, wifiCase, timeout = 360_000 }, shared) {
  const upstream = parseOrigin(apiOrigin);
  assert.ok(Object.hasOwn(protocols, network), 'Use 5G, WiFi, or 5G+WiFi');
  if (goal) assert.ok(network === '5G' && Object.hasOwn(goalLabels, goal), 'Choose a 5G planning goal: field, ue, or subfield');
  const session = shared ?? await openSession(headless);
  const { origin } = session;
  const projectName = `GISQA${network === '5G+WiFi' ? 'Dual' : network}${goal ?? ''}${Date.now().toString(36)}`;
  let page;
  let deadline;
  let loginStatus;
  let result;
  const calls = [];
  try {
    page = await session.context.newPage();
    await installGisEditorAccess(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    await page.route('**/*', async route => {
      const request = route.request();
      const { origin: requestOrigin, pathname, search } = new URL(request.url());
      if (requestOrigin === origin && !pathname.startsWith('/api/') && !pathname.startsWith('/tile/')) return route.continue();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (pathname.startsWith('/tile/')) return route.fulfill({ headers, contentType: 'image/png', body: tile });
      if (pathname.endsWith('/interpreter')) return route.fulfill({ headers, json: { elements: [] } });
      if (!pathname.startsWith('/api/')) return route.abort();
      const [, , endpoint, first, second, third] = pathname.split('/');
      const [requestedTask, requestedSession] = endpoint === 'historyDetail' ? [second, third] : [first, second];
      const call = measuredEndpoints.has(endpoint) ? { endpoint, requestedTask, requestedSession, request: request.postDataJSON() } : null;
      if (call) calls.push(call);
      try {
        const reply = await route.fetch({ url: upstream + pathname + search, maxRedirects: 0, timeout: 20_000 });
        if (endpoint === 'login') loginStatus = reply.status();
        const body = await reply.body();
        if (call) {
          call.status = reply.status();
          try { call.reply = JSON.parse(body.toString()); } catch { call.reply = null; }
        }
        await route.fulfill({ status: reply.status(), contentType: reply.headers()['content-type'], headers, body });
      } catch {
        if (!page.isClosed()) await route.abort().catch(() => {});
      }
    });

    await page.goto(origin + (session.signedIn ? '/project/new' : '/login'));
    if (!session.signedIn) {
      if (signIn) await signIn(page);
      else console.log(`Sign into the authorized test backend in Chrome. The check will create ${projectName}.`);
    }
    await page.waitForURL(origin + '/project/new', { timeout });
    await page.locator('app-new-project').waitFor({ state: 'attached', timeout });
    session.signedIn = true;
    const allowed = await page.evaluate(networkType => {
      const { auth } = window.ng.getComponent(document.querySelector('app-new-project'));
      return auth.canAddDelete() && auth.canUseNetwork(networkType);
    }, network);
    assert.ok(allowed, 'The test account needs project creation and the selected protocol');

    result = await Promise.race([
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('GIS backend verification timed out')), timeout); }),
      (async () => {
        const acceptedCreation = page.waitForResponse(response => new URL(response.url()).pathname === '/api/storeTask'
          && response.request().postDataJSON()?.action === 'create').then(response => {
          if (!response.ok()) throw new Error(`Project creation returned HTTP ${response.status()}`);
        });
        const openedEditor = openEditor(page, origin, network, projectName, '', {
          bbox: { south: 24.7735, west: 121.0438, north: 24.7745, east: 121.0449 },
          settings: { ...(wifiCase && { wifiBand: wifiCase.band }), heatmapGrid: '2x2', cutHeights: ['1.05', '', ''] },
        });
        await Promise.all([acceptedCreation, openedEditor]);
        await page.evaluate(async networkType => {
          const editor = window.__editScene;
          const point = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 2]);
          if (networkType.includes('5G')) editor.spawnStandardAntennaProceduralAt(point(32, 50), 'ground', true);
          if (networkType.includes('WiFi')) {
            await editor.sceneRuntime.models.ensure('das');
            editor.spawnDasAntennaAt(point(60, 45), 'ground');
          }
          await editor.sceneRuntime.models.ensure('terminal');
          editor.spawnTerminalAt(window.__gisTestCoordinates.worldPoint([50, 66, 1.05]), 'ground');
          if (!editor.fieldDomainStore.snapshot.ueList.length) throw new Error('The test terminal could not be placed');
        }, network);
        if (wifiCase) {
          await page.evaluate(() => {
            const editor = window.__editScene;
            editor.openExistingBsSettings(editor.fieldDomainStore.snapshot.existingBs[0]);
          });
          const modal = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
          const field = key => modal.locator('select[formcontrolname="' + key + '"]');
          await field('wifiBandwidth').selectOption({ label: String(wifiCase.width) });
          const channels = (await field('wifiChannel').locator('option:enabled').allTextContents()).map(v => v.trim());
          assert(channels.includes(wifiCase.channel) && !channels.includes('36'), 'F01 invalid channel choices');
          await field('wifiChannel').selectOption({ label: wifiCase.channel });
          await modal.getByRole('button', { name: '確定', exact: true }).click();
          await modal.waitFor({ state: 'hidden' });
        }
        if (goal) {
          await page.evaluate(() => {
            const editor = window.__editScene;
            const station = editor.fieldDomainStore.snapshot.existingBs[0];
            editor.fieldDomainStore.updateExistingBs(station.id, { placementConfig: {
              ...station.placementConfig, angle: { theta: 12, phi: 23, fixed: true },
            } });
            editor.handleRightPanelChange('task');
          });
          const panel = page.locator('app-edit-task-panel');
          await panel.getByText(goalLabels[goal], { exact: true }).click();
          if (goal === 'ue') {
            await panel.locator('label').filter({ hasText: '強化行動終端延遲表現' }).getByRole('checkbox').check();
            await panel.getByRole('button', { name: '基站參數設定' }).click();
            await panel.getByText('FDD', { exact: true }).click();
          } else if (goal === 'subfield') {
            await page.evaluate(() => {
              const editor = window.__editScene;
              const area = editor.fieldDomainStore.restoreGisObservationArea({ x: 20, y: 20, z: 0, meshId: 805 }, {
                vertices: [[15, 15], [25, 15], [25, 25], [15, 25]], rotateCenter: [20, 20], rotateAngle: 0, radius: 0,
              }, 17);
              const panel = window.ng.getComponent(document.querySelector('app-edit-task-panel'));
              panel.observeAreaPlans = { [area.id]: [{ goal: 'strength', op: '>=', value: -90 }] };
              panel.onPlanningFieldChanged();
            });
          }
          await page.locator('app-right-sidebar .rs-icon-btn.active').click();
        }
        const computation = page.evaluate(async networkType => {
          const editor = window.__editScene;
          await editor.executeStoreTask('update');
          await editor.onStartCompute();
          if (editor.computeLoadingError) throw new Error('The editor could not complete the backend computation: ' + editor.computeLoadingErrorMessage);
          const heatmaps = [];
          const snapshots = new Map();
          for (const protocol of networkType === '5G+WiFi' ? ['5G', 'Wi-Fi'] : [networkType === 'WiFi' ? 'Wi-Fi' : '5G']) {
            editor.onResultProtocolChange(protocol);
            await editor.resultScene.whenIdle();
            const matrix = editor.heatmapPresentation.hoverZ;
            if (editor.resultProtocol !== protocol || !editor.heatmapPlane?.isEnabled() || !matrix?.length) continue;
            const finiteCells = matrix.reduce((total, row) => total + row.filter(Number.isFinite).length, 0);
            if (finiteCells) {
              heatmaps.push({ protocol, rows: matrix.length, columns: matrix[0].length, finiteCells });
              snapshots.set(protocol, matrix.map(row => row.slice()));
            }
          }
          const heatmapRendered = heatmaps.length === (networkType === '5G+WiFi' ? 2 : 1);
          if (heatmapRendered) {
            await editor.storeCurrentResult();
            const task = editor.displayedResultTask;
            editor.onBackToEditMode();
            await new Promise(resolve => requestAnimationFrame(resolve));
            await editor.onOpenStoredResult();
            await editor.resultScene.whenIdle();
            if (editor.displayedResultTask?.taskId !== task.taskId) {
              throw new Error('The editor reopened a different task');
            }
            for (const [protocol, before] of snapshots) {
              editor.onResultProtocolChange(protocol);
              await editor.resultScene.whenIdle();
              const after = editor.heatmapPresentation.hoverZ;
              if (editor.resultProtocol !== protocol || !editor.heatmapPlane?.isEnabled() ||
                  after?.length !== before.length || before.some((row, y) =>
                    row.length !== after[y]?.length || row.some((cell, x) => cell !== after[y][x]))) {
                throw new Error(protocol + ' heatmap changed after reopening');
              }
            }
          }
          return { project: editor.storedTaskId, run: editor.displayedResultTask?.taskId, heatmapRendered,
            progress: editor.computeProgressPercent, heatmaps };
        }, network);
        if (goal === 'field') {
          const prompt = page.locator('.planner-modal-card.type-question').filter({hasText: '不會新增設備'});
          await Promise.race([computation, prompt.getByRole('button', {name:'確定',exact:true}).click()]);
        }
        return computation;
      })(),
    ]);

    const check = (endpoint, action) => {
      const call = calls.find(entry => entry.endpoint === endpoint && (!action || entry.request?.action === action));
      const label = action ? `${endpoint} ${action}` : endpoint;
      assert.ok(call && call.status >= 200 && call.status < 300 && call.reply, `${label} did not return successful JSON`);
      return call;
    };
    const create = check('storeTask', 'create');
    const update = check('storeTask', 'update');
    const saves = calls.filter(call => call.endpoint === 'storeTask');
    assert.deepEqual(saves.map(call => call.request?.action), ['create', 'update', 'update']);
    const draft = saves.at(-1);
    assert.ok(draft.status >= 200 && draft.status < 300, 'Pre-compute update must succeed');
    const simulation = check(goal ? 'calculate' : 'simulation');
    if (goal) {
      assert.deepEqual(Object.keys(simulation.request.algorithm.evaluationFunc), [goal], 'Submitted planning objective');
      assert.ok(!calls.some(entry => entry.endpoint === 'simulation'));
    }
    const complete = check('completeCalcResult');
    const firstMap = check('getHeatmap');
    assert.ok(result.project && result.project === taskId(create.reply) && update.request.taskId === result.project,
      'Create and update must use the editor project ID');
    assert.ok(draft.request.taskId === result.project && simulation.request.taskId === result.project,
      'An unsolved project must keep its ID through update and computation');
    assert.ok(result.run && result.run === taskId(simulation.reply) && result.run === taskId(complete.reply),
      'The result and editor must use the simulation response ID');
    const sessionId = draft.request.sessionId;
    assert.ok(sessionId && sessionId === simulation.request.sessionId, 'Update and simulation must use the same test session');
    assert.ok(calls.filter(call => ['progress', 'completeCalcResult', 'getHeatmap', 'historyDetail'].includes(call.endpoint))
      .every(call => decodeURIComponent(call.requestedTask) === result.run && decodeURIComponent(call.requestedSession) === sessionId),
    'Progress and results must query the simulation ID and session');
    check('progress');
    assert.ok(result.progress === 100 && complete.reply.output && result.heatmapRendered,
      'The accepted result must finish and render a heatmap');
    assert.ok(check('storeResult').request.taskId === result.run, 'Saved result must use the simulation ID');
    const stored = check('historyDetail');
    const savedAt = calls.indexOf(check('storeResult'));
    const reopenedMap = calls.slice(savedAt + 1).find(call => call.endpoint === 'getHeatmap');
    assert.ok(calls.indexOf(stored) > savedAt && calls.indexOf(firstMap) < savedAt &&
      reopenedMap?.status === 200 && reopenedMap.reply, 'Reopen must read history and heatmap again after saving');
    assert.ok(taskId(stored.reply) === result.run && Number(resultFlag(stored.reply)) === 1 && stored.reply.output,
      'History must contain the saved result under the simulation ID');
    if (goal) {
      const metrics = complete.reply.output.pathLoss?.['5G']?.evaluationResult?.[goal];
      assert.ok(metrics && Object.values(metrics).some(value => value != null), 'The requested goal must have a result');
      assert.deepEqual(stored.reply.output.pathLoss?.['5G']?.evaluationResult?.[goal], metrics, 'Reopened goal result');
      const input = simulation.request;
      assert.deepEqual(input.bsList.defaultBs[0].antenna[0].angle, { thetaDeg: 12, phiDeg: 23, fixed: true });
      assert.equal(input.algorithm.bs.setting.duplex.isFdd, goal === 'ue');
      if (input.field.ueScalingFactor != null) assert.ok([1, 0.8, 0.75, 0.4].includes(input.field.ueScalingFactor));
    }
    if (wifiCase) {
      // A stored assignment is a real channel. Reload the editor to check the user's selection.
      const savedAp = stored.reply.input.apList.defaultAp[0];
      if (wifiCase.channel === 'Auto-channel') {
        const chosen = stored.reply.output.pathLoss['Wi-Fi'].chosenApList.defaultAp.find(ap => ap.id === savedAp.id);
        assert(chosen?.params.isAutoChannel && chosen.params.channel === savedAp.params.channel &&
          chosen.params.channel !== 'Auto-channel', 'F01 missing automatic channel assignment');
      } else {
        assert.equal(savedAp.params.channel, wifiCase.channel);
      }
      await page.goto(origin + '/project/new');
      await page.locator('app-new-project').waitFor();
      await page.evaluate(task => window.ng.getComponent(document.querySelector('app-new-project')).onEditHistoryTask(task),
        { taskId: result.run, taskName: projectName });
      await page.waitForFunction(id => {
        const editor = window.__editScene;
        return editor?.storedTaskId === id && editor.floorMesh && !editor.loading && !editor.loadingError;
      }, result.run);
      const restored = await page.evaluate(() => window.__editScene.projectTasks.storePayload());
      for (const body of [draft.request, simulation.request, restored]) {
        const ap = body.apList.defaultAp[0].params;
        assert.deepEqual([ap.band, ap.bandwidth, ap.channel], [wifiCase.apiBand, wifiCase.width, wifiCase.channel],
          'F01 Wi-Fi selection changed across save, calculation or history');
      }
    }
    assert.ok(draft.request.map.protocol === protocols[network], 'The saved project must carry the selected protocol');
    for (const field of ['gpsBounds', 'protocol', 'coordinateSystem']) {
      assert.deepEqual(draft.request.map[field], simulation.request.map[field], `Update and simulation ${field} differ`);
    }
    assert.deepEqual(draft.request.solverConfig, simulation.request.solverConfig, 'Update and simulation solver settings differ');
    assert.ok(errors.length === 0, `The editor reported ${errors.length} unhandled browser errors`);
    const readback = database && await require('./check-gis-readback.cjs').checkReadback(database, {
      network, goal, projectName, project: result.project, run: result.run,
      before: firstMap.reply.pathLoss, after: reopenedMap.reply.pathLoss,
    });
    return { network, ...(goal && { goal }), ...(readback && { readback }), projectName, projectTaskId: result.project, draftTaskId: draft.request.taskId, runTaskId: result.run,
      heatmapRendered: true, heatmaps: result.heatmaps, progress: result.progress, endpoints: [...new Set(calls.map(call => call.endpoint))] };
  } finally {
    clearTimeout(deadline);
    try { await page?.close(); } finally {
      if (!shared) await session.close();
      onTrace?.({ network, projectName, loginStatus, result, requests: calls.map(call => ({
        endpoint: call.endpoint, action: call.request?.action, status: call.status,
        sentTaskId: call.request?.taskId ?? call.requestedTask,
        receivedTaskId: taskId(call.reply) || undefined,
        resultFlag: resultFlag(call.reply),
        rejection: rejectionDetails(call),
        progress: call.endpoint === 'progress' ? (call.reply?.pathLoss?.progress ?? call.reply?.progress) : undefined,
      })) });
    }
  }
}

async function verifyPlanningGoals(options, onResult) {
  parseOrigin(options.apiOrigin);
  const session = await openSession(options.headless ?? false);
  const results = [];
  try {
    for (const goal of Object.keys(goalLabels)) {
      const result = await verifyBackend({ ...options, goal }, session);
      results.push(result);
      onResult?.(result);
    }
    return results;
  } finally { await session.close(); }
}

module.exports = { verifyBackend, verifyPlanningGoals };
if (require.main === module) {
  const options = { apiOrigin: process.env.GIS_ACCEPTANCE_API_ORIGIN, network: process.argv[2] };
  const report = result => console.log(JSON.stringify(result));
  const check = process.argv[3] === 'planning' ? verifyPlanningGoals(options, report)
    : verifyBackend({ ...options, goal: process.argv[3] }).then(report);
  check.catch(error => { console.error(error.message); process.exitCode = 1; });
}
