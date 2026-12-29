const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const dist = path.resolve(__dirname, process.env.PLANNER_BROWSER_DIST || '../dist/digital-twin-ui');
const scriptSources = new Map();
function sourcesForScript(file) {
  if (!scriptSources.has(file)) {
    const map = JSON.parse(fs.readFileSync(path.join(dist, file + '.map'), 'utf8'));
    scriptSources.set(file, map.sources);
  }
  return scriptSources.get(file);
}
const tile = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpX8AAAAASUVORK5CYII=', 'base64');
const mediaTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg', '.glb': 'model/gltf-binary',
};
const server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const file = path.resolve(dist, '.' + url.pathname);
  if (file !== dist && !file.startsWith(dist + path.sep)) return response.writeHead(404).end();
  const actual = fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, 'index.html');
  response.setHeader('Content-Type', mediaTypes[path.extname(actual)] ?? 'application/octet-stream');
  fs.createReadStream(actual).pipe(response);
});

async function browserFixture(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await installGisEditorAccess(page);
  const requests = [], errors = [];
  const scripts = new Set();
  const settings = { protocol: '5G', savedResult: null, heatmap: null, createId: 'project-A', copyId: 'copy-C', jobId: 'job-D', percent: null, hold: null };
  page.on('pageerror', error => errors.push(error.message));
  const recordScript = response => {
    const request = response.request();
    if (request.resourceType() === 'script' && new URL(request.url()).origin === origin) {
      scripts.add(path.basename(new URL(request.url()).pathname));
    }
  };
  page.on('response', recordScript);
  await page.addInitScript(() => {
    window.hasColoredPng = async url => {
      if (!url?.startsWith('data:image/png;base64,')) return false;
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0, 256, 256);
      const { data } = ctx.getImageData(0, 0, 256, 256);
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b, a] = data.subarray(i, i + 4);
        if (a > 128 && Math.max(r, g, b) - Math.min(r, g, b) > 45) return true;
      }
      return false;
    };
  });
  const downloadedSources = () => [...scripts].flatMap(sourcesForScript);
  const assertEditorSkipsResultLibraries = () => {
    assert.equal(downloadedSources().some(source => /node_modules\/(?:plotly\.js(?:-dist-min)?|html2canvas|jspdf)\//.test(source)), false,
      'Opening the editor should not download Plotly or the PDF renderer');
  };
  const assertDownloadedPlotlyTraces = () => {
    const sources = downloadedSources();
    assert.ok(!sources.some(source => source.includes('/plotly.js-dist-min/')), 'full Plotly bundle was downloaded');
    const traces = sources.flatMap(source => source.match(/\/plotly\.js\/src\/traces\/([^/]+)\/index\.js$/)?.slice(1) ?? []);
    assert.deepEqual([...new Set(traces)].sort(), ['bar', 'heatmap', 'scatter'], 'downloaded Plotly traces');
  };
  page.on('console', async message => {
    if (message.type() === 'error') {
      if (message.text().startsWith('ERROR ')) errors.push(message.text());
      console.log('Browser error', ...(await Promise.all(message.args().map(arg => arg.jsonValue().catch(() => arg.toString())))));
    }
  });
  await page.addInitScript(() => localStorage.setItem('son_auth_state', JSON.stringify({
    userId: 'gis-test', sessionId: 'fixture',
    license: { enable_add_delete: 1, enable_cellular: 1, enable_wifi: 1, enable_multi: 1, enable_ray_tracing: 1 },
  })));
  await page.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const endpoint = url.pathname;
    if (url.origin === origin && !endpoint.startsWith('/api/') && !endpoint.startsWith('/tile/')) return route.continue();
    const headers = {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': '*',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (endpoint.startsWith('/tile/')) return route.fulfill({ contentType: 'image/png', headers, body: tile });
    const body = req.method() === 'POST' ? req.postDataJSON() : undefined;
    let json = {};
    if (endpoint.endsWith('/interpreter')) json = { elements: [] };
    if (endpoint.startsWith('/api/getAntenna/')) {
      if (settings.catalogReady) await settings.catalogReady;
      json = [{ antennaID: 21, antennaName: 'Fixture antenna', antennaType: 'omnidirectional', property: 'default' }];
    }
    if (endpoint.startsWith('/api/history/')) json = { history: [] };
    if (endpoint.startsWith('/api/historyDetail/')) {
      requests.push({ endpoint });
      json = settings.savedResult;
    }
    if (endpoint === '/api/storeTask') {
      const ids = { create: settings.createId, update: body.taskId, storeAsNew: 'project-B', storeAsCopy: settings.copyId };
      json = ids[body.action] ? { taskId: ids[body.action] } : {};
      requests.push({ endpoint, body });
    } else if (endpoint === '/api/simulation' || endpoint === '/api/calculate') {
      json = settings.jobId ? { taskid: settings.jobId } : {};
      requests.push({ endpoint, body });
    } else if (/^\/api\/(progress|completeCalcResult|getHeatmap)\//.test(endpoint)) {
      requests.push({ endpoint });
      if (endpoint.startsWith('/api/progress/')) {
        const hold = settings.hold;
        if (hold) await hold;
        json = settings.percent ?? { pathLoss: { progress: 100 }, rayTracing: null };
      }
      if (endpoint.startsWith('/api/completeCalcResult/')) {
        const [, , , taskId, sessionId] = endpoint.split('/');
        const input = requests.findLast(item => ['/api/simulation', '/api/calculate'].includes(item.endpoint))?.body;
        const data = makeResult(settings.protocol, input, taskId);
        if (settings.rayOutput) data.complete.output.rayTracing = settings.rayOutput;
        settings.savedResult = data.complete;
        settings.heatmap = data.heatmap;
        json = data.complete;
      }
    } else if (endpoint === '/api/storeResult') {
      requests.push({ endpoint, body });
      json = { msg: 'saved' };
    }
    if (endpoint.startsWith('/api/getHeatmap/')) {
      json = makeResult(settings.protocol, {}, settings.jobId).heatmap;
      if (settings.radioMap) json.rayTracing.radioMap = settings.radioMap;
      if (settings.omitUplink) delete json.pathLoss['5G'].ulThroughputMap;
    }
    try {
      await route.fulfill({ status: 200, headers, json });
    } catch (error) {
      if (!page.isClosed() && !String(error).includes('closed')) throw error;
    }
  });
  return { page, requests, settings, errors, assertEditorSkipsResultLibraries, assertDownloadedPlotlyTraces };
}

async function openEditor(page, origin, networkType, projectName = 'GIS Fixture', previousId = '') {
  if (!previousId) await page.goto(origin + '/project/new');
  await page.waitForSelector('app-new-project');
  await page.evaluate(({ networkType, projectName }) => {
    const editor = window.ng.getComponent(document.querySelector('app-new-project'));
    editor.draft.setProjectMeta({
      projectName, networkType, fieldMapSource: 'gis', band: 'n78', wifiBand: '5GHz',
      fieldSize: { length: 250, width: 250, height: 15 }, cutHeights: ['1.05', '3'],
    });
    editor.onCommittedFromPicker({
      provider: 'osm', zoom: 17, committedAtISO: new Date().toISOString(),
      bbox: { south: 24.7735, west: 121.0438, north: 24.7757, east: 121.0462 },
    });
  }, { networkType, projectName });
  await page.waitForFunction((previousId) => {
    const editor = window.__editScene;
    return document.querySelector('app-edit-scene') && editor?.floorMesh && !editor.loading && !editor.loadingError
      && editor.storedTaskId && editor.storedTaskId !== previousId;
  }, previousId, { timeout: 30000 });
}


