// Opt-in, read-only QA. Only the three map routes contact the supplied map host.
// Login and project storage use the isolated local fixture. No credentials are required.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const {
  browserFixture,
  startEditorServer,
  stopEditorServer,
} = require('./verify-gis-task-workflow-browser.cjs');
const { openPicker, selectBBox, waitPreview } = require('./verify-map-building-export-browser.cjs');

function originOf(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Set GIS_ACCEPTANCE_API_ORIGIN and GIS_ACCEPTANCE_MAP_ORIGIN to approved origins');
  }
  assert(
    ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash,
    'Use an HTTP(S) origin without credentials or a path',
  );
  return url.origin;
}

async function checkHealth(apiOrigin, expectedRun) {
  const response = await fetch(originOf(apiOrigin) + '/health', {
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  assert.equal(response.status, 200, 'QA health endpoint');
  const body = await response.json();
  if (expectedRun) assert(body.testRunId === expectedRun, 'Unexpected backend test instance');
  for (const key of ['status', 'db', 'redis'])
    assert(body[key] === 'ok', 'Service health check failed: ' + key);
  return { backend: body.status, db: body.db, redis: body.redis };
}

async function checkMap(mapOrigin) {
  const upstream = originOf(mapOrigin);
  const origin = await startEditorServer();
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.CHROME_EXECUTABLE || undefined,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const { page, errors } = await browserFixture(browser, origin);
    const counts = { tiles: 0, searches: 0, buildingQueries: 0, external: 0 };
    let blockBuildings = false;
    let blocked = 0;
    let buildings = [];
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) {
        counts.external++;
        return route.abort();
      }
      const tile = /^\/tile\/\d+\/\d+\/\d+\.png$/.test(url.pathname);
      const search = url.pathname === '/geocoding/search';
      const building = url.pathname === '/api/interpreter';
      if (!tile && !search && !building) return route.fallback();
      if (building && blockBuildings) {
        blocked++;
        return route.fulfill({ status: 504, json: {} });
      }
      if (request.method() !== (building ? 'POST' : 'GET')) return route.abort();
      try {
        const target = upstream + (search ? '/search' : url.pathname) + url.search;
        const response = await fetch(target, {
          method: request.method(),
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
          ...(building
            ? {
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: request.postDataBuffer(),
              }
            : {}),
        });
        const body = Buffer.from(await response.arrayBuffer());
        const contentType = response.headers.get('content-type') || '';
        if (response.ok) {
          if (tile && body.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') counts.tiles++;
          if (
            search &&
            JSON.parse(body).some(
              (row) => row.display_name && Number.isFinite(+row.lat) && Number.isFinite(+row.lon),
            )
          )
            counts.searches++;
          if (building) {
            counts.buildingQueries++;
            buildings = JSON.parse(body)
              .elements.filter((e) => e.tags?.building && e.geometry?.length >= 4)
              .map((e) => e.type + '/' + e.id);
          }
        }
        await route.fulfill({ status: response.status, contentType, body });
      } catch {
        await route.abort().catch(() => {});
      }
    });
    await openPicker(page, origin);
    const picker = page.locator('app-map-picker');
    await picker.locator('input[name=searchQuery]').fill('Taipei');
    await picker.locator('input[name=searchQuery]').press('Enter');
    await picker.locator('.search-results .result-item').first().waitFor();
    assert.equal(counts.searches, 1, 'F34 real geocoding');
    await picker.locator('img.leaflet-tile-loaded').first().waitFor();
    const bbox = { south: 24.7735, west: 121.0438, north: 24.7745, east: 121.0449 };
    blockBuildings = true;
    await selectBBox(page, bbox);
    await page.waitForFunction(
      () => window.ng.getComponent(document.querySelector('app-map-picker')).previewStatus === 'error',
    );
    assert.equal(blocked, 1, 'F35 only one local request on 504');
    blockBuildings = false;
    const before = counts.tiles;
    await picker.evaluate((el) => window.ng.getComponent(el).onRetry());
    await waitPreview(page);
    const preview = await picker.evaluate((el) => {
      const view = window.ng.getComponent(el);
      return {
        canConfirm: view.canConfirmMap,
        ground: !!view.previewAssets?.ground?.material?.diffuseTexture,
        ids: view.previewScene.meshes.map((m) => m.metadata?.osmId).filter(Boolean),
      };
    });
    assert(before > 0 && counts.tiles > before && preview.ground, 'F28 missing 2D/3D tile imagery');
    assert.equal(counts.external, 0, 'External map or font requests intercepted');
    assert(
      counts.buildingQueries && preview.canConfirm && preview.ids.some((id) => buildings.includes(id)),
      'The preview must include buildings from the real Overpass response',
    );
    assert.equal(errors.length, 0, 'Map preview must finish without browser errors');
    return { ...counts, simulated504: blocked, footprints: buildings.length, rendered: preview.ids.length };
  } finally {
    try {
      await browser?.close();
    } finally {
      stopEditorServer();
    }
  }
}

module.exports = { checkHealth, checkMap };
if (require.main === module)
  (async () => {
    const health = await checkHealth(process.env.GIS_ACCEPTANCE_API_ORIGIN);
    console.log(JSON.stringify({ check: 'health', ...health }));
    const map = await checkMap(process.env.GIS_ACCEPTANCE_MAP_ORIGIN);
    console.log(JSON.stringify({ check: 'map', ...map }));
  })().catch((error) => {
    console.error(error.message.split('\n')[0]);
    process.exitCode = 1;
  });
