const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { openEditor, startEditorServer, stopEditorServer, tile } = require('./verify-gis-task-workflow-browser.cjs');

const protocols = { '5G': '5G', WiFi: 'Wi-Fi', '5G+WiFi': '5G + Wi-Fi' };
const measuredEndpoints = new Set(['storeTask', 'simulation', 'progress', 'completeCalcResult', 'getHeatmap', 'storeResult', 'historyDetail']);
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

async function verifyBackend({ apiOrigin, network = '5G', headless = false, signIn, onTrace, timeout = 360_000 }) {
  const upstream = parseOrigin(apiOrigin);
  assert.ok(Object.hasOwn(protocols, network), 'Use 5G, WiFi, or 5G+WiFi');
  const origin = await startEditorServer();
  const projectName = `GISQA${network === '5G+WiFi' ? 'Dual' : network}${Date.now().toString(36)}`;
  let browser;
  let deadline;
  let loginStatus;
  let result;
  const calls = [];
  try {
    browser = await chromium.launch({ headless, executablePath: process.env.CHROME_EXECUTABLE || undefined,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await installGisEditorAccess(page);
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    await page.route('**/*', async route => {
      const request = route.request();
      const { origin: requestOrigin, pathname, search, hostname } = new URL(request.url());
      if (requestOrigin === origin && !pathname.startsWith('/api/')) return route.continue();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (hostname === 'tile.openstreetmap.org') return route.fulfill({ headers, contentType: 'image/png', body: tile });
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

    await page.goto(origin + '/login');
    if (signIn) await signIn(page);
    else console.log(`Sign into the authorized test backend in Chrome. The check will create ${projectName}.`);
    await page.waitForURL(origin + '/project/new', { timeout });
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
          settings: { heatmapGrid: '2x2', cutHeights: ['1.05', '', ''] },
        });
        await Promise.all([acceptedCreation, openedEditor]);
        return page.evaluate(async networkType => {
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
          await editor.executeStoreTask('update');
          await editor.onStartCompute();
          if (editor.computeLoadingError) throw new Error('The editor could not complete the backend simulation');
          const heatmaps = [];
          for (const protocol of networkType === '5G+WiFi' ? ['5G', 'Wi-Fi'] : [networkType === 'WiFi' ? 'Wi-Fi' : '5G']) {
            editor.onResultProtocolChange(protocol);
            await editor.resultScene.whenIdle();
            const matrix = editor.heatmapPresentation.hoverZ;
            if (editor.resultProtocol !== protocol || !editor.heatmapPlane?.isEnabled() || !matrix?.length) continue;
            const finiteCells = matrix.reduce((total, row) => total + row.filter(Number.isFinite).length, 0);
            if (finiteCells) heatmaps.push({ protocol, rows: matrix.length, columns: matrix[0].length, finiteCells });
          }
          const heatmapRendered = heatmaps.length === (networkType === '5G+WiFi' ? 2 : 1);
          if (heatmapRendered) {
            await editor.storeCurrentResult();
            const task = editor.displayedResultTask;
            editor.onBackToEditMode();
            await new Promise(resolve => requestAnimationFrame(resolve));
            await editor.onOpenStoredResult();
            if (editor.displayedResultTask?.taskId !== task.taskId || !editor.heatmapPlane?.isEnabled()) {
              throw new Error('The editor could not reopen the saved simulation result');
            }
          }
          return { project: editor.storedTaskId, run: editor.displayedResultTask?.taskId, heatmapRendered,
            progress: editor.computeProgressPercent, heatmaps };
        }, network);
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
    const copy = check('storeTask', 'storeAsCopy');
    const simulation = check('simulation');
    const complete = check('completeCalcResult');
    check('getHeatmap');
    assert.ok(result.project && result.project === taskId(create.reply) && update.request.taskId === result.project,
      'Create and update must use the editor project ID');
    assert.ok(taskId(copy.reply) && taskId(copy.reply) !== result.project && simulation.request.taskId === taskId(copy.reply),
      'Simulation must use the saved copy ID');
    assert.ok(result.run && result.run === taskId(simulation.reply) && result.run === taskId(complete.reply),
      'The result and editor must use the simulation response ID');
    const sessionId = copy.request.sessionId;
    assert.ok(sessionId && sessionId === simulation.request.sessionId, 'Copy and simulation must use the same test session');
    assert.ok(calls.filter(call => ['progress', 'completeCalcResult', 'getHeatmap', 'historyDetail'].includes(call.endpoint))
      .every(call => decodeURIComponent(call.requestedTask) === result.run && decodeURIComponent(call.requestedSession) === sessionId),
    'Progress and results must query the simulation ID and session');
    check('progress');
    assert.ok(result.progress === 100 && complete.reply.output && result.heatmapRendered,
      'The accepted result must finish and render a heatmap');
    assert.ok(check('storeResult').request.taskId === result.run, 'Saved result must use the simulation ID');
    const stored = check('historyDetail');
    assert.ok(taskId(stored.reply) === result.run && Number(resultFlag(stored.reply)) === 1 && stored.reply.output,
      'History must contain the saved result under the simulation ID');
    assert.ok(copy.request.map.protocol === protocols[network], 'The saved copy must carry the selected protocol');
    for (const field of ['gpsBounds', 'protocol', 'coordinateType']) {
      assert.ok(JSON.stringify(copy.request.map[field]) === JSON.stringify(simulation.request.map[field]), `Copy and simulation ${field} differ`);
    }
    assert.ok(JSON.stringify(copy.request.solverConfig) === JSON.stringify(simulation.request.solverConfig), 'Copy and simulation solver settings differ');
    assert.ok(errors.length === 0, `The editor reported ${errors.length} unhandled browser errors`);
    return { network, projectName, projectTaskId: result.project, copyTaskId: taskId(copy.reply), runTaskId: result.run,
      heatmapRendered: true, heatmaps: result.heatmaps, progress: result.progress, endpoints: [...new Set(calls.map(call => call.endpoint))] };
  } finally {
    clearTimeout(deadline);
    try { await browser?.close(); } finally {
      stopEditorServer();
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

module.exports = { verifyBackend };
if (require.main === module) {
  verifyBackend({ apiOrigin: process.env.GIS_ACCEPTANCE_API_ORIGIN, network: process.argv[2] })
    .then(result => console.log(JSON.stringify(result)))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