function makeResult(protocol, input, taskId) {
  const grid = (base) => ({ '1': [[[base, null], [base + 1, base + 2]], [[base + 10, null], [base + 11, base + 12]]] });
  const block = (base) => ({
    sinrMap: grid(base), snrMap: grid(base), rsrpMap: grid(base - 100), rssiMap: grid(base - 100),
    dlThroughputMap: grid(base + 100), ulThroughputMap: grid(base + 50),
    ue: { sinr: [base], rsrp: [base - 100] },
  });
  const output = {};
  const maps = {};
  if (protocol.includes('5G')) {
    const plannedBs = [];
    if (input?.algorithm?.evaluationFunc) {
      const pool = input.bsList.candidateBs;
      plannedBs.push({
        id: 2, txPower: 31,
        antenna: pool.position.map(({ id: candidateId, installation, floorId, ...position }, index) => ({
          id: [4, 19][index], candidateId, modelId: pool.antenna.modelId, floorId, position,
        })),
      });
    }
    output['5G'] = {
      chosenBsList: { defaultBs: [], plannedBs },
      layeredModulationCount: [[1, 3]], layeredSignalLevelCount: [[3, 1]],
    };
    maps['5G'] = block(5);
  }
  if (protocol.includes('WiFi')) {
    output['Wi-Fi'] = {
      // The same legacy candidate pool must be hidden in a simulation and visible in a saved plan.
      chosenApList: { defaultAp: [], candidateAp: [{ position: [51, 65, 2], txPower: 17 }] },
      layeredModulationCount: [[3, 1]], layeredSignalLevelCount: [[1, 3]],
    };
    maps['Wi-Fi'] = block(20);
  }
  return {
    complete: {
      metadata: { taskId, sessionId: 'fixture', result: 1, taskName: 'GIS Fixture' },
      input: { ...input, zValue: '[1.05,3]', width: 2, height: 2, resolution: 1 },
      output: { pathLoss: output, rayTracing: { statusCode: '200',
        paths: { items: [{ points: [[20, 30, 2], [25, 40, 3]] }] },
      } },
    },
    heatmap: {
      pathLoss: maps,
      rayTracing: { radioMap: {
        sinr: { values: [[[45, null], [46, 47]], [[55, null], [56, 57]]], title: 'SINR', unit: 'dB' },
        rss: { values: [[[-65, null], [-64, -63]], [[-55, null], [-54, -53]]], title: 'RSS', unit: 'dBm' },
      } },
    },
  };
}

async function settle(page) {
  await page.evaluate(async () => {
    const c = window.__editScene;
    await c.resultScene.whenIdle();
    await new Promise(resolve => requestAnimationFrame(resolve));
  });
}

async function sampleCursor(page, x = 0, y = 0) {
  return page.evaluate(({ x, y }) => {
    const c = window.__editScene;
    const scene = c.scene;
    const pick = scene.pick;
    const plane = scene.getMeshByName('plotly_heatmap_plane');
    const point = c.heatmapPresentation.hoverMeta.min;
    scene.pick = (_x, _y, predicate) => predicate?.(plane) ? {
      hit: true, pickedMesh: plane, pickedPoint: point, getTextureCoordinates: () => ({ x, y }),
    } : null;
    try {
      scene.onPointerObservable.notifyObservers({ type: 4, event: { clientX: 32, clientY: 40 } }, 4);
      const { visible, value, unit, coverageStatus } = c.heatmapTooltip();
      const coordinates = coverageStatus ? { coordinates: c.heatmapTooltipCoordinates()?.value } : {};
      scene.getEngine().getRenderingCanvas().dispatchEvent(new MouseEvent('mouseleave'));
      return { visible, value, unit, coverageStatus, ...coordinates, hiddenOnLeave: !c.heatmapTooltip().visible };
    } finally {
      scene.pick = pick;
    }
  }, { x, y });
}

async function verifySidebar(page, protocol, planning) {
  const choices = protocol === '5G+WiFi' ? ['5G', 'Wi-Fi'] : [protocol === 'WiFi' ? 'Wi-Fi' : protocol];
  await page.evaluate(() => {
    const panel = window.ng.getComponent(document.querySelector('app-right-sidebar'));
    panel.activeResult.set('analysis');
    panel.onAnalysisItemClick('stats');
  });
  for (const choice of choices) {
    await page.evaluate(choice => {
      const panel = window.ng.getComponent(document.querySelector('app-right-sidebar'));
      panel.resultProtocolSignal.set(choice);
    }, choice);
    const percentages = choice === '5G' ? [25, 75] : [75, 25];
    await page.waitForFunction(expected => {
      const bar = document.getElementById('field_bar_chart');
      const cdf = document.getElementById('field_cdf_chart');
      return bar?.querySelector('.barlayer .point path') && cdf?.querySelector('.scatterlayer .js-line')
        && JSON.stringify(bar.data?.[0]?.y) === JSON.stringify(expected)
        && JSON.stringify(cdf.data?.[0]?.y) === JSON.stringify([expected[0], 100]);
    }, percentages);
    const snapshot = await page.evaluate(async choice => {
      const editor = window.__editScene;
      const panel = window.ng.getComponent(document.querySelector('app-right-sidebar'));
      panel.objectSourceMode.set('planned');
      const protocolSignal = panel.resultProtocolSignal;
      const previousProtocol = protocolSignal();
      const setProtocol = protocolSignal.set;
      const protocolChanges = [];
      protocolSignal.set = value => { protocolChanges.push(value); setProtocol(value); };
      const exporter = editor.reportExport;
      const exportReport = exporter.export;
      let reportBar;
      exporter.export = async report => {
        reportBar = report.snapshot.protocols.find(row => row.protocol === choice)?.statsFigures[0]?.data[0]?.y;
      };
      try {
        await editor.onDownloadReport();
        if (panel.resultProtocolSignal() !== previousProtocol) throw Error('Report changed the sidebar protocol');
        return {
          powers: panel.currentObjectCards().map(card => card.items.find(item => item.label === '功率')?.value),
          reportBar,
          protocolChanges,
        };
      } finally {
        protocolSignal.set = setProtocol;
        exporter.export = exportReport;
      }
    }, choice);
    assert.deepEqual(snapshot, {
      powers: planning ? [choice === '5G' ? '31 dBm' : '17 dBm'] : [],
      reportBar: percentages,
      protocolChanges: [],
    });
  }
  await page.evaluate(() => {
    const panel = window.ng.getComponent(document.querySelector('app-right-sidebar'));
    panel.activeResult.set(null);
  });
}

