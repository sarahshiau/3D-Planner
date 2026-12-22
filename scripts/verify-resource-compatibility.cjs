const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const X = require('xlsx');
const { of, Subject, BehaviorSubject, firstValueFrom, throwError } = require('rxjs');
const root = path.resolve(__dirname, '..');
const bundled = require('esbuild').buildSync({
  stdin: { contents: [
    "import '@angular/compiler';",
    "export * from './src/app/utils/ris-excel.util';",
    "export * from './src/app/utils/antenna-excel.util';",
    "export * from './src/app/utils/resource-catalog.util';",
    "export * from './src/app/utils/auth-storage.util';",
    "export { ResourceCatalogService } from './src/app/services/resource-catalog.service';",
    "export { PathLossModelService } from './src/app/services/pathloss-model.service';",
    "export { RisAddModalComponent } from './src/app/components/modals/ris-add-modal/ris-add-modal.component';",
    "export { RisConfigAddModalComponent } from './src/app/components/modals/ris-config-add-modal/ris-config-add-modal.component';",
    "export { RisConfigEditModalComponent } from './src/app/components/modals/ris-config-edit-modal/ris-config-edit-modal.component';",
    "export { RisService } from './src/app/services/ris.service';",
    "export { AuthService } from './src/app/services/auth.service';",
    "export { AntennaService } from './src/app/services/antenna.service';",
    "export { AntennaPatternXlsxService } from './src/app/services/antenna-pattern/antenna-pattern-xlsx.service';",
  ].join('\n'), resolveDir: root },
  absWorkingDir: root, tsconfigRaw: { compilerOptions: { experimentalDecorators: true, baseUrl: '.' } },
  platform: 'node', target: 'es2022', format: 'cjs', bundle: true, write: false, external: ['rxjs', 'rxjs/operators'],
}).outputFiles[0];
const loaded = { exports: {} };
new Function('module', 'exports', 'require', bundled.text)(loaded, loaded.exports, require);
const api = loaded.exports;
const asset = p => X.readFile(path.join(root, 'src/assets', p));

test('antenna management and editing have no mutual TypeScript imports, including types', () => {
  const ts = require('typescript');
  const imports = (modal) => {
    const source = path.join(root, 'src/app/components/modals', modal, modal + '.component.ts');
    return ts.preProcessFile(fs.readFileSync(source, 'utf8')).importedFiles
      .map(({ fileName }) => path.posix.basename(fileName, '.ts'));
  };
  const manageImportsEdit = imports('antenna-manage-modal').includes('antenna-edit-modal.component');
  const editImportsManage = imports('antenna-edit-modal').includes('antenna-manage-modal.component');
  assert.ok(!(manageImportsEdit && editImportsManage), 'antenna manage and edit components import each other');
});

function file(wb, bookType = 'xlsx') { return new File([X.write(wb, { type: 'buffer', bookType })], `fixture.${bookType}`); }
function storage(entries = {}) {
  const data = new Map(Object.entries(entries));
  return { getItem: key => data.get(key) ?? null, setItem: (k, v) => data.set(k, v), removeItem: key => data.delete(key), data };
}

test('RIS actual template has finite matrix, preserves zero, supports xls/xlsx and a leading instruction sheet', async () => {
  const wb = asset('templates/ITRI_RIS_Profile_template.xlsx');
  const parsed = api.parseRisWorkbook(wb);
  assert.ok(parsed.rowElement > 0 && parsed.rowElement < 100);
  assert.ok(parsed.columnElement > 0 && parsed.columnElement < 100);
  assert.equal(parsed.patternRaw['0'][0], 0);
  assert.equal(parsed.meta.thetaRefDeg, 0);
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['instructions']]), 'ReadMe');
  wb.SheetNames.unshift(wb.SheetNames.pop());
  for (const type of ['xls', 'xlsx']) {
    const loaded = X.read(await file(wb, type).arrayBuffer(), { type: 'array' });
    assert.deepEqual(api.parseRisWorkbook(loaded), parsed);
  }
});

