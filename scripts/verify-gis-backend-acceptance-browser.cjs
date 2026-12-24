const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');
const { verifyBackend, verifyPlanningGoals } = require('./check-gis-backend-browser.cjs');

test('the GIS backend check sends HTTP through the chosen origin and requires a rendered result', async () => {
  const requests = [];
  const testSession = 'local-acceptance-session';
  let omitHeatmap = false;
  let changeAfterSave = false;
  let simulation;
  let group = 'acceptance';
  let goal;
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    const endpoint = request.url;
    requests.push({ endpoint, body });
    let result = {};

    if (endpoint === '/api/login') {
      result = { sessionId: testSession, license: { enable_add_delete: 1, enable_cellular: 1, enable_ray_tracing: 1 } };
    } else if (endpoint === '/api/storeTask') {
      if (!/^[a-z0-9]+$/i.test(body.taskName)) {
        response.writeHead(422, { 'Content-Type': 'application/json' });
        return response.end(JSON.stringify({ msg: 'validation failed', errors: ['taskName has unacceptable characters'] }));
      }
      goal = /^GISQA5G(field|ue|subfield)/.exec(body.taskName)?.[1];
      group = goal ? 'local-' + goal : 'acceptance';
      result = { taskId: group + (body.action === 'storeAsCopy' ? '-copy' : '-project') };
    } else if (endpoint === '/api/simulation' || endpoint === '/api/calculate') {
      simulation = body;
      result = { taskid: group + '-job' };
    } else if (endpoint.startsWith('/api/progress/')) {
      result = { pathLoss: { progress: 100 }, rayTracing: null };
    } else if (endpoint.startsWith('/api/completeCalcResult/') || endpoint.startsWith('/api/historyDetail/')) {
      result = {
        metadata: { taskId: group + '-job', sessionId: testSession, result: endpoint.startsWith('/api/historyDetail/') ? 1 : 0 },
        input: { ...simulation, zValue: '[1.05]', width: 2, height: 2, resolution: 1 },
        output: { pathLoss: { '5G': goal ? { evaluationResult: { [goal]: goal === 'subfield'
          ? [{ id: 17, rsrp: { avg: -80 } }] : goal === 'ue' ? { latency: { avg: 2 } } : { coverage: { ratio: 0.95 } } } } : {} } },
      };
    } else if (endpoint.startsWith('/api/getHeatmap/') && !omitHeatmap) {
      const cell = changeAfterSave && requests.some(r => r.endpoint === '/api/storeResult') ? 80 : 8;
      result = { pathLoss: { '5G': { sinrMap: { 1: [[[cell, null], [9, 10]], [[11, null], [12, 13]]] } } } };
    } else if (endpoint.startsWith('/api/history/')) {
      result = { history: [] };
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(result));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const traces = [];
    const options = {
      apiOrigin: `http://127.0.0.1:${server.address().port}`, network: '5G', headless: true,
      onTrace: trace => traces.push(trace),
      signIn: async page => {
        await page.locator('input[name="userId"]').fill('acceptance-user');
        await page.locator('input[name="key"]').fill('acceptance-local-only');
        await page.locator('button[type="submit"]').click();
      },
    };
    const assessment = await verifyBackend(options);
    assert.equal(assessment.network, '5G');
    assert.equal(assessment.heatmapRendered, true);
    assert.deepEqual(assessment.heatmaps, [{ protocol: '5G', rows: 2, columns: 2, finiteCells: 3 }]);
    assert.deepEqual([assessment.projectTaskId, assessment.draftTaskId, assessment.runTaskId],
      ['acceptance-project', 'acceptance-project', 'acceptance-job']);
    assert.ok(!JSON.stringify(assessment).includes(testSession));
    assert.deepEqual(requests.filter(request => request.endpoint === '/api/storeTask').map(request => request.body.action),
      ['create', 'update', 'update']);
    assert.equal(simulation.taskId, 'acceptance-project');
    assert.equal(simulation.ueList.length, 1);
    for (const endpoint of ['progress', 'completeCalcResult', 'getHeatmap']) {
      assert.ok(requests.some(request => request.endpoint === `/api/${endpoint}/acceptance-job/${testSession}`));
    }
    assert.equal(requests.find(request => request.endpoint === '/api/storeResult').body.taskId, 'acceptance-job');
    const history = requests.findIndex(request => request.endpoint === `/api/historyDetail/acceptance-user/acceptance-job/${testSession}`);
    assert.ok(history > requests.findIndex(request => request.endpoint === '/api/storeResult'));
    omitHeatmap = true;
    requests.length = 0;
    await assert.rejects(verifyBackend(options), /must finish and render a heatmap/);
    assert.ok(!requests.some(request => request.endpoint === '/api/storeResult'));
    assert.deepEqual(traces[1].result.heatmaps, []);
    assert.ok(traces[1].requests.some(call => call.endpoint === 'getHeatmap' && call.status === 200));
    assert.ok(!JSON.stringify(traces).includes(testSession));
    omitHeatmap = false;
    requests.length = 0;
    changeAfterSave = true;
    await assert.rejects(verifyBackend(options), /heatmap changed after reopening/);
    assert.equal(requests.filter(call => call.endpoint === '/api/storeResult').length, 1);
    assert.ok(!JSON.stringify(traces).includes(testSession));
    changeAfterSave = false;
    requests.length = 0;
    const runs = await verifyPlanningGoals(options);
    assert.deepEqual(runs.map(run => run.goal), ['field', 'ue', 'subfield']);
    assert.equal(requests.filter(call => call.endpoint === '/api/login').length, 1);
    const submissions = requests.filter(call => call.endpoint === '/api/calculate');
    for (const [i, run] of runs.entries()) {
      assert.equal(run.heatmaps[0].finiteCells, 3);
      assert.deepEqual([run.projectTaskId, run.draftTaskId, run.runTaskId], ['-project', '-project', '-job'].map(suffix => 'local-' + run.goal + suffix));
      assert.ok(run.endpoints.includes('calculate') && !run.endpoints.includes('simulation'));
      assert.deepEqual(Object.keys(submissions[i].body.algorithm.evaluationFunc), [run.goal]);
      assert.ok(requests.some(call => call.endpoint === '/api/storeResult'));
      assert.ok(requests.some(call => call.endpoint.startsWith('/api/historyDetail/')));
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