async function runCases(browser, origin) {
  for (const protocol of ['5G', 'WiFi', '5G+WiFi']) {
    // The current calculate endpoint accepts 5G. Wi-Fi plans can also be read from history.
    const planning = protocol === '5G';
    const { page, settings, requests, errors, assertEditorSkipsResultLibraries, assertDownloadedPlotlyTraces } = await browserFixture(browser, origin);
    settings.protocol = protocol;
    settings.omitUplink = protocol === '5G';
    let releaseCatalog;
    if (planning) settings.catalogReady = new Promise(resolve => { releaseCatalog = resolve; });
    try {
      await openEditor(page, origin, protocol);
      assertEditorSkipsResultLibraries();
      if (planning) {
        const taskButton = page.locator('app-right-sidebar').getByTitle('規劃目標', { exact: true });
        await taskButton.click();
        const panel = page.locator('app-edit-task-panel');
        await panel.waitFor();
        await page.waitForFunction(() => window.__editScene.planningGoalSnapshot?.tddConfig.antenna === '');
        assert.deepEqual(errors, [], 'opening the planning panel has no Angular runtime errors');
        releaseCatalog();
        await page.waitForFunction(() => window.__editScene.planningGoalSnapshot?.tddConfig.antenna === '21');
        assert.deepEqual(errors, [], 'loading the antenna catalog updates the open panel without Angular runtime errors');
        await panel.getByText('以整體場域為主進行規劃', { exact: true }).click();
        await panel.getByRole('button', { name: '基站參數設定' }).click();
        const power = panel.locator('.cfg-item').filter({ has: page.getByText('傳輸功率', { exact: true }) }).getByRole('spinbutton');
        await power.first().fill('10');
        await power.last().fill('31');
        const stationCount = panel.locator('.cfg-item').filter({ has: page.locator('input[name="bsCountMode"]') });
        await stationCount.getByRole('spinbutton').fill('1');
        await taskButton.click();
      }
      await page.evaluate(async protocol => {
        const c = window.__editScene;
        await c.sceneRuntime.models.ensure('terminal');
        c.spawnTerminalAt(window.__gisTestCoordinates.worldPoint([10, 15, 1]), 'ground');
        const station = window.__gisTestCoordinates.worldPoint([28, 42, 0]);
        if (protocol === 'WiFi') {
          await c.sceneRuntime.models.ensure('das');
          c.spawnDasAntennaAt(station, 'ground');
        } else {
          c.spawnStandardAntennaProceduralAt(station, 'ground');
        }
        for (const xy of [[23, 47], [51, 65]]) {
          c.spawnBaseStationPlaceableMarkerAt(window.__gisTestCoordinates.worldPoint([...xy, 2]), 'ground');
        }
      }, protocol);
      await page.getByRole('button', { name: planning ? '開始規劃' : '開始運算', exact: true }).click();
      await page.waitForFunction(() => {
        const editor = window.__editScene;
        if (editor.computeLoadingError) throw Error(editor.computeLoadingErrorMessage);
        return editor.resultService.viewMode() === 'result' && !editor.computeLoading;
      });
      const runs = requests.filter(r => ['/api/calculate', '/api/simulation'].includes(r.endpoint));
      assert.deepEqual(runs.map(r => r.endpoint), [planning ? '/api/calculate' : '/api/simulation']);
      assert.equal(await page.evaluate(() => window.__editScene.resultExecutionMode), planning ? 'planning' : 'simulation');
      await verifySidebar(page, protocol, planning);
      assertDownloadedPlotlyTraces();
      const expected = protocol === 'WiFi' ? 20 : 5;
      await settle(page);
      const initial = await page.evaluate(() => {
        const c = window.__editScene;
        return {
          protocol: c.resultProtocol, z: c.heatmapPresentation.hoverZ, title: c.heatmapPresentation.colorbar?.title,
          height: c.heatmapPlane?.position.y,
        };
      });
      if (!initial.z) console.log('Missing heatmap', initial, await page.evaluate(() => {
        const c=window.__editScene;
        return {result:c.resultView.result,cache:c.heatmapPresentation.size,edit:c.isEditMode()};
      }));
      assert.equal(initial.z[0][0], expected);
      assert.equal(initial.z[1][0], null);
      assert.equal(await page.evaluate(() => window.hasColoredPng(
        window.__editScene.heatmapPresentation.material.emissiveTexture.url,
      )), true, 'the GIS plane uses a decodable PNG with colored heatmap cells');
      assert.equal(initial.title, protocol === 'WiFi' ? 'SNR (dB)' : 'SINR (dB)');
      assert.ok(Math.abs(initial.height - 1.08) < 0.0001);

      await page.evaluate(async () => {
        const c = window.__editScene;
        const selection = [c.resultProtocol, c.computeEngineMode, c.heatmapSliceHeight];
        const exporter = c.reportExport;
        const originalExport = exporter.export;
        try {
          exporter.export = async ({ heatmapSets }) => {
            window.reportProbe = heatmapSets.map(s => ({protocol:s.protocol, engine:s.engine, layers:s.groups.flatMap(g=>g.layers.map(l=>({mode:g.mode,height:l.sliceHeight,z:l.z})))}));
          };
          await c.onDownloadReport();
        } finally {
          exporter.export = originalExport;
        }
        if (JSON.stringify(selection) !== JSON.stringify([c.resultProtocol, c.computeEngineMode, c.heatmapSliceHeight])) throw Error('Report changed live controls');
        c.onSliceHeightChange(3);
        c.onHeatmapModeChange('rsrp');
        c.onHeatmapModeChange('sinr');
        if (c.resultProtocolOptions.includes('Wi-Fi')) c.onResultProtocolChange('Wi-Fi');
      });
      await settle(page);
      const finalProtocol = protocol.includes('WiFi') ? 'Wi-Fi' : '5G';
      const finalValue = finalProtocol === 'Wi-Fi' ? 30 : 15;
      const state = await page.evaluate(() => {
        const c = window.__editScene;
        const ownerRows = c.suggestedInstalls();
        return {
          protocol:c.resultProtocol, z:c.heatmapPresentation.hoverZ, title:c.heatmapPresentation.colorbar?.title,
          height:c.heatmapPlane?.position.y, picks:ownerRows.map(r=>[r.txPowerDbm,r.fieldRowId]),
          report:window.reportProbe,
        };
      });
      assert.equal(state.protocol, finalProtocol);
      assert.equal(state.z[0][0], finalValue);
      assert.equal(state.z[1][0], null);
      assert.equal(state.title, finalProtocol === 'Wi-Fi' ? 'SNR (dB)' : 'SINR (dB)');
      const powers = state.picks.map(([power]) => power);
      assert.deepEqual(powers, planning ? [31, 31] : []);
      if (planning) {
        // F53/F66. One station card can represent two distinct antenna placements.
        const expected = runs[0].body.bsList.candidateBs.position.map((p, i) => [2, [4, 19][i], p.id]);
        assert.equal(expected.length, 2);
        const checkVisible = async visible => {
          const picks = await page.evaluate(() => {
            const e = window.__editScene;
            return e.suggestedInstalls().filter(m => m.kind !== 'ris').map(m => ({
              key: [m.seq, m.antennaId, m.candidateId], row: m.fieldRowId, title: m.title,
              visible: e.sceneObjectRegistry.get(m.fieldRowId)?.ownerNode?.isEnabled(),
            }));
          });
          assert.deepEqual(picks.map(p => p.key).sort(), [...expected].sort());
          assert.equal(new Set(picks.map(p => p.row)).size, 2);
          assert.ok(picks.every(p => p.title === '建議基站 2' && p.visible === visible));
        };
        const view = page.locator('app-banner .view-icon-btn');
        const toggle = page.locator('.view-dropdown-menu label').filter({ hasText: '顯示建議基站及加裝天線位置' });
        await checkVisible(true);
        await view.click();
        await toggle.click();
        await checkVisible(false);
        await toggle.click();
        await checkVisible(true);
        await view.click();
      }
      console.log(protocol, runs[0].endpoint, 'suggested station powers in dBm', powers);
      assert.ok(Math.abs(state.height - 3.03) < 0.0001);
      const pdfLayer = state.report.find(s=>s.protocol===finalProtocol&&s.engine==='pathLoss').layers.find(l=>l.mode==='sinr'&&l.height===3);
      assert.deepEqual(pdfLayer.z, state.z);

      // Deliberately finish an older PNG after a newer protocol/height/mode was selected.
      const resultToolbar = page.locator('app-banner');
      const metric = resultToolbar.locator('.dist-toolbar__left select');
      const height = resultToolbar.locator('.slice-height-select');
      const protocolSelect = resultToolbar.locator('.protocol-switch select');
      await page.evaluate(() => {
        const c=window.__editScene, real=c.heatmapPresentation.exportPng.bind(c.heatmapPresentation);
        c.heatmapPresentation.exportPng=async (...args)=>{
          await new Promise(resolve=>window.releasePng=resolve);
          c.heatmapPresentation.exportPng=real;
          return real(...args);
        };
      });
      await metric.selectOption('rsrp');
      await page.waitForFunction(() => typeof window.releasePng === 'function');
      assert.equal(await page.evaluate(() => {
        const c = window.__editScene;
        return !c.heatmapPlane?.isEnabled() && c.heatmapPresentation.hoverZ === null && c.heatmapPresentation.hoverMeta === null && c.heatmapPresentation.colorbar === null;
      }), true, 'a pending PNG keeps the previous plane, cursor matrix and colorbar hidden');
      if (protocol === '5G+WiFi') {
        await protocolSelect.selectOption({ label: '5G' });
        await protocolSelect.selectOption({ label: 'Wi-Fi' });
      }
      await height.selectOption({ label: '1.05' });
      await metric.selectOption('dl_rate');
      await page.evaluate(() => { window.releasePng(); delete window.releasePng; });
      await settle(page);
      assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ[0][0]), finalProtocol==='Wi-Fi'?120:105);
      assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.colorbar.mode), 'dl_rate');
      const chartPercentages = finalProtocol === 'Wi-Fi' ? [75, 25] : [25, 75];
      await page.evaluate(() => {
        const panel = window.ng.getComponent(document.querySelector('app-right-sidebar'));
        panel.activeResult.set('analysis');
        panel.onAnalysisItemClick('stats');
      });
      await page.waitForFunction(expected => JSON.stringify(document.getElementById('field_bar_chart')?.data?.[0]?.y) === JSON.stringify(expected), chartPercentages);
      assert.deepEqual(await page.evaluate(() => window.__editScene.suggestedInstalls().map(row => row.txPowerDbm)), planning ? [31, 31] : []);
      await page.evaluate(() => window.ng.getComponent(document.querySelector('app-right-sidebar')).activeResult.set(null));
      await page.waitForFunction(() => {
        const c = window.__editScene;
        const host = c.plotlyColorbarHostRef?.nativeElement;
        return host?.style.display === 'block' && host.textContent.includes(c.heatmapPresentation.colorbar.title);
      });
      const cursor = await sampleCursor(page);
      assert.deepEqual(cursor, { visible: true, value: finalProtocol === 'Wi-Fi' ? 120 : 105, unit: 'Mbps', coverageStatus: '', hiddenOnLeave: true });
      assert.equal(await page.evaluate(() => {
        const c=window.__editScene;
        const cached=c.heatmapPresentation.get(c.resultScene.cacheKey('dl_rate'));
        return !!cached && c.heatmapPresentation.material.emissiveTexture.url===cached.imageBase64 &&
          !c.heatmapPresentation.strongestMarker &&
          JSON.stringify(c.heatmapPresentation.hoverZ)===JSON.stringify(cached.hoverZ);
      }),true);

      if (protocol === '5G') {
        await metric.selectOption('ul_rate');
        await page.getByText('這一層沒有熱圖資料',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ),null);
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPlane.isEnabled()),false);
        console.log('GIS shows the missing uplink state without substituting locally generated results');
      }

      await page.evaluate(async ()=>{
        const c=window.__editScene;
        await c.storeCurrentResult();
        c.onBackToEditMode();
      });
      await page.waitForFunction(() => {
        const c=window.__editScene;
        return !c.heatmapPlane && !c.heatmapPresentation.material && !c.heatmapPresentation.strongestMarker &&
          !c.heatmapTooltip().visible && c.heatmapPresentation.size === 0;
      });
      const savedAlert = page.locator('.planner-modal-card').filter({ hasText: '運算結果儲存成功。' });
      await savedAlert.getByRole('button', { name: '確定', exact: true }).click();
      await savedAlert.waitFor({ state: 'hidden' });
      const openStored = page.getByRole('button', { name: '運算結果', exact: true });
      const originalResult = settings.savedResult;
      if (protocol === '5G') {
        for (const [key, value, message] of [
          ['taskId', 'wrong-job', '歷史結果的任務 ID 與請求不符'],
          ['sessionId', 'wrong-session', '歷史結果的 sessionId 與請求不符'],
        ]) {
          settings.savedResult = { ...originalResult, metadata: { ...originalResult.metadata, [key]: value } };
          await openStored.click();
          const warning = page.locator('.planner-modal-card').filter({ hasText: message });
          await warning.getByRole('button', { name: '確定', exact: true }).click();
          await warning.waitFor({ state: 'hidden' });
          assert.equal(await page.evaluate(() => window.__editScene.resultService.viewMode()), 'edit');
        }
        settings.savedResult = originalResult;
      }
      const beforeOpen = requests.length;
      await openStored.click();
      await page.waitForFunction(() => window.__editScene.displayedResultTask?.taskId === 'job-D'
        && window.__editScene.resultService.viewMode() === 'result' && !window.__editScene.isLoadingStoredResult);
      assert.deepEqual(requests.slice(beforeOpen).map(({ endpoint }) => endpoint).sort(), [
        '/api/getHeatmap/job-D/fixture', '/api/historyDetail/gis-test/job-D/fixture',
      ]);
      const historical=await page.evaluate(()=>{
        const c=window.__editScene;
        return {protocol:c.resultProtocol,mode:c.heatmapMode,enabled:c.isSimulationDone,z:c.heatmapPresentation.hoverZ?.[0]?.[0]};
      });
      assert.deepEqual(historical,{protocol:protocol==='WiFi'?'Wi-Fi':'5G',mode:'sinr',enabled:true,z:expected});

      if (protocol === 'WiFi') {
        await page.evaluate(() => window.__editScene.onBackToEditMode());
        // A stored Wi-Fi plan carries its own execution mode even in an editor set to simulation.
        settings.savedResult = {
          ...originalResult,
          input: {
            ...originalResult.input,
            algorithm: {
              ...originalResult.input.algorithm,
              evaluationFunc: { field: { coverage: { activate: true, ratio: 0.95 } } },
            },
          },
        };
        await openStored.click();
        await page.waitForFunction(() => window.__editScene.resultExecutionMode === 'planning'
          && !window.__editScene.isLoadingStoredResult);
        await verifySidebar(page, protocol, true);
        const savedPowers = await page.evaluate(() => window.__editScene.suggestedInstalls().map(row => row.txPowerDbm));
        assert.deepEqual(savedPowers, [17]);
        console.log('Stored Wi-Fi plan suggested station powers in dBm', savedPowers);
      }

      if(protocol==='5G+WiFi'){
        await page.evaluate(()=>window.__editScene.onComputeEngineModeChange('rayTracing'));
        await settle(page);
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ[0][0]),45);
        assert.equal(await page.evaluate(() => {
          const { scene } = window.__editScene;
          const paths = scene.meshes.filter(mesh => mesh.name.startsWith('ray_tracing_path_'));
          window.previousRayPaths = paths.map(mesh => ({ mesh, material: mesh.material }));
          return paths.length === 1 && !paths[0].isPickable && scene.materials.includes(paths[0].material);
        }), true);
        await page.evaluate(()=>window.__editScene.onSliceHeightChange(3));
        await settle(page);
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ[0][0]),55);
        await page.evaluate(()=>{
          const c=window.__editScene;
          c.onComputeEngineModeChange('pathLoss');
          c.onResultProtocolChange('Wi-Fi');
        });
        await settle(page);
        assert.equal(await page.evaluate(() => {
          const { scene } = window.__editScene;
          return window.previousRayPaths.every(({ mesh, material }) => mesh.isDisposed() && !scene.materials.includes(material))
            && !scene.meshes.some(mesh => mesh.name.startsWith('ray_tracing_path_'));
        }), true);
        // With transmitters still present an empty backend slice must never generate a local approximation.
        const noData = page.getByText('這一層沒有熱圖資料', { exact: true });
        for (const emptyObject of [true, false]) {
          await page.evaluate(empty => {
            const c = window.__editScene;
            const raw = empty ? {} : {1: [[[0, null], [5, 6]], [[null, null], [null, null]]]};
            c.resultView.result.heatmap.pathLoss['Wi-Fi'].ulThroughputMap = raw;
            c.resultView.result.WiFiOutput.ulThroughputMap = empty ? {} : [[[0, null], [null, null]], [[5, null], [6, null]]];
            c.onHeatmapModeChange('ul_rate');
          }, emptyObject);
          await settle(page);
          await noData.waitFor({state:'visible', timeout:4500});
          assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ),null);
          assert.equal(await page.evaluate(()=>window.__editScene.heatmapPlane.isEnabled()),false);
          await page.evaluate(()=>window.__editScene.onHeatmapModeChange('sinr'));
          await settle(page);
        }
        await page.evaluate(()=>{
          const c=window.__editScene;
          c.onHeatmapModeChange('ul_rate');
          c.onSliceHeightChange(1.05);
        });
        await settle(page);
        await noData.waitFor({state:'hidden',timeout:4500});
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ[0][0]),0);
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPlane.isEnabled()),true);
        await page.evaluate(()=>{
          const c=window.__editScene;
          c.onSliceHeightChange(3);
          c.onHeatmapModeChange('sinr');
        });
        await settle(page);
        // Missing data must clear the old hover and image.
        await page.evaluate(()=>{
          const c=window.__editScene;
          // Exercise the no-fallback case after running with the required base station.
          for (const { id } of c.fieldDomainStore.snapshot.existingBs) c.fieldDomainStore.removeExistingBs(id);
          delete c.resultView.result.heatmap.pathLoss['Wi-Fi'].ulThroughputMap;
          delete c.resultView.result.WiFiOutput.ulThroughputMap;
          c.onHeatmapModeChange('ul_rate');
        });
        await settle(page);
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPresentation.hoverZ),null);
        assert.equal(await page.evaluate(()=>window.__editScene.heatmapPlane.isEnabled()),false);
        await page.evaluate(async () => {
          const c=window.__editScene, realPng=c.heatmapPresentation.exportPng.bind(c.heatmapPresentation);
          let started;
          const ready=new Promise(resolve=>started=resolve);
          c.heatmapPresentation.exportPng=async (...args)=>{
            started();
            await new Promise(resolve=>window.releaseOldResultPng=resolve);
            c.heatmapPresentation.exportPng=realPng;
            return realPng(...args);
          };
          c.onHeatmapModeChange('rsrp');
          await ready;

          const realReport=c.reportExport.export.bind(c.reportExport);
          c.reportExport.export=async (...args)=>{
            await new Promise(resolve=>window.releaseOldReport=resolve);
            window.oldReportAborted=args[3].aborted;
            return realReport(...args);
          };
          const report=c.onDownloadReport();
          const next=structuredClone(c.resultView.result);
          next.metadata.taskId='replacement-result';
          next.heatmap.pathLoss['5G'].sinrMap={1:[[[70,null],[71,72]],[[80,null],[81,82]]]};
          next['5GOutput'].sinrMap=[[[70,80],[null,null]],[[71,81],[72,82]]];
          const activation = c.activateResult(next, {
            ...c.displayedResultTask, taskId: next.metadata.taskId,
          }, c.taskWorkflow.signal);
          window.releaseOldResultPng();
          window.releaseOldReport();
          await Promise.all([activation,report]);
        });
        await settle(page);
        assert.deepEqual(await page.evaluate(()=>({
          id:window.__editScene.resultView.result.metadata.taskId,
          protocol:window.__editScene.resultProtocol,
          value:window.__editScene.heatmapPresentation.hoverZ[0][0],
          aborted:window.oldReportAborted
        })),{id:'replacement-result',protocol:'5G',value:80,aborted:true});

        await page.evaluate(() => window.__editScene.onComputeEngineModeChange('rayTracing'));
        await settle(page);
        assert.equal(await page.evaluate(async () => {
          const editor = window.__editScene;
          const scene = editor.scene;
          const paths = scene.meshes.filter(mesh => mesh.name.startsWith('ray_tracing_path_'));
          if (paths.length !== 1) return false;
          await editor.router.navigate(['/project/new']);
          return scene.isDisposed && paths.every(mesh => mesh.isDisposed());
        }), true);
      }
      assert.deepEqual(errors,[]);
      console.log('Result activation, sidebar cards and charts, stale PNG, result cleanup and report parity passed:',protocol);
    } finally { releaseCatalog?.(); await page.close(); }
  }
}