test('RIS missing data fails; worksheet notes and blanks never extend the numeric matrix', () => {
  const wb = asset('templates/ITRI_RIS_Profile_template.xlsx');
  const ws = wb.Sheets[wb.SheetNames[0]];
  const old = api.parseRisWorkbook(wb);
  delete ws.B5;
  assert.throws(() => api.parseRisWorkbook(wb), /角度/);
  ws.B5 = { t: 'n', v: 0 };
  delete ws.C9;
  assert.throws(() => api.parseRisWorkbook(wb), /矩陣/);
  assert.throws(() => api.parseRisWorkbook({ SheetNames: [], Sheets: {} }), /範本/);
  assert.ok(old.rowElement * old.columnElement < 1000000);
  const oversized = asset('templates/ITRI_RIS_Profile_template.xlsx');
  const huge = oversized.Sheets[oversized.SheetNames[0]];
  for (let i=0;i<1001;i++) {
    huge[X.utils.encode_cell({r:7,c:2+i})]={t:'n',v:i};
    huge[X.utils.encode_cell({r:8+i,c:1})]={t:'n',v:i};
  }
  huge['!ref']='A1:ALQ1010';
  assert.throws(()=>api.parseRisWorkbook(oversized),/1000000/);
});

test('antenna new filled template, shipped legacy 12-sheet template and sheet-name fallback agree on metadata', async () => {
  const blank = asset('templates/ITRI_antenna_template.xlsx');
  assert.equal(api.parseAntennaWorkbookMetadata(blank).ok, false);
  const sheet = blank.Sheets[blank.SheetNames[0]];
  sheet.B1 = { t: 's', v: 'ANT1' }; sheet.B2 = { t: 'n', v: 4850 };
  for (const type of ['xls', 'xlsx']) {
    const result = await api.parseAntennaFileMetadata(file(blank, type));
    assert.deepEqual(result.metadata, { portNames: ['ANT1'], freqStartMHz: 4850, freqEndMHz: 4850 });
  }
  const legacy = api.parseAntennaWorkbookMetadata(asset('gltf/templates/ITRI_antenna_template_2G04X6B_20240708.xlsx'));
  assert.deepEqual(legacy.metadata, { portNames: ['Port 1', 'Port 2', 'Port 3', 'Port 4'], freqStartMHz: 4800, freqEndMHz: 4900 });
  const fallback = { SheetNames: ['ANT1_4800', 'port2-4900'], Sheets: { ANT1_4800: {}, 'port2-4900': {} } };
  assert.deepEqual(api.parseAntennaWorkbookMetadata(fallback).metadata, { portNames: ['ANT1', 'Port-2'], freqStartMHz: 4800, freqEndMHz: 4900 });
});

test('antenna upload retains original file and SHA, metadata comes from the same parser as the dialog', async () => {
  const requests = [];
  const service = new api.AntennaService({ post: (url, body) => { requests.push({ url, body }); return of({}); } }, { getSessionInfo: () => 'session' });
  const input = file(asset('gltf/templates/ITRI_antenna_template_2G04X6B_20240708.xlsx'));
  await firstValueFrom(service.uploadAntenna('session', { antennaName: 'fixture', antennaType: 'Directional', freqStartMHz: 1, freqEndMHz: 2, ports: 99, protocol: 'WiFi' }, input, 'fixed-sha'));
  const body = requests[0].body;
  assert.ok(requests[0].url.endsWith('/uploadAntenna/session'));
  assert.equal(body.get('band'), '[4800,4900]'); assert.equal(body.get('ports'), '4');
  assert.equal(body.get('sha256sum'), 'fixed-sha'); assert.equal(body.get('protocol'), 'Wi-Fi');
  assert.deepEqual(Buffer.from(await body.get('file').arrayBuffer()), Buffer.from(await input.arrayBuffer()));
});

