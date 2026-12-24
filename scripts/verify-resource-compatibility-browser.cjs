const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const X = require('xlsx');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const dist = path.resolve(__dirname, process.env.PLANNER_BROWSER_DIST || '../dist/digital-twin-ui');
const assets = path.resolve(__dirname, '../src/assets');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpX8AAAAASUVORK5CYII=', 'base64');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const requested = path.resolve(dist, '.' + new URL(req.url, 'http://localhost').pathname);
  if (!requested.startsWith(dist + path.sep)) return res.writeHead(404).end();
  const actual = fs.existsSync(requested) && fs.statSync(requested).isFile() ? requested : path.join(dist, 'index.html');
  res.setHeader('Content-Type', mime[path.extname(actual)] ?? 'application/octet-stream');
  fs.createReadStream(actual).pipe(res);
});
const protectedRoutes = ['/project/new', '/editscene', '/GLBmap', '/map-test', '/result'];
const retiredOsmRoute = '/osmscene';
const component = selector => window.ng.getComponent(document.querySelector(selector));
async function mutate(page, selector, code) {
  return page.evaluate(({ selector, code }) => {
    const c = window.ng.getComponent(document.querySelector(selector));
    const top = window.ng.getComponent(document.querySelector('app-top-bar'));
    return top.dialog._overlay._ngZone.run(() => {
      const value = new Function('c', code)(c); window.ng.applyChanges(c); return value;
    });
  }, { selector, code });
}
async function waitParsed(page, selector) {
  await page.waitForFunction(selector => {
    const c = window.ng.getComponent(document.querySelector(selector));
    return !c.isParsing;
  }, selector);
}
async function dismiss(page) {
  await page.evaluate(() => {
    const top = window.ng.getComponent(document.querySelector('app-top-bar'));
    top.dialog._overlay._ngZone.run(() => top.dialog.closeAll());
  });
  await page.locator('mat-dialog-container').waitFor({ state: 'detached' });
}

async function verifyTopbar(page) {
  const bar = page.locator('app-top-bar');
  await bar.first().waitFor({ state: 'attached' });
  assert.equal(await bar.count(), 1, 'the route should have exactly one top bar');
  await bar.getByText(/fixture-user/).waitFor();
  await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--mat-ripple-color').trim());
  await bar.getByRole('button', { name: 'menu', exact: true }).click();
  const panel = bar.locator('app-topbar-panel');
  for (const [label, selector, endpoint] of [
    ['天線管理', 'app-antenna-manage-modal', 'getAntenna'],
    ['無線衰減模型管理', 'app-pathloss-model-manage-modal', 'getPathLossModel'],
    ['材質管理', 'app-material-manage-modal', 'getObstacle'],
    ['智慧反射面板管理', 'app-ris-manage-modal', 'getRis'],
  ]) {
    const [list] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname === `/api/${endpoint}/browser-session`),
      panel.getByRole('button', { name: label, exact: true }).click(),
    ]);
    assert.equal(list.status(), 200, label);
    const modal = bar.locator(selector);
    await modal.getByText('自訂', { exact: true }).click();
    assert.ok(await modal.locator('input[value="custom"]').isChecked(), label);
    await modal.getByRole('button', { name: 'close', exact: true }).click();
    await modal.waitFor({ state: 'detached' });
  }
  await panel.getByRole('button', { name: 'close', exact: true }).click();
  await panel.waitFor({ state: 'detached' });
  const currentUrl = page.url();
  await bar.getByRole('button', { name: '登出', exact: true }).click();
  const confirm = page.locator('mat-dialog-container app-confirm-dialog');
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await confirm.waitFor({ state: 'detached' });
  assert.equal(page.url(), currentUrl, 'cancel keeps the current route');
  console.log('PASS one top bar and all four management lists on', new URL(page.url()).pathname);
}