async function verifySceneCaptureCleanup(page) {
  const cleanup = await page.evaluate(async () => {
    const c = window.__editScene;
    const { scene } = c;
    const owner = await c.getReportSceneCapture();
    const exportReport = c.reportExport.export;
    const createTarget = owner.createReportRenderTarget;
    const showError = c.alertService.error;
    const state = () => [scene.meshes, scene.cameras, scene.materials, scene.textures].flat()
      .filter(resource => /^report(Heatmap|Top|Oblique)/.test(resource.name)).map(resource => resource.name).sort();
    const liveState = () => JSON.stringify(scene.meshes.filter(mesh => !/^report(Heatmap|Top|Oblique)/.test(mesh.name))
      .map(mesh => [mesh.uniqueId, mesh.isEnabled(), mesh.isVisible, mesh.visibility, mesh.material?.uniqueId, mesh.renderingGroupId]));
    const camera = scene.activeCamera;
    const filters = JSON.stringify(c.viewFilters);
    const initial = state();
    const live = liveState();
    c.alertService.error = () => undefined;
    c.reportExport.export = (input, capture) => capture(input.heatmapSets, () => undefined);
    let startRead;
    let releaseRead;
    const reading = new Promise(resolve => startRead = resolve);
    const pendingRead = new Promise(resolve => releaseRead = resolve);
    let work;
    try {
      owner.createReportRenderTarget = (...args) => {
        const target = createTarget.apply(owner, args);
        if (target.name === 'reportTopRtt') target.readPixels = () => { startRead(); return pendingRead; };
        return target;
      };
      work = c.onDownloadReport();
      await reading;
      c.reportExport.cancel();
      const stopped = await Promise.race([work.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 600))]);
      const afterCancel = state();
      const liveAfterCancel = liveState() === live;
      releaseRead(null);
      await work;
      owner.createReportRenderTarget = (...args) => {
        if (args[1] === 'reportObliqueRtt') throw Error('fixture failed to allocate the second render target');
        return createTarget.apply(owner, args);
      };
      await c.onDownloadReport();
      const afterFailure = state();
      const liveAfterFailure = liveState() === live;
      owner.createReportRenderTarget = (...args) => {
        const target = createTarget.apply(owner, args);
        if (target.name === 'reportTopRtt') {
          target.isReadyForRendering = () => true;
          target.render = () => {
            scene.activeCamera = target.activeCamera;
            throw Error('fixture failed during off-screen render');
          };
        }
        return target;
      };
      await c.onDownloadReport();
      return { stopped, initial, afterCancel, afterFailure, afterRenderFailure: state(),
        camera: scene.activeCamera === camera, filters: JSON.stringify(c.viewFilters) === filters,
        liveAfterCancel, liveAfterFailure, liveAfterRenderFailure: liveState() === live };
    } finally {
      releaseRead?.(null);
      await work;
      owner.createReportRenderTarget = createTarget;
      c.reportExport.export = exportReport;
      c.alertService.error = showError;
    }
  });
  assert.deepEqual(cleanup, { stopped: true, initial: [], afterCancel: [], afterFailure: [], afterRenderFailure: [], camera: true, filters: true,
    liveAfterCancel: true, liveAfterFailure: true, liveAfterRenderFailure: true });
  console.log('Off-screen report resources are released on readback cancellation and target allocation failure');
}