test('catalog uses API IDs only, skips invalid entries, preserves protocol selection and handles empty/error/abort/account replacement', async () => {
  let session = 's', mode = 'normal'; const urls = [];
  const http = { get: url => {
    urls.push(url);
    if (mode === 'error') return throwError(() => Error('offline'));
    if (mode === 'empty') return of([]);
    return of({ data: url.includes('getRisProfiles') ? [{ profileId: 51, risId: 50 }] : [{ id: 0 }, { id: 50 }] });
  } };
  const catalog = new api.ResourceCatalogService(http, { getSessionInfo: () => session });
  assert.deepEqual(await catalog.defaultRis(), { risID: 50, profileID: 51 });
  assert.ok(urls[1].endsWith('/getRisProfiles/50/s'));
  mode = 'empty'; assert.deepEqual(await catalog.defaultRis(), { risID: null, profileID: null });
  mode = 'error'; await assert.rejects(catalog.defaultRis(), /offline/);
  session = ''; assert.deepEqual(await catalog.defaultRis(), { risID: null, profileID: null });
  const late = new Subject(); session = 'old'; http.get = () => late;
  const changed = catalog.defaultRis(); session = 'new'; late.next([{ id: 999 }]);
  await assert.rejects(changed, /登入狀態/);
  const signal = new AbortController(); const cancelled = catalog.defaultRis(signal.signal); signal.abort();
  await assert.rejects(cancelled);
  assert.equal(api.selectDefaultAntenna([]), null);
  const antennas = [{ antennaID: 1, antennaName: '5G', user: 'user' }, { antennaID: 2, antennaName: '5G system', property: 'default' }];
  assert.equal(api.selectDefaultAntenna(antennas).antennaID, 2);
});

test('auth canonical state wins; legacy keys restore with zero permissions; malformed primary never revives stale aliases', () => {
  const canonical = { userId: 'user', sessionId: 'current', license: { enable_wifi: '1', enable_ris: 0 } };
  const state = api.readAuthState(storage({ son_auth_state: JSON.stringify(canonical), son_session: 'stale' }), 'stale-window');
  assert.equal(state.sessionId, 'current'); assert.equal(state.license.enable_wifi, 1);
  for (const key of ['son_session', 'sessionId', 'session', '__sonSession']) {
    const old = api.readAuthState(storage({ [key]: ' legacy ' }));
    assert.equal(old.sessionId, 'legacy'); assert.equal(old.license.enable_add_delete, 0);
  }
  for (const primary of ['bad json', 'null', '{"sessionId":{}}']) {
    assert.equal(api.readAuthState(storage({ son_auth_state: primary, son_session: 'stale' })), null);
  }
});

test('login reload, logout HTTP error, and late login cannot retain or resurrect old credentials', async () => {
  global.localStorage = storage(); global.window = {};
  let loginResponse = of({ sessionId: 'signed-in', license: { enable_ris: 1 } });
  const requests = [];
  const http = { post: (url, body) => { requests.push({ url, body }); return url.endsWith('/login') ? loginResponse : throwError(() => Error('logout offline')); } };
  const auth = new api.AuthService(http);
  await firstValueFrom(auth.login({ id: 'user', key: 'password' }));
  const reload = new api.AuthService(http);
  assert.equal(reload.getSessionInfo(), 'signed-in'); assert.equal(reload.canUseRis(), true);
  await assert.rejects(firstValueFrom(reload.logout()), /logout offline/);
  assert.equal(JSON.parse(requests.at(-1).body).sessionId, 'signed-in');
  assert.equal(reload.isAuthenticated(), false); assert.equal(localStorage.data.size, 0); assert.equal(window.__sonSession, undefined);
  const late = new Subject(); loginResponse = late; auth.login({ id: 'late', key: 'p' }).subscribe();
  auth.clearState(); late.next({ sessionId: 'too-late', license: { enable_ris: 1 } });
  assert.equal(auth.isAuthenticated(), false); assert.equal(localStorage.data.size, 0);
});

test('antenna default pattern template downloads once', async () => {
  const buffer = fs.readFileSync(path.join(root, 'src/assets/gltf/templates/ITRI_antenna_template_2G04X6B_20240708.xlsx'));
  let calls = 0;
  const service = new api.AntennaPatternXlsxService({ get: () => { calls++; return of(buffer); } });
  const parsed = await service.loadDefaultTemplate();
  assert.equal(calls, 1); assert.ok(parsed.horizontal); assert.ok(parsed.vertical);
});