async function verifyEditorSaveDialog(page, editorSelector) {
  const editor = page.locator(editorSelector);
  const fileButton = editor.locator('app-right-sidebar button[title="檔案"]');
  await fileButton.click();
  const panel = editor.locator('app-edit-file-panel');
  await panel.getByRole('button', { name: '儲存專案', exact: true }).click();
  if (editorSelector === 'app-edit-scene') {
    const dialog = page.locator('mat-dialog-container app-save-project-dialog');
    const name = dialog.getByRole('textbox', { name: '專案名稱' });
    assert.equal(await name.inputValue(), 'Resources');
    await name.fill('');
    assert.ok(await dialog.getByRole('button', { name: '儲存', exact: true }).isDisabled());
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  } else {
    const dialog = page.locator('mat-dialog-container app-confirm-dialog');
    await dialog.getByText('GLB 專案目前尚未支援儲存。', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: '確定', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  await panel.waitFor({ state: 'visible' });
}

async function verifyAntennaEditing(page, requests) {
  const manager = page.locator('app-antenna-manage-modal');
  await manager.getByText('自訂', { exact: true }).click();
  const row = name => manager.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
  const target = row('Fixture target');
  const other = row('Fixture other');
  const original = await target.innerText();
  const otherOriginal = await other.innerText();
  const edit = manager.locator('app-antenna-edit-modal');
  const field = label => edit.locator('.form-row').filter({ has: page.getByText(label, { exact: true }) }).getByRole('textbox');
  const start = requests.length;
  const calls = () => requests.slice(start).filter(r => /\/(getAntenna|updateAntenna)\//.test(r.path));

  await target.getByRole('button', { name: '編輯' }).click();
  assert.equal(await field('名稱').inputValue(), 'Fixture target');
  await field('名稱').fill('Discarded edit');
  await field('製造商').fill('Discarded vendor');
  await edit.getByRole('button', { name: '取消' }).click();
  await edit.waitFor({ state: 'detached' });
  assert.equal(await target.innerText(), original);
  assert.equal(await other.innerText(), otherOriginal);
  assert.deepEqual(calls(), []);

  await target.getByRole('button', { name: '編輯' }).click();
  assert.equal(await field('名稱').inputValue(), 'Fixture target');
  assert.equal(await field('製造商').inputValue(), 'Vendor');
  await field('名稱').fill('Saved target');
  await field('製造商').fill('Saved vendor');
  await edit.getByRole('button', { name: '確定' }).click();
  await edit.waitFor({ state: 'detached' });
  await row('Saved target').getByRole('cell', { name: 'Saved vendor', exact: true }).waitFor();
  assert.equal(await target.count(), 0);
  assert.equal(await other.innerText(), otherOriginal);
  assert.deepEqual(calls().map(r => [r.method, r.path.split('/')[2]]), [
    ['PUT', 'updateAntenna'], ['GET', 'getAntenna'],
  ]);
  console.log('PASS antenna editing opens the selected row, cancels without writes and refreshes only the saved changes');
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE, headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  await installGisEditorAccess(page);
  const requests = [], errors = [];
  let antennas = [];
  const startupScripts = new Set();
  const startupSources = new Set();
  const iconStyles = [];
  let themeRequests = 0;
  let logoutStatus = 200;
  page.on('pageerror', error => errors.push(error.message));
  const recordStartupScript = request => {
    const url = new URL(request.url());
    if (url.origin === origin && url.pathname.endsWith('/indigo-pink.css')) themeRequests++;
    if (url.hostname === 'fonts.googleapis.com' && /Material (?:Icons|Symbols)/.test(url.searchParams.get('family') || '')) {
      iconStyles.push(url.href);
    }
    if (request.resourceType() !== 'script' || url.origin !== origin || startupScripts.has(url.pathname)) return;
    startupScripts.add(url.pathname);
    const map = JSON.parse(fs.readFileSync(path.join(dist, path.basename(url.pathname) + '.map'), 'utf8'));
    for (const source of map.sources) startupSources.add(source);
  };
  page.on('request', recordStartupScript);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), p = url.pathname;
    if (url.origin === origin && !p.startsWith('/api/') && !p.startsWith('/tile/')) return route.continue();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (p.startsWith('/tile/')) return route.fulfill({ headers, contentType: 'image/png', body: png });
    requests.push({ path: p, method: request.method(), body: request.postData() });
    let json = [], status = 200;
    if (p.endsWith('/interpreter')) json = { elements: [] };
    if (p.startsWith('/api/history/')) json = { history: [] };
    if (p === '/api/login') json = { sessionId: 'browser-session', license: { enable_add_delete: 1, enable_ris: 1, enable_cellular: 1, enable_wifi: 1, enable_multi: 1 } };
    if (p === '/api/logout') { json = {}; status = logoutStatus; }
    if (p === '/api/storeTask') json = { taskId: 'resource-project' };
    if (p.includes('/getAntenna/')) json = antennas;
    if (p.includes('/uploadAntenna/')) {
      json = { antennaId: 80 };
      antennas = ['Fixture other', 'Fixture target'].map((antennaName, index) => ({
        antennaID: 79 + index, antennaName, manufacturer: 'Vendor', property: 'customized',
      }));
    }
    if (p.includes('/updateAntenna/')) {
      const form = await new Response(request.postDataBuffer(), {
        headers: { 'Content-Type': request.headers()['content-type'] },
      }).formData();
      const edited = antennas.find(a => a.antennaID === Number(form.get('antennaId')));
      if (edited) {
        edited.antennaName = form.get('antennaName');
        edited.manufacturer = form.get('manufacturer');
      } else status = 404;
    }
    if (p.includes('/addRisProfile/')) json = { profileId: 90 };
    if (p.includes('/getRisRawData/')) json = { rowElement: 0, columnElement: 0, patternRaw: {}, radiationRaw: [] };
    await route.fulfill({ status, headers, json });
  });
  try {
    for (const route of ['/login', ...protectedRoutes, retiredOsmRoute]) {
      await page.goto(origin + route);
      await page.waitForURL(origin + '/login');
      await page.waitForSelector('app-login',{state:'attached'});
      if (route === retiredOsmRoute) {
        console.log('PASS retired /osmscene without a session -> ' + new URL(page.url()).pathname);
      }
    }
    assert.equal(await page.locator('app-top-bar').count(), 0);
    assert.deepEqual([...startupSources].filter(source => /\/components\/(?:top-bar\/|modals\/(?:antenna|pathloss-model|material|ris)-)/.test(source)), [],
      'login and denied routes must not request the top bar or its management dialogs');
    assert.deepEqual([...startupSources].filter(source => /node_modules\/@angular\/(?:material|cdk)\//.test(source)), [],
      'login and denied routes must not download Angular Material or CDK JavaScript');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--mat-ripple-color').trim()), '',
      'login starts without the Material theme');
    assert.equal(themeRequests, 0, 'the anonymous routes never request the vendor theme');
    assert.deepEqual(iconStyles, [], 'anonymous routes must not need external icon fonts');
    await page.locator('input[name=userId]').fill('fixture-user');
    await page.locator('input[name=key]').fill('fixture-password');
    await page.locator('button[type=submit]').click();
    await page.waitForURL(origin + '/project/new');
    await verifyTopbar(page);
    assert.equal(themeRequests, 1, 'the signed-in page fetches the theme once');
    assert.deepEqual(iconStyles, [], 'the top bar works without external icon styles');
    const icons = page.locator('app-top-bar .topbar-icon');
    assert.ok(await icons.count() >= 2);
    assert.ok(await icons.evaluateAll(rows => rows.every(el =>
      [getComputedStyle(el), getComputedStyle(el,'::before')].some(s =>
        [s.maskImage, s.backgroundImage].some(url => url.includes('url(') && (!url.includes('http') || url.includes(location.origin)))))));
    await page.reload(); await page.waitForSelector('app-new-project',{state:'attached'});
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.son_auth_state).userId), 'fixture-user');
    page.off('request', recordStartupScript);
    const startup = [...startupSources];
    assert.ok(startup.some(source => source.endsWith('/top-bar.component.ts')), 'the signed-in project list loads the top bar');
    for (const name of ['material/fesm2022/button', 'material/fesm2022/icon', 'material/fesm2022/dialog', 'cdk/fesm2022/overlay']) {
      assert.ok(startup.some(source => source.includes('/@angular/' + name + '.mjs')), name);
    }
    assert.equal(startup.some(source => source.includes('@babylonjs/core/scene.js')), false,
      'Login, guarded redirects and the project list should start without downloading the Babylon scene engine');
    assert.equal(startup.some(source => source.includes('node_modules/xlsx/xlsx.mjs')), false,
      'Login and the project list should not download the spreadsheet parser');
    console.log('PASS protected old URLs redirect to login; login and reload preserve canonical session');

    await mutate(page, 'app-top-bar', 'c.openAntennaManage()');
    await page.waitForSelector('app-antenna-manage-modal',{state:'attached'});
    await page.waitForFunction(() => !window.ng.getComponent(document.querySelector('app-antenna-manage-modal')).loadingList);
    assert.deepEqual(await mutate(page, 'app-antenna-manage-modal', 'return [c.systemRows.length,c.customRows.length]'), [0, 0]);
    await mutate(page, 'app-antenna-manage-modal', 'c.addOpen=true');
    await page.waitForSelector('app-antenna-add-modal',{state:'attached'});
    await mutate(page, 'app-antenna-add-modal', "c.form.patchValue({name:'Antenna',vendor:'Vendor',model:'Model',count:4,freqStartMHz:'4800',freqEndMHz:'4900'});c.syncDraftFromForm()");
    const antennaInput = page.locator('app-antenna-add-modal input[type=file]');
    await antennaInput.setInputFiles(path.join(assets, 'gltf/templates/ITRI_antenna_template_2G04X6B_20240708.xlsx'));
    await waitParsed(page, 'app-antenna-add-modal');
    assert.deepEqual(await mutate(page, 'app-antenna-add-modal', 'return [c.fileValidated,c.draft.count,c.draft.freqStartMHz,c.draft.freqEndMHz]'), [true, 4, '4800', '4900']);
    const fresh = X.readFile(path.join(assets, 'templates/ITRI_antenna_template.xlsx'));
    const sheet = fresh.Sheets[fresh.SheetNames[0]];
    sheet.B1 = { t: 's', v: 'ANT1' }; sheet.B2 = { t: 'n', v: 4850 };
    await mutate(page, 'app-antenna-add-modal', "c.form.patchValue({count:1,freqStartMHz:'4850',freqEndMHz:'4850'});c.syncDraftFromForm()");
    await antennaInput.setInputFiles({ name: 'new-template.xls', mimeType: 'application/vnd.ms-excel', buffer: X.write(fresh, { type: 'buffer', bookType: 'xls' }) });
    await waitParsed(page, 'app-antenna-add-modal');
    assert.equal(await mutate(page, 'app-antenna-add-modal', 'return c.fileValidated'), true);
    assert.deepEqual(await mutate(page,'app-antenna-add-modal','return {valid:c.form.valid,value:c.form.value}'),{valid:true,value:{name:'Antenna',type:'指向',network:'5G',freqStartMHz:'4850',freqEndMHz:'4850',count:1,vendor:'Vendor',model:'Model'}});
    await page.locator('app-antenna-add-modal button.primary-btn').click();
    await page.waitForFunction(() => !document.querySelector('app-antenna-add-modal'));
    await page.waitForFunction(()=>!window.ng.getComponent(document.querySelector('app-antenna-manage-modal')).uploading);
    assert.ok(requests.find(r => r.path.includes('/uploadAntenna/') && r.body.includes('[4850,4850]') && r.body.includes('name="sha256sum"')));
    await dismiss(page);
    await verifyAntennaEditing(page, requests);
    await mutate(page, 'app-top-bar', 'c.closeAntennaManage();c.openRisManage()');
    await page.waitForSelector('app-ris-manage-modal',{state:'attached'});
    await page.waitForFunction(() => !window.ng.getComponent(document.querySelector('app-ris-manage-modal')).loadingList);
    assert.equal(await mutate(page, 'app-ris-manage-modal', 'return c.currentRows.length'), 0);
    console.log('PASS empty antenna/RIS lists; real file inputs accept shipped legacy and new XLS antenna; upload retains metadata/hash');

    const risBook = X.readFile(path.join(assets, 'templates/ITRI_RIS_Profile_template.xlsx'));
    const risSheet = risBook.Sheets[risBook.SheetNames[0]];
    let rows=0,cols=0;
    while(risSheet[`B${9+rows}`]?.t==='n')rows++;
    while(risSheet[X.utils.encode_cell({r:7,c:2+cols})]?.t==='n')cols++;
    await mutate(page, 'app-ris-manage-modal', 'c.addOpen=true');
    await page.waitForSelector('app-ris-add-modal',{state:'attached'});
    await mutate(page, 'app-ris-add-modal', `c.step=2;c.draft.elemCountX='${cols}';c.draft.elemCountY='${rows}'`);
    const risInput = page.locator('app-ris-add-modal input[type=file]');
    await risInput.setInputFiles(path.join(assets, 'templates/ITRI_RIS_Profile_template.xlsx'));
    await waitParsed(page, 'app-ris-add-modal');
    assert.deepEqual(await mutate(page, 'app-ris-add-modal', 'return [c.selectedFileName,c.draft.profileName,c.draft.refEl]'), ['ITRI_RIS_Profile_template.xlsx', 'Profile1', '0']);
    X.utils.book_append_sheet(risBook,X.utils.aoa_to_sheet([['legacy instructions']]),'ReadMe');
    risBook.SheetNames.unshift(risBook.SheetNames.pop());
    const risXls=X.write(risBook,{type:'buffer',bookType:'xls'});
    await risInput.setInputFiles({name:'legacy-ris.xls',mimeType:'application/vnd.ms-excel',buffer:risXls});
    await waitParsed(page,'app-ris-add-modal');
    assert.equal(await mutate(page,'app-ris-add-modal','return c.draft.profileName'),'Profile1');
    assert.equal(await mutate(page,'app-ris-add-modal','return c.selectedFileName'),'legacy-ris.xls');
    await mutate(page, 'app-ris-add-modal', "c.draft.elemCountX='1'");
    await risInput.setInputFiles({name:'wrong-size.xlsx',mimeType:'application/octet-stream',buffer:X.write(risBook,{type:'buffer',bookType:'xlsx'})});
    await waitParsed(page, 'app-ris-add-modal');
    assert.equal(await mutate(page, 'app-ris-add-modal', 'return c.selectedFileName'), '');
    await dismiss(page);
    await mutate(page, 'app-ris-manage-modal', "c.addOpen=false;c.configTarget={risID:50,risName:'Fixture'};c.configManageOpen=true");
    await page.waitForSelector('app-ris-config-manage-modal',{state:'attached'});
    await mutate(page, 'app-ris-config-manage-modal', 'c.configAddOpen=true');
    await page.waitForSelector('app-ris-config-add-modal',{state:'attached'});
    // Legacy catalog without dimensions is accepted. A declared size must still be enforced.
    await mutate(page,'app-ris-config-add-modal','c.elementNumber=['+cols+','+(rows+1)+']');
    await page.locator('app-ris-config-add-modal input[type=file]').setInputFiles({name:'bad-rows.xls',mimeType:'application/vnd.ms-excel',buffer:risXls});
    await waitParsed(page,'app-ris-config-add-modal');
    const wrongRows=await mutate(page,'app-ris-config-add-modal','return [c.pendingRawData,c.parseError]');
    assert.equal(wrongRows[0],null);
    assert.match(wrongRows[1],new RegExp('列.*'+(rows+1)+'.*'+rows));
    await dismiss(page);
    await mutate(page,'app-ris-config-add-modal','c.elementNumber=undefined');
    await page.locator('app-ris-config-add-modal input[type=file]').setInputFiles({name:'legacy-ris.xls',mimeType:'application/vnd.ms-excel',buffer:risXls});
    await waitParsed(page, 'app-ris-config-add-modal');
    assert.deepEqual(await mutate(page, 'app-ris-config-add-modal', 'return [c.draft.name,c.pendingRawData.rowElement,c.pendingRawData.columnElement]'),['Profile1',rows,cols]);
    await page.locator('app-ris-config-add-modal button.primary-btn').click();
    await page.waitForFunction(()=>!document.querySelector('app-ris-config-add-modal'));
    assert.ok(requests.find(r=>r.path.includes('/addRisProfile/')&&r.body.includes('legacy-ris.xls')&&r.body.includes('name="sha256sum"')));
    await dismiss(page);
    await mutate(page,'app-ris-config-manage-modal',"c.configEditTarget={profileID:90,name:'Profile1'};c.configEditOpen=true");
    await page.waitForSelector('app-ris-config-edit-modal',{state:'attached'});
    await page.locator('app-ris-config-edit-modal input[type=file]').setInputFiles({name:'legacy-ris.xls',mimeType:'application/vnd.ms-excel',buffer:risXls});
    await waitParsed(page,'app-ris-config-edit-modal');
    assert.deepEqual(await mutate(page,'app-ris-config-edit-modal','return [c.pendingRawData.rowElement,c.pendingRawData.columnElement,c.parseError]'),[rows,cols,null]);
    await mutate(page,'app-ris-config-edit-modal','c.elementNumber=['+(cols+1)+','+rows+']');
    await page.locator('app-ris-config-edit-modal input[type=file]').setInputFiles({name:'bad-columns.xls',mimeType:'application/vnd.ms-excel',buffer:risXls});
    await waitParsed(page,'app-ris-config-edit-modal');
    const wrongCols=await mutate(page,'app-ris-config-edit-modal','return [c.pendingRawData,c.parseError]');
    assert.equal(wrongCols[0],null);
    assert.match(wrongCols[1],new RegExp('欄.*'+(cols+1)+'.*'+cols));
    console.log('PASS all three RIS dialogs share bounded matrix parsing; dimensions reject mismatch; leading-sheet XLS works and uploads');

    await page.goto(origin+'/project/new'); await page.waitForSelector('app-new-project',{state:'attached'});
    await page.evaluate(()=>{
      const c=window.ng.getComponent(document.querySelector('app-new-project'));
      c.draft.setProjectMeta({projectName:'Resources',networkType:'5G',fieldMapSource:'gis',band:'n78',fieldSize:{length:250,width:250,height:15}});
      c.onCommittedFromPicker({provider:'osm',zoom:17,committedAtISO:new Date().toISOString(),bbox:{south:24.7735,west:121.0438,north:24.7757,east:121.0462}});
    });
    await page.waitForFunction(()=>window.__editScene?.storedTaskId&&window.__editScene?.floorMesh&&!window.__editScene.loading,null,{timeout:30000});
    const ids=await page.evaluate(async()=>{
      const c=window.__editScene;
      const row=c.fieldDomainStore.addIntelligentPanel({x:0,y:0,z:0,position:{x:0,y:0,z:0},objectName:'resource-fixture'});
      let error='';try{await c.projectTasks.storePayload();}catch(e){error=e.message;}
      c.fieldDomainStore.updateIntelligentPanel(row.id,{risID:701,risId:701,profileID:702,profileId:702});
      const saved=await c.projectTasks.storePayload();
      return {error,ids:saved.risList.defaultRis.map(r=>[r.risId,r.profileId])};
    });
    assert.match(ids.error,/目錄為空/);assert.deepEqual(ids.ids,[[701,702]]);
    console.log('PASS empty RIS catalog blocks missing IDs; historical RIS/profile IDs survive empty current catalog');

    await verifyTopbar(page);
    await verifyEditorSaveDialog(page, 'app-edit-scene');
    await page.getByRole('button', { name: '回專案列表' }).click();
    await page.getByRole('button', { name: '新增專案' }).click();
    await page.getByPlaceholder('輸入名稱').fill('GLB Topbar');
    await page.getByLabel('上傳 GLB 檔案').check();
    await page.locator('input[type=file]').setInputFiles(path.join(assets, 'models', 'office_chair.glb'));
    await page.getByText(/已依 GLB 自動帶入場域尺寸/).waitFor();
    await page.getByRole('button', { name: '確認', exact: true }).click();
    await page.waitForURL(origin + '/GLBmap');
    await page.locator('app-glbmap canvas').first().waitFor();
    await page.locator('app-glbmap .loading-overlay').waitFor({ state: 'detached' });
    await verifyTopbar(page);
    await verifyEditorSaveDialog(page, 'app-glbmap');

    for(const [url,selector,expected] of [
      ['/GLBmap','app-new-project','/project/new'], ['/editscene','app-new-project','/project/new'],
      [retiredOsmRoute,'app-new-project','/project/new'], ['/map-test','app-map-test','/map-test'],
      ['/result','app-compute-result','/result'],
      ['/unknown-old-url','app-new-project','/project/new'],
    ]){
      await page.goto(origin+url);await page.waitForURL(origin+expected, { timeout: 10000 });await page.waitForSelector(selector,{state:'attached'});
      assert.equal(await page.locator('app-top-bar').count(), 1, `one signed-in top bar at ${expected}`);
      if (url === retiredOsmRoute) {
        console.log('PASS retired /osmscene with a session -> ' + new URL(page.url()).pathname);
      }
      if (url === '/map-test') {
        await page.locator('app-map-test .leaflet-container').waitFor({ state: 'visible' });
        await page.locator('app-map-test canvas#renderCanvas').waitFor({ state: 'visible' });
        console.log('PASS /map-test renders the Leaflet map and Babylon canvas');
      }
    }
    await page.goto(origin+'/project/new');await page.waitForSelector('app-new-project',{state:'attached'});
    logoutStatus=500;
    await page.locator('button[aria-label="登出"]').click();
    await page.locator('mat-dialog-container button').filter({hasText:'登出'}).click();
    await page.waitForURL(origin+'/login');
    assert.deepEqual(await page.evaluate(()=>['son_auth_state','son_session','sessionId','session','__sonSession'].map(k=>localStorage.getItem(k))),[null,null,null,null,null]);
    assert.equal(await page.evaluate(()=>window.__sonSession),undefined);
    await page.reload();await page.waitForSelector('app-login',{state:'attached'});
    await page.evaluate(()=>localStorage.setItem('son_session','legacy-browser'));
    await page.goto(origin+'/result');await page.waitForSelector('app-compute-result',{state:'attached'});
    assert.deepEqual(await page.evaluate(()=>{const s=JSON.parse(localStorage.son_auth_state);return [s.sessionId,s.license.enable_add_delete];}),['legacy-browser',0]);
    await page.goto(origin+'/project/new');await page.waitForSelector('app-new-project',{state:'attached'});
    logoutStatus=200;
    await page.locator('button[aria-label="登出"]').click();
    await page.locator('mat-dialog-container button').filter({hasText:'登出'}).click();
    await page.waitForURL(origin+'/login');
    await page.goto(origin+'/result');await page.waitForURL(origin+'/login');
    console.log('PASS authenticated direct old URLs; legacy credential migration; successful/failed logout clears every compatibility entry');
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.log(await page.evaluate(()=>({dialogs:[...document.querySelectorAll("mat-dialog-container")].map(e=>e.textContent),body:document.body.innerText.slice(-1500)})));
    throw error;
  } finally {await page.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