async function verifyPdf(browser, origin) {
  const { page, settings, errors } = await browserFixture(browser, origin);
  settings.protocol = '5G+WiFi';
  try {
    await openEditor(page, origin, '5G+WiFi');
    await page.evaluate(async () => {
      const c=window.__editScene;
      await c.sceneRuntime.models.ensure('terminal');
      c.spawnTerminalAt(window.__gisTestCoordinates.worldPoint([10,15,1]),'ground');
      c.spawnStandardAntennaProceduralAt(window.__gisTestCoordinates.worldPoint([28, 42, 0]), 'ground');
      await c.onStartCompute();
      const previous=c.resultView.result;
      const result={
        metadata:previous.metadata,
        input:{...previous.input,zValue:'[1.05]'},
        output:{pathLoss:previous.output.pathLoss},
        '5GOutput':{...previous['5GOutput'], sinrMap:[[5,6],[7,8]]},
        WiFiOutput:{...previous.WiFiOutput, snrMap:[[20,21],[22,23]],sinrMap:[[20,21],[22,23]]},
        heatmap:{pathLoss:{
          '5G':{sinrMap:{1:[[[5,6],[7,8]]]}},
          'Wi-Fi':{snrMap:{1:[[[20,21],[22,23]]]}}
        }}
      };
      await c.resultScene.activate(result, c.displayedResultTask, c.fieldSettingsState.networkType, c.taskWorkflow.signal);
      c.cdr.detectChanges();
    });
    await verifySceneCaptureCleanup(page);
    await page.evaluate(() => {
      const c = window.__editScene;
      const real=c.reportExport.export.bind(c.reportExport);
      const pdf = c.reportExport.pdf;
      const generate = pdf.generatePdf.bind(pdf);
      pdf.generatePdf = async (doc, ...args) => {
        window.reportChartImages = [];
        for (const chapter of doc.chapters) {
          const stats = chapter.sections.find(section => section.title === '統計資訊');
          if (!stats) continue;
          const figures = stats.blocks.flatMap(block => block.items || []);
          for (const figure of figures) {
            if (await window.hasColoredPng(figure.imageDataUrl)) {
              window.reportChartImages.push([chapter.title, figure.caption]);
            }
          }
        }
        return generate(doc, ...args);
      };
      c.reportExport.export=async(input,...args)=>{
        window.pdfProbe=structuredClone(input);
        await new Promise(resolve=>window.releaseReport=resolve);
        return real(input,...args);
      };
    });
    await page.locator('app-right-sidebar button[title="下載 PDF 報告"]').click();
    await page.waitForFunction(()=>!!window.releaseReport);
    const downloadWait=page.waitForEvent('download',{timeout:120000});
    await page.evaluate(()=>{
      const c=window.__editScene;
      c.onResultProtocolChange('Wi-Fi');
      c.onHeatmapModeChange('coverage');
      window.releaseReport();
    });
    const download=await downloadWait;
    assert.match(download.suggestedFilename(),/^GIS_Fixture_分析報告_\d{8}_\d{4}\.pdf$/);
    const stream=await download.createReadStream();
    const chunks=[];
    for await(const chunk of stream) chunks.push(chunk);
    const pdf=Buffer.concat(chunks);
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    assert.ok(pdf.length>10000);
    assert.match(pdf.toString('latin1'), /\/Subtype\s*\/Image\b/, 'downloaded PDF embeds page images');
    const images = await page.evaluate(() => window.reportChartImages);
    for (const protocol of ['5G', 'Wi-Fi']) {
      const captions = images.filter(([chapter]) => chapter.startsWith(protocol + ' ')).map(([, caption]) => caption);
      for (const title of ['場域Modulation統計', '場域Modulation CDF圖', '場域訊號強度統計', '場域訊號強度CDF圖']) {
        assert.ok(captions.includes(title), `missing colored PNG for ${protocol} ${title}`);
      }
    }
    await page.waitForFunction(()=>!window.__editScene.reportGenerating);
    await settle(page);
    const exported=await page.evaluate(()=>({
      title:window.pdfProbe.projectName,
      layers:window.pdfProbe.heatmapSets.map(s=>[s.protocol,s.groups.find(g=>g.mode==='sinr').layers[0].z[0][0]]),
      ray:window.pdfProbe.snapshot.ray,
      selection:[window.__editScene.resultProtocol,window.__editScene.heatmapMode],
      generating:window.__editScene.reportGenerating
    }));
    assert.equal(exported.title,'GIS Fixture');
    assert.deepEqual(exported.layers,[['5G',5],['Wi-Fi',20]]);
    assert.equal(exported.ray,null);
    assert.deepEqual(exported.selection,['Wi-Fi','coverage']);
    assert.equal(exported.generating,false);
    assert.deepEqual(errors,[]);
    console.log('Actual PDF download, fixed report snapshot and concurrent live control switching passed:',pdf.length,'bytes');
  } finally {await page.close();}
}