test('all RIS import dialogs ignore a slower previous file and late completion after destruction', async () => {
  const meta = name => ({ profileName:name,phiIncDeg:[0,1],thetaIncDeg:[0,1],phiRefDeg:0,thetaRefDeg:0,refCoefficientDb:0 });
  const parsed = name => ({ rowElement:1,columnElement:1,patternRaw:{0:[0]},radiationRaw:[],meta:meta(name) });
  const alert = { info:()=>{},error:()=>{} };
  for (const create of [
    parser=>new api.RisAddModalComponent(alert,parser),
    parser=>new api.RisConfigAddModalComponent(alert,parser),
    parser=>new api.RisConfigEditModalComponent({},parser,alert),
  ]) {
    let release;
    const parser={parse:f=>f.name==='slow.xlsx'?new Promise(resolve=>release=resolve):Promise.resolve(parsed('current'))};
    const c=create(parser);
    c.draft.elemCountX='1';c.draft.elemCountY='1';c.sha256Hex=async()=>'hash';
    const event=name=>({target:{files:[new File(['fixture'],name)],value:name}});
    const first=c.onFileSelected(event('slow.xlsx'));
    await c.onFileSelected(event('current.xlsx'));
    release(parsed('obsolete'));await first;
    assert.equal(c.selectedFile.name,'current.xlsx');
    assert.equal(c.pendingRawData?.meta.profileName??c.draft.profileName??c.draft.name,'current');
    const late=c.onFileSelected(event('slow.xlsx'));
    c.ngOnDestroy();release(parsed('destroyed'));await late;
    assert.notEqual(c.pendingRawData?.meta.profileName,'destroyed');
    assert.notEqual(c.draft.profileName??c.draft.name,'destroyed');
  }
});

test('F12 prevents an invalid replacement id from accidentally creating a new path loss model', async () => {
  const uploads = [];
  const service = new api.PathLossModelService({
    post: (_url, data) => {
      uploads.push(data.getAll('id'));
      return of({ id: 27, msg: 'saved' });
    },
  }, {});
  const upload = { file: new File(['test'], 'test.xlsx'), name: 'Model', sha256sum: 'a'.repeat(64), property: 'customized' };
  for (const id of [undefined, null, 0, -1, '05', 2.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(service.calculateFromFile('s', { ...upload, id }), /Invalid path loss model id/);
  }
  await service.calculateFromFile('s', { ...upload, id: 27 });
  await service.calculateFromFile('s', upload);
  assert.deepEqual(uploads, [['27'], []]);
});

test('F31 addRis supplies the model id and a message-only update returns that same id', async () => {
  const auth = { state$: new BehaviorSubject({ sessionId: 's' }), getSessionInfo: () => 's' };
  const writes = [];
  const service = new api.RisService({
    post: () => of({ status: 200, body: JSON.stringify({ id: 72, msg: 'created' }) }),
    put: (url, body) => {
      writes.push([url, JSON.parse(body)]);
      return of({ msg: 'updated' });
    },
  }, auth);
  const created = await firstValueFrom(service.add({ risName: 'Added' }));
  assert.equal(created.risID, 72);
  const update = { id: created.risID, risName: 'Edited' };
  assert.equal(await firstValueFrom(service.updateRisOnApi(update)), 72);
  assert.equal(writes.length, 1);
  assert.ok(writes[0][0].endsWith('/api/updateRis/s'));
  assert.deepEqual(writes[0][1], { id: 72, risName: 'Edited' });
  for (const id of [undefined, null, 0, -1, NaN, 0.5, '72']) {
    await assert.rejects(firstValueFrom(service.updateRisOnApi({ ...update, id })), /invalid id/);
  }
  assert.equal(writes.length, 1, 'no invalid id can reach updateRis');
});

test('RIS catalog cache clears on logout and discards old account success or error responses', async () => {
  const state$=new BehaviorSubject({sessionId:'old'});
  const auth={state$,getSessionInfo:()=>state$.value?.sessionId??''};
  const late=new Subject();
  let response=late;
  const service=new api.RisService({get:()=>response},auth);
  assert.equal(service.risApiCatalog.length,0);
  service.loadRisListFromApi().subscribe();
  state$.next({sessionId:'new'});
  response=of([{id:70,risName:'new account'}]);
  await firstValueFrom(service.loadRisListFromApi());
  late.next([{id:10,risName:'old account'}]);
  assert.equal(service.risApiCatalog[0].risID,70);
  const previousError=console.error;console.error=()=>{};
  try{late.error(Error('old account response failed'));}finally{console.error=previousError;}
  assert.equal(service.risApiCatalog[0].risID,70);
  state$.next(null);
  assert.deepEqual(service.risApiCatalog,[]);
});