async function verifyPlanningGoalResults(browser, origin) {
  const { page, errors } = await browserFixture(browser, origin);
  const expected = (value, status) => ['覆蓋率 >= 95%', status, `覆蓋率 = ${value}`];
  const readGoal = async () => {
    const goal = page.locator('app-right-sidebar .goal-card').first();
    await goal.waitFor();
    return [
      await goal.locator('.info-item .value').nth(0).innerText(),
      await goal.locator('.goal-status').innerText(),
      await goal.locator('.info-item .value').nth(1).innerText(),
    ];
  };
  const cases = [
    { actual: 20, wifi: 99, expected: expected('20%', '未達標') },
    { actual: 99, wifi: 20, expected: expected('99%', '達標') },
    { actual: null, wifi: 99, expected: expected('—', '無法判定') },
    { actual: 1, wifi: 99, expected: expected('1%', '未達標'), statsOnly: true },
    { actual: 0, wifi: 99, expected: expected('0%', '未達標') },
    { actual: 95, wifi: 20, expected: expected('95%', '達標') },
  ];
  try {
    await openEditor(page, origin, '5G+WiFi', 'Planning goals fixture');
    const displayed = [];
    for (const { actual, wifi, statsOnly } of cases) {
      await page.evaluate(async ({ actual, wifi, statsOnly }) => {
        const editor = window.__editScene;
        editor.goalMode = 'planning';
        editor.onPlanningSnapshotChange({ selectedPlanningMode: 'whole', wholeObjectives: { coverage: { enabled: true, ratio: 0.95 } } });
        const coverage = value => value === null ? {} : { evaluationResult: { field: { coverage: { ratio: value / 100 } } } };
        const nr = statsOnly ? {
          fieldStatisticsAnalysis: { avg: { coverage: actual } },
          chosenBsList: {
            defaultBs: [{ id: 7, antenna: [
              { id: 4, position: [5, 10, 3] }, { id: 9, candidateId: 202, position: [20, 20, 3] },
            ] }],
            plannedBs: [{ id: 21, antenna: [{ id: 8, candidateId: 101, position: [12, 18, 3] }] }],
          },
        } : coverage(actual);
        const result = {
          input: { evaluationFunc: { field: { coverage: { activate: true, ratio: 0.95 } } } },
          '5GOutput': nr,
          WiFiOutput: coverage(wifi),
          output: { pathLoss: { '5G': nr, 'Wi-Fi': coverage(wifi) } },
        };
        await editor.resultScene.activate(result, null, '5G+WiFi', editor.taskWorkflow.signal);
        editor.onResultProtocolChange('5G');
        editor.cdr.detectChanges();
        window.ng.getComponent(document.querySelector('app-right-sidebar')).activeResult.set('setting');
      }, { actual, wifi, statsOnly });
      const gis = await readGoal();
      if (actual !== null && actual !== 0 && actual !== 95) {
        await page.evaluate(async () => {
          const editor = window.__editScene;
          editor.onResultProtocolChange('Wi-Fi');
          await editor.resultScene.whenIdle();
          editor.cdr.detectChanges();
        });
        assert.deepEqual(await readGoal(), expected(`${wifi}%`, wifi >= 95 ? '達標' : '未達標'));
        await page.evaluate(async () => {
          const editor = window.__editScene;
          editor.onResultProtocolChange('5G');
          await editor.resultScene.whenIdle();
          editor.cdr.detectChanges();
        });
        assert.deepEqual(await readGoal(), gis);
      }
      displayed.push(gis);
      if (actual === 0 || actual === 95) continue;

      // Each page is mounted in the report iframe immediately before it is rasterized into the PDF.
      await page.evaluate(() => {
        const printed = (window.goalReportRows = []);
        window.installReportLabels = new Set();
        window.goalReportProbe = setInterval(() => {
          const report = document.querySelector('iframe[aria-hidden="true"]')?.contentDocument;
          if (!report) return;
          for (const label of ['基站 7 加裝天線 9', '天線 9 位置', '建議基站 21', '天線 8 位置']) {
            if (report.body?.textContent.includes(label)) window.installReportLabels.add(label);
          }
          for (const table of report.querySelectorAll('table')) {
            const heading = table.querySelector('thead')?.textContent ?? '';
            for (const row of table.querySelectorAll('tbody tr')) {
              const cells = Array.from(row.querySelectorAll('td'), cell => cell.textContent.trim());
              if (heading.includes('規劃目標') || cells[0] === '規劃目標' || cells[0] === '設定條件' || cells[0] === '規劃結果') {
                if (!printed.some(old => JSON.stringify(old) === JSON.stringify(cells))) printed.push(cells);
              }
            }
          }
        }, 12);
      });
      const pending = page.waitForEvent('download', { timeout: 120000 });
      await page.locator('app-right-sidebar button[title="下載 PDF 報告"]').click();
      const download = await pending;
      const chunks = [];
      for await (const chunk of await download.createReadStream()) chunks.push(chunk);
      const pdf = Buffer.concat(chunks);
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
      assert.ok(pdf.length > 10000);
      const written = await page.evaluate(() => {
        clearInterval(window.goalReportProbe);
        return window.goalReportRows;
      });
      if (statsOnly) {
        const labels = await page.evaluate(() => Array.from(window.installReportLabels));
        assert.equal(labels.length, 4, JSON.stringify(labels));
      }
      assert.ok(written.some(row => JSON.stringify(row.slice(2)) === JSON.stringify(gis)), JSON.stringify(written));
      assert.ok(written.some(row => row[0] === '規劃目標' && row[1].endsWith(`(${gis[1]})`)), JSON.stringify(written));
      assert.ok(written.some(row => row[0] === '設定條件' && row[1] === gis[0]), JSON.stringify(written));
      assert.ok(written.some(row => row[0] === '規劃結果' && row[1] === gis[2]), JSON.stringify(written));
      if (process.env.PLANNER_GOAL_PDF_DIR) {
        const folder = path.resolve(process.env.PLANNER_GOAL_PDF_DIR);
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, `coverage-${actual ?? 'missing'}.pdf`), pdf);
      }
      console.log('95% coverage goal UI and rasterized GIS PDF:', JSON.stringify({ actual, result: gis, bytes: pdf.length }));
    }
    console.log('95% coverage goal before export:', JSON.stringify(displayed));
    assert.deepEqual(displayed, cases.map(item => item.expected));
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
}

async function verifyRayReport(page) {
  await page.evaluate(() => {
    const report = window.__editScene.reportExport.pdf;
    const generate = report.generatePdf.bind(report);
    report.generatePdf = async (doc, ...args) => {
      const ray = doc.chapters.find(chapter => chapter.title.includes('射線追蹤運算結果'));
      window.rayReport = Object.fromEntries(ray.sections.map(section => [
        section.title, section.blocks.map(block => block.item?.caption || block.text),
      ]));
      return generate(doc, ...args);
    };
  });
  const downloadWait = page.waitForEvent('download', { timeout: 150000 });
  await page.locator('app-right-sidebar button[title="下載 PDF 報告"]').click();
  const download = await downloadWait;
  assert.equal(fs.readFileSync(await download.path()).subarray(0, 5).toString(), '%PDF-');
  const chapter = await page.evaluate(() => window.rayReport);
  assert.deepEqual(chapter['射線路徑'], ['尚無射線路徑資料']);
  assert.deepEqual(chapter['通道響應'], ['尚無通道響應資料']);
  assert.deepEqual(chapter['訊號覆蓋分布圖'], [1.05, 3].flatMap(height =>
    ['RSS ≥ -120 dBm', 'RSS ≥ -90 dBm', 'SINR ≥ 15 dB'].map(label =>
      `訊號覆蓋分布圖　切面高度 ${height} m　覆蓋門檻 ${label}`)));
  await page.waitForFunction(() => !window.__editScene.reportGenerating);
  console.log('Ray PDF contains all six coverage maps and no fabricated paths or channel charts');
}

async function verifyBannerControls(browser, origin) {
  const unused = [];
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { page, settings, requests, errors } = await browserFixture(browser, origin);
    try {
      await page.setViewportSize(viewport);
      settings.protocol = '5G+WiFi';
      const empty = { points: 0, x: [], y: [] };
      settings.rayOutput = {
        errorCode: '200',
        paths: { pathCount: 0, items: [], segmentCount: 0, segments: [] },
        channel: viewport.width === 1280 ? { cir: empty, cfr: empty } : null,
      };
      settings.radioMap = {
        sinr: { unit: 'dB', values: [[[45, null], [0, 15]], [[55, null], [14, 15]]] },
        rss: { unit: 'dBW', values: [[[-151, null], [-120, -150]], [[-149, null], [-151, -120]]] },
      };
      if (viewport.width === 390) settings.radioMap.rss.values.pop();
      await openEditor(page, origin, settings.protocol);
      await page.evaluate(async () => {
        const c = window.__editScene;
        await c.sceneRuntime.models.ensure('terminal');
        c.spawnTerminalAt(window.__gisTestCoordinates.worldPoint([10, 15, 1]), 'ground');
        c.spawnStandardAntennaProceduralAt(window.__gisTestCoordinates.worldPoint([28, 42, 0]), 'ground');
        await c.onStartCompute();
        if (c.computeLoadingError) throw Error(c.computeLoadingErrorMessage);
      });
      const bar = page.locator('app-banner');
      const protocol = bar.locator('.protocol-switch select');
      const mode = bar.locator('.dist-toolbar__left select');
      const z = () => page.evaluate(() => window.__editScene.heatmapPresentation.hoverZ[0][0]);
      for (const [label, value] of [['Wi-Fi', 20], ['5G', 5]]) {
        await protocol.selectOption({ label });
        await settle(page);
        assert.equal(await z(), value);
      }
      await bar.getByRole('button', { name: '射線追蹤運算' }).click();
      await settle(page);
      assert.equal(await z(), 45);
      const sidebar = page.locator('app-right-sidebar');
      await sidebar.getByTitle('射線分析', { exact: true }).click();
      await sidebar.getByText('尚無射線路徑資料').waitFor();
      assert.equal(await sidebar.locator('.ray-chart-placeholder').count(), 2);
      assert.equal(await sidebar.locator('.ray-chart-host, .ray-analysis-table').count(), 0);
      assert.equal(await page.evaluate(() => window.__editScene.resultRays.meshes.length), 0);
      await sidebar.locator('.rs-panel-close').click();
      assert.deepEqual(await mode.locator('option').evaluateAll(items => items.map(item => item.value)), ['sinr', 'coverage', 'rsrp']);
      await mode.selectOption('rsrp');
      await settle(page);
      assert.equal(await page.evaluate(() => window.__editScene.heatmapPresentation.colorbar?.title), 'RSS (dBm)');
      await mode.selectOption('coverage');
      await settle(page);
      const grid = () => page.evaluate(() => window.__editScene.heatmapPresentation.hoverZ);
      await page.locator('.coverage-legend').waitFor();
      assert.equal(await bar.getByRole('radio', { name: 'RSS ≥ -120 dBm', exact: true }).isChecked(), true);
      assert.deepEqual(await grid(), [[0, 1], [null, 1]]);
      await bar.getByRole('radio', { name: 'RSS ≥ -90 dBm', exact: true }).check();
      await settle(page);
      assert.deepEqual(await grid(), [[0, 1], [null, 0]]);
      const uncovered = await sampleCursor(page, 0.49, 0.25);
      assert.equal(uncovered.coverageStatus, '未覆蓋 (RSS ≥ -90 dBm)');
      assert.match(uncovered.coordinates, /1\.05 公尺/);
      assert.equal((await sampleCursor(page, 0.51, 0.25)).coverageStatus, '已覆蓋 (RSS ≥ -90 dBm)');
      assert.equal((await sampleCursor(page, 0.25, 0.75)).visible, false);
      if (viewport.width === 390) {
        const rail = await sidebar.locator('.rs--result-rail').boundingBox();
        const boxes = await bar.locator('.radio-item').evaluateAll(labels => labels.map(label => {
          const { left, right } = label.getBoundingClientRect();
          return { left, right };
        }));
        assert.ok(boxes.every(box => box.left >= 0 && box.right <= rail.x), 'all thresholds fit before the result sidebar');
      }
      if (viewport.width === 1280 && !process.argv.includes('--banner-controls')) await verifyRayReport(page);
      assert.equal(await page.evaluate(() => window.hasColoredPng(
        window.__editScene.heatmapPresentation.material.emissiveTexture.url,
      )), true);
      await bar.getByRole('radio', { name: 'SINR ≥ 15 dB' }).check();
      await settle(page);
      assert.deepEqual(await grid(), [[1, 0], [null, 1]]);
      await mode.selectOption('sinr');
      await settle(page);
      assert.equal(await page.locator('.coverage-legend').count(), 0);
      await bar.locator('.slice-height-select').selectOption({ label: '3' });
      await settle(page);
      assert.equal(await z(), 55);
      await mode.selectOption('coverage');
      await bar.getByRole('radio', { name: 'RSS ≥ -90 dBm', exact: true }).check();
      await settle(page);
      if (viewport.width === 390) {
        const missing = page.getByText('這一層沒有熱圖資料', { exact: true });
        await missing.waitFor();
        const controls = await bar.locator('.dist-toolbar').boundingBox();
        assert.ok((await missing.boundingBox()).y > controls.y + controls.height, 'no-data message must clear the threshold choices');
        assert.equal(await grid(), null);
        assert.equal(await page.locator('.coverage-legend').count(), 0);
      } else {
        assert.deepEqual(await grid(), [[0, 0], [null, 1]]);
      }
      await bar.getByRole('button', { name: '衰減模型運算' }).click();
      await settle(page);
      assert.equal(await page.locator('.empty-heatmap').count(), 0);
      assert.equal(await mode.inputValue(), 'coverage');
      assert.equal(await bar.getByRole('radio', { name: 'RSRP ≥ -90 dBm' }).isChecked(), true);
      await bar.getByRole('radio', { name: 'SINR ≥ 15 dB' }).check();
      assert.equal(await page.evaluate(() => window.__editScene.resultView.threshold), 'sinr_15');
      await settle(page);
      await page.evaluate(() => {
        const presentation = window.__editScene.heatmapPresentation;
        const exportPng = presentation.exportPng;
        presentation.exportPng = async function (...args) {
          this.exportPng = exportPng;
          await new Promise(resolve => { window.finishRangeFrame = resolve; });
          return exportPng.apply(this, args);
        };
      });
      await mode.selectOption('rsrp');
      await page.waitForFunction(() => typeof window.finishRangeFrame === 'function');
      const range = bar.getByRole('spinbutton');
      await range.nth(0).fill('-105');
      await page.evaluate(() => { window.finishRangeFrame(); delete window.finishRangeFrame; });
      await settle(page);
      assert.equal(await range.nth(0).inputValue(), '-105', 'finishing the RSRP frame preserves the edited lower limit');
      await range.nth(1).fill('-60');
      await bar.getByRole('button', { name: '確認', exact: true }).click();
      await settle(page);
      assert.deepEqual(await page.evaluate(() => window.__editScene.bannerDynamicRange), { min: -105, max: -60 });
      await range.nth(1).fill('');
      await range.nth(1).press('Enter');
      assert.deepEqual(await page.evaluate(() => window.__editScene.bannerDynamicRange), { min: -105, max: -60 },
        'a blank upper limit does not apply zero');
      await range.nth(0).fill('-110');
      await mode.selectOption('sinr');
      await settle(page);
      assert.equal(await range.nth(0).inputValue(), '0', 'a different metric uses its own range');
      await bar.getByRole('button', { name: '儲存結果' }).click();
      const dialog = page.locator('app-confirm-dialog');
      await dialog.getByRole('button', { name: '確定' }).click();
      await dialog.getByText('運算結果儲存成功。').waitFor();
      await dialog.getByRole('button', { name: '確定' }).click();
      assert.deepEqual(requests.filter(r => r.endpoint === '/api/storeResult').map(r => r.body.taskId), [settings.jobId]);
      assert.deepEqual(errors, []);
      unused.push(await bar.locator('.banner').evaluate(el => {
        const scope = el.getAttributeNames().find(n => n.startsWith('_ngcontent-'));
        return [...document.querySelectorAll('style')].filter(style => style.textContent.includes(scope))
          .some(style => style.textContent.includes('.control-toolbar-wrapper'));
      }));
      console.log(viewport.width, 'banner protocols, engines, heatmap range, coverage, slice and stored result passed');
    } finally { await page.close(); }
  }
  assert.deepEqual(unused, [false, false], 'retired result toolbar styles still ship');
}

async function run() {
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({
    headless:true, executablePath:process.env.CHROME_EXECUTABLE||undefined,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  });
  try {
    if (process.argv.includes('--banner-controls')) return await verifyBannerControls(browser, origin);
    await verifyPlanningGoalResults(browser, origin);
    if (!process.argv.includes('--planning-goals')) {
      await verifyBannerControls(browser, origin);
      await runCases(browser,origin);
      await verifyPdf(browser, origin);
    }
  }
  finally { await browser.close(); }
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());

