const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, captureFailure } = require('./browser-ci/evidence.cjs');
const dist = path.resolve(__dirname, process.env.PLANNER_BROWSER_DIST || '../dist/digital-twin-ui');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpX8AAAAASUVORK5CYII=', 'base64');
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg','.glb':'model/gltf-binary'};
const server = http.createServer((req,res)=>{
  const file=path.resolve(dist,'.'+new URL(req.url,'http://localhost').pathname);
  if(file!==dist&&!file.startsWith(dist+path.sep)) return res.writeHead(404).end();
  const actual=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(dist,'index.html');
  res.setHeader('Content-Type',mime[path.extname(actual)]??'application/octet-stream');
  fs.createReadStream(actual).pipe(res);
});
const near=(actual,expected,tolerance=.02)=>assert.ok(Math.abs(actual-expected)<tolerance,actual+' != '+expected);
const bboxA={south:24.7735,west:121.0438,north:24.775,east:121.0454};
const bboxB={south:24.7801,west:121.0525,north:24.7813,east:121.0541};

function osm(bbox){
  const dx=bbox.east-bbox.west,dy=bbox.north-bbox.south;
  const building=(id,points,tags={})=>({
    type:'way',id,tags:{building:'yes',...tags},
    geometry:[...points,points[0]].map(([x,y])=>({lon:bbox.west+x*dx,lat:bbox.south+y*dy})),
  });
  return {elements:[
    building(101,[[-.2,.2],[.3,.2],[.3,.8],[-.2,.8]],{height:'9'}),
    building(102,[[-.1,.1],[.85,.1],[.85,.3],[.65,.3],[.65,.7],[-.1,.7]],{'building:levels':'3'}),
    building(103,[[.7,.75],[.9,.75],[.9,.95],[.7,.95]]),
    building(104,[[-3,-3],[-2,-3],[-2,-2],[-3,-2]]),
  ]};
}
function queryBounds(req){
  const query=new URLSearchParams(req.postData()).get('data')??'';
  const match=query.match(/way\["building"\]\(([^)]+)\)/);
  if(!match)throw Error('No OSM query bbox');
  const [south,west,north,east]=match[1].split(',').map(Number);
  return {south,west,north,east};
}

async function fixture(browser,origin,extraLicense={}){
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  await installGisEditorAccess(page);
  const state={hold:null,fail:0,queries:[],stores:[],history:null},errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.log('Page error',error.message);});
  await page.addInitScript(extraLicense=>localStorage.setItem('son_auth_state',JSON.stringify({
    userId:'map-fixture',sessionId:'fixture',
    license:{enable_add_delete:1,enable_cellular:1,enable_wifi:1,enable_multi:1,...extraLicense},
  })),extraLicense);
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname;
    if(url.origin===origin&&!p.startsWith('/api/'))return route.continue();
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
    if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.hostname==='tile.openstreetmap.org')return route.fulfill({headers,contentType:'image/png',body:png});
    let json={};
    if(p.endsWith('/interpreter')){
      const bbox=queryBounds(req);
      state.queries.push(bbox);
      if(state.hold&&bbox.west===bboxA.west)await state.hold;
      if(state.fail>0){state.fail--;return route.fulfill({status:504,headers,json:{message:'fixture gateway timeout'}});}
      json=osm(bbox);
    }
    if(p.startsWith('/api/history/'))json={history:[]};
    if(p.startsWith('/api/historyDetail/'))json=state.history;
    if(p.startsWith('/api/getObstacle/'))json=[
      {id:1,name:'Vegetation',decayCoefficient:4},
      {id:2,name:'Reinforced concrete',decayCoefficient:12},
      {id:9,name:'Fixture glass',decayCoefficient:6.25},
    ];
    if(p==='/api/storeTask'){
      const body=req.postDataJSON();
      state.stores.push(body);
      json={taskId:body.action==='update'?body.taskId:state.createId??'map-project'};
    }
    try{await route.fulfill({status:200,headers,json});}
    catch(error){if(!String(error).includes('closed')&&!String(error).includes('Invalid InterceptionId'))throw error;}
  });
  return {page,state,errors};
}
async function openPicker(page,origin){
  await page.goto(origin+'/project/new');
  await page.waitForSelector('app-new-project');
  await page.getByRole('button', { name: '新增專案', exact: true }).click();
  await page.getByPlaceholder('輸入名稱').fill('Map export fixture');
  await page.getByRole('radio', { name: '5G', exact: true }).check();
  await page.getByRole('radio', { name: 'n78', exact: true }).check();
  await page.getByRole('radio', { name: '使用 GIS 地圖', exact: true }).check();
  await page.getByRole('button', { name: '確認', exact: true }).click();
  await page.waitForFunction(()=>{
    const h=document.querySelector('app-map-picker'),c=h&&window.ng.getComponent(h);
    return !!c?.previewScene;
  });
}
async function selectBBox(page,bbox){
  await page.evaluate(bbox=>{
    const c=window.ng.getComponent(document.querySelector('app-map-picker'));
    c.applyBBoxChange(bbox);
    c.onConfirmPreview();
  },bbox);
}
async function waitPreview(page){
  await page.waitForFunction(()=>{
    const c=window.ng.getComponent(document.querySelector('app-map-picker'));
    return c.previewStatus==='success'&&c.previewReady;
  },null,{timeout:30000});
}
async function validatePreview(page,bbox){
  const view=await page.evaluate(()=>{
    const c=window.ng.getComponent(document.querySelector('app-map-picker'));
    const assets=c.previewAssets;
    assets.ground.computeWorldMatrix(true);
    const box=assets.ground.getBoundingInfo().boundingBox;
    const buildings=c.previewScene.meshes.filter(m=>m.metadata?.osmId);
    return {
      bbox:assets.bbox,rootCount:c.previewScene.transformNodes.filter(n=>n.name==='mapPreviewRoot').length,
      confirm:c.canConfirmMap,
      buildings:buildings.map(m=>{
        m.computeWorldMatrix(true);
        const b=m.getBoundingInfo().boundingBox;
        return {id:m.metadata.osmId,height:m.metadata.baseHeightM,vertices:m.metadata.footprintVertices.length,
          inside:b.minimumWorld.x>=box.minimumWorld.x-.02&&b.maximumWorld.x<=box.maximumWorld.x+.02&&b.minimumWorld.z>=box.minimumWorld.z-.02&&b.maximumWorld.z<=box.maximumWorld.z+.02,
          bottom:b.minimumWorld.y};
      }),
    };
  });
  assert.deepEqual(view.bbox,bbox);
  assert.equal(view.rootCount,1);
  assert.equal(view.confirm,true);
  assert.deepEqual(view.buildings.map(x=>[x.id,x.height]),[['way/101',9],['way/102',9],['way/103',12]]);
  assert.equal(view.buildings[1].vertices,6);
  assert.ok(view.buildings.every(x=>x.inside));
  view.buildings.forEach(x=>near(x.bottom,0,.0001));
}
async function readGlb(download){
  const stream=await download.createReadStream(),chunks=[];
  for await(const chunk of stream)chunks.push(chunk);
  const binary=Buffer.concat(chunks);
  assert.equal(binary.readUInt32LE(0),0x46546c67);
  const length=binary.readUInt32LE(12);
  const json=JSON.parse(binary.subarray(20,20+length).toString());
  assert.ok(json.meshes.length>0);
  assert.ok((json.nodes??[]).every(n=>!String(n.name).includes('signal_heat_ray')&&!String(n.name).toLowerCase().includes('gizmo')));
  return {binary,json,fileName:download.suggestedFilename()};
}
async function materialState(page,glb=false){
  return page.evaluate(glb=>{
    const c=glb?window.ng.getComponent(document.querySelector('app-glbmap')):window.__editScene;
    return c.scene.meshes.map(mesh=>({
      id:mesh.uniqueId,material:mesh.material?.uniqueId??null,geometry:mesh.geometry?.uniqueId??null,
      colors:mesh.getVerticesData('color')?Array.from(mesh.getVerticesData('color')):null,
      vertexColors:mesh.useVertexColors,
      textures:mesh.material?.getActiveTextures().map(t=>t.uniqueId)??[],
    }));
  },glb);
}
async function failExport(page,glb=false){
  const before=await materialState(page,glb);
  const previousTemporary=await page.evaluate(glb=>{
    const c=glb?window.ng.getComponent(document.querySelector('app-glbmap')):window.__editScene;
    return c.scene.materials.filter(m=>m.name.includes('__glb_export')).length;
  },glb);
  const result=await page.evaluate(async glb=>{
    const c=glb?window.ng.getComponent(document.querySelector('app-glbmap')):window.__editScene;
    const exporter=c.glbExporter,real=exporter.serialize;
    exporter.serialize=async()=>{throw Error('fixture export failure');};
    try{await c.exportSceneAsGlb();}
    finally{exporter.serialize=real;}
    return {busy:c.isExportingGlb,file:c.lastExportedGlbFileName,
      temporary:c.scene.materials.filter(m=>m.name.includes('__glb_export')).length};
  },glb);
  assert.deepEqual(result,{busy:false,file:null,temporary:previousTemporary});
  assert.deepEqual(await materialState(page,glb),before);
  const failure=page.locator('.planner-modal-card').filter({hasText:'GLB 匯出失敗，請稍後再試'});
  await failure.getByRole('button',{name:'確定',exact:true}).click();
  await failure.waitFor({state:'hidden'});
}
async function exportFile(page,glb=false){
  const before=await materialState(page,glb);
  const textures=await page.evaluate(glb=>{
    const c=glb?window.ng.getComponent(document.querySelector('app-glbmap')):window.__editScene;
    return c.scene.textures.map(t=>t.uniqueId).sort((a,b)=>a-b);
  },glb);
  const exportButton=page.locator('app-edit-file-panel').getByRole('button',{name:'匯出 GLB',exact:true});
  if(!await exportButton.isVisible()) await page.locator('app-right-sidebar button[title="檔案"]').click();
  const waiting=page.waitForEvent('download',{timeout:60000});
  await exportButton.click();
  const output=await readGlb(await waiting);
  const success=page.locator('.planner-modal-card').filter({hasText:'GLB 匯出成功'});
  await success.getByRole('button',{name:'確定',exact:true}).click();
  await success.waitFor({state:'hidden'});
  assert.equal(await exportButton.isEnabled(),true);
  assert.deepEqual(await materialState(page,glb),before);
  assert.deepEqual(await page.evaluate(glb=>{
    const c=glb?window.ng.getComponent(document.querySelector('app-glbmap')):window.__editScene;
    return c.scene.textures.map(t=>t.uniqueId).sort((a,b)=>a-b);
  },glb),textures);
  return output;
}
async function importExportedFile(page,output,fromGlb=false){
  await page.evaluate(async fromGlb=>{
    const old=fromGlb?window.ng.getComponent(document.querySelector('app-glbmap')):window.__editScene;
    await old.router.navigate(['/project/new']);
  },fromGlb);
  await page.locator('app-new-project').getByRole('button',{name:'新增專案',exact:true}).click();
  const modal=page.locator('app-new-project .modal-card');
  await modal.getByPlaceholder('輸入名稱').fill('Roundtrip model');
  await modal.getByText('上傳 GLB 檔案',{exact:true}).click();
  await modal.locator('input[accept=".glb"]').setInputFiles({name:output.fileName,mimeType:'model/gltf-binary',buffer:output.binary});
  await modal.getByRole('button',{name:'確認',exact:true}).click();
  await page.waitForFunction(()=>{
    const h=document.querySelector('app-glbmap'),c=h&&window.ng.getComponent(h);
    return c?.isGlbLoaded&&!c.loading;
  },null,{timeout:30000});
}
async function modelBounds(page,name){
  return page.evaluate(name=>{
    const c=window.ng.getComponent(document.querySelector('app-glbmap'));
    const mesh=c.scene.meshes.find(m=>m.name===name);
    if(!mesh)throw Error('Missing imported mesh '+name);
    mesh.computeWorldMatrix(true);
    const b=mesh.getBoundingInfo().boundingBox;
    return {name:mesh.name,min:b.minimumWorld.asArray(),max:b.maximumWorld.asArray(),vertices:mesh.getTotalVertices(),indices:mesh.getTotalIndices()};
  },name);
}

async function openGlbFixture(page, origin, name, model = path.join(dist, 'assets/models/antenna/basestation.glb')) {
  await page.goto(`${origin}/project/new`);
  await page.getByRole('button', { name: '新增專案', exact: true }).click();
  const project = page.locator('app-new-project .modal-card');
  await project.getByPlaceholder('輸入名稱').fill(name);
  await project.getByText('上傳 GLB 檔案', { exact: true }).click();
  await project.locator('input[accept=".glb"]').setInputFiles(model);
  await project.getByRole('button', { name: '確認', exact: true }).click();
  await page.waitForFunction(() => {
    const host = document.querySelector('app-glbmap');
    const editor = host && window.ng.getComponent(host);
    return editor?.isGlbLoaded && !editor.loading;
  });
}

async function verifyGlbExportLifecycle(browser, origin) {
  const { page, errors } = await fixture(browser, origin);
  try {
    await openGlbFixture(page, origin, 'GLB export lifecycle', classifiedGlbFixture());
    const editor = page.locator('app-glbmap');
    const toolbarExport = editor.locator('.stage-b-project-toolbar').getByRole('button', { name: /匯出 GLB|匯出中/ });
    const dialog = page.locator('.planner-modal-card');
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      const exporter = component.glbExporter;
      const serialize = exporter.serialize.bind(exporter);
      const attempts = window.glbExportAttempts = [];
      exporter.serialize = (scene, ...args) => new Promise((resolve, reject) => attempts.push({
        scene,
        fail: () => reject(new Error('fixture late export failure')),
        finish: () => serialize(scene, ...args).then(resolve, reject),
      }));
      const start = component.exportSceneAsGlb.bind(component);
      window.glbExportRuns = [];
      component.exportSceneAsGlb = () => {
        const run = start();
        window.glbExportRuns.push(run);
        return run;
      };
    });
    await toolbarExport.click();
    await page.waitForFunction(() => window.glbExportAttempts.length === 1);
    await editor.evaluate(host => window.ng.getComponent(host).retryBootstrapLoading());
    await page.waitForFunction(() => {
      const component = window.ng.getComponent(document.querySelector('app-glbmap'));
      return component?.isGlbLoaded && component.scene !== window.glbExportAttempts[0].scene;
    });
    await editor.evaluate(host => window.ng.applyChanges(window.ng.getComponent(host)));
    assert.equal(await toolbarExport.isEnabled(), true, 'the replacement scene can export before the old export settles');
    await toolbarExport.click();
    await page.waitForFunction(() => window.glbExportAttempts.length === 2);
    await page.evaluate(async () => {
      window.glbExportAttempts[0].fail();
      await window.glbExportRuns[0];
      window.ng.applyChanges(window.ng.getComponent(document.querySelector('app-glbmap')));
    });
    assert.equal(await dialog.count(), 0, 'failure of the retired export produces no alert');
    assert.equal(await toolbarExport.isDisabled(), true, 'the replacement export is still running');
    const download = page.waitForEvent('download');
    await page.evaluate(() => { void window.glbExportAttempts[1].finish(); });
    assert.equal((await readGlb(await download)).fileName, 'GLB_export_lifecycle.glb');
    await dialog.getByText('GLB 匯出成功', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: '確定', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });

    await toolbarExport.click();
    await page.waitForFunction(() => window.glbExportAttempts.length === 3);
    await editor.evaluate(host => window.ng.getComponent(host).router.navigate(['/project/new']));
    await page.locator('app-new-project').waitFor();
    await page.evaluate(async () => {
      window.glbExportAttempts[2].fail();
      await window.glbExportRuns[2];
    });
    assert.equal(await dialog.count(), 0, 'failure after leaving the route produces no alert');
    assert.deepEqual(errors, []);
    console.log('GLB export lifecycle passed: retry releases the export lock and stale failures stay silent');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

function classifiedGlbFixture(includeTable = false) {
  const binary = Buffer.alloc(72);
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((value, index) => binary.writeFloatLE(value, index * 4));
  [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3].forEach((value, index) => binary.writeUInt16LE(value, 48 + index * 2));
  const nodes = [{ name: 'floor_fixture', mesh: 0 }, { name: 'chair_fixture', mesh: 0, translation: [4, 2, 3] }];
  if (includeTable) nodes.push({
    name: 'table_fixture', mesh: 0, translation: [8, 1, 6], scale: [3, 1.5, 2],
    rotation: [0, Math.sin(Math.PI / 8), 0, Math.cos(Math.PI / 8)],
  });
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: includeTable ? [1, 0, 2] : [0, 1] }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: [{ buffer: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 24 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5123, count: 12, type: 'SCALAR' },
    ],
  }));
  const padding = Buffer.alloc((4 - json.length % 4) % 4, ' ');
  const header = Buffer.alloc(20);
  header.write('glTF');
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + json.length + padding.length + 8 + binary.length, 8);
  header.writeUInt32LE(json.length + padding.length, 12);
  header.write('JSON', 16);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length);
  binHeader.write('BIN', 4);
  return { name: 'classified.glb', mimeType: 'model/gltf-binary', buffer: Buffer.concat([header, json, padding, binHeader, binary]) };
}

async function verifyGlbFurnitureSync(browser, origin) {
  const { page, errors } = await fixture(browser, origin);
  try {
    await openGlbFixture(page, origin, 'GLB editable furniture', classifiedGlbFixture(true));
    await page.locator('app-glbmap').evaluate(host => {
      const editor = window.ng.getComponent(host);
      editor.handleRightPanelChange('field');
      window.ng.applyChanges(editor);
    });
    const fieldPanel = page.locator('app-edit-field-panel');
    await fieldPanel.getByRole('button', { name: /場域障礙物資訊/ }).click();
    await fieldPanel.locator('.obstacle-item').nth(1).waitFor();
    await fieldPanel.evaluate(host => {
      const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
      const panel = window.ng.getComponent(host);
      const { fieldDomainStore: store, scene } = editor;
      const Vector = editor.baseModelRoot.position.constructor;
      const check = (condition, message) => { if (!condition) throw Error(message); };
      const close = (actual, expected) => actual.every((value, axis) => Math.abs(value - expected[axis]) < 0.0003);
      const rowById = id => store.snapshot.obstacles.find(row => row.id === id);
      const rowPose = row => [row.x, row.y, row.startHeight];
      const measure = mesh => {
        mesh.computeWorldMatrix(true);
        const { centerWorld: center, minimumWorld: min, maximumWorld: max } = mesh.getBoundingInfo().boundingBox;
        return { pose: [center.x, center.z, min.y], dimensions: [max.x - min.x, max.z - min.z, max.y - min.y] };
      };
      const checkPose = (row, mesh, label) => {
        check(close(rowPose(row), measure(mesh).pose), label + ': visible center and bottom match the field');
        check(row.position && close([row.position.x, row.position.y, row.position.z], rowPose(row)), label + ': position alias matches');
      };
      const select = row => editor.onFieldCardSelect({ rowId: row.id, category: 'obstacle', section: 'obstacle' });
      const cardFor = id => [...host.querySelectorAll('.obstacle-item')]
        .find(card => card.querySelector('.obstacle-header > span')?.textContent.trim() === id);
      const editCard = (id, field, value) => {
        const label = [...cardFor(id).querySelectorAll('label.dim-field, label.field-line')]
          .find(element => element.firstElementChild?.textContent.trim() === field);
        const input = label.querySelector('input');
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };

      const floor = scene.getMeshByName('base_floor_fixture');
      const floorBefore = measure(floor);
      const originals = store.snapshot.obstacles.map(row => {
        const owner = scene.getMeshByUniqueId(row.ownerMeshId);
        const mesh = scene.getMeshByUniqueId(row.meshId);
        check(owner && owner !== mesh && mesh.parent === owner, 'imported furniture uses separate owner and visible mesh IDs');
        checkPose(row, mesh, 'imported ' + row.objectName);
        return { row, mesh, geometry: measure(mesh), material: mesh.material };
      });
      check(originals.map(({ row }) => row.objectName).sort().join() === 'chair,table', 'only the movable chair and table have field rows');
      let writes = 0;
      const subscription = store.state$.subscribe(() => writes++);
      const expectWrites = (count, action, label) => {
        const before = writes;
        action();
        check(writes - before === count, label + ': expected ' + count + ' writes, got ' + (writes - before));
      };
      try {
        for (const { row: source, mesh: sourceMesh } of originals) {
          const label = source.objectName;
          select(source);
          expectWrites(1, () => editor.onMenuAction('duplicate'), label + ' duplicate');
          const copy = store.snapshot.obstacles.at(-1);
          const clone = scene.getMeshByUniqueId(copy.ownerMeshId);
          const mesh = scene.getMeshByUniqueId(copy.meshId);
          check(copy.id !== source.id && copy.meshId !== source.meshId && copy.ownerMeshId !== source.ownerMeshId
            && mesh.parent === clone && mesh.material === sourceMesh.material && copy.objectName === label,
          label + ' copy has new IDs and preserves model settings');
          checkPose(copy, mesh, label + ' copy');

          const position = { x: copy.x + 0.02, y: copy.y - 0.04, z: copy.startHeight + 0.03 };
          expectWrites(1, () => panel.onObstaclePositionChange(copy, position), label + ' panel position');
          check(close(measure(mesh).pose, [position.x, position.y, position.z]), label + ' panel moves imported geometry');
          checkPose(rowById(copy.id), mesh, label + ' panel');
          expectWrites(0, () => panel.onObstaclePositionChange(copy, position), label + ' repeated position');

          window.ng.applyChanges(editor);
          const length = Number((copy.length + 0.8).toFixed(4));
          expectWrites(1, () => editCard(copy.id, '長', length), label + ' panel length');
          expectWrites(0, () => panel.onObstacleDimensionChange(copy, 'length', length), label + ' repeated length');
          check(close(measure(mesh).dimensions, [length, copy.width, copy.height]), label + ' length is independent of width and height');
          expectWrites(1, () => editCard(copy.id, '角度', 35), label + ' panel angle');
          const resized = rowById(copy.id);
          check(close(rowPose(resized), [position.x, position.y, position.z])
            && Math.abs(clone.rotation.y - 35 * Math.PI / 180) < 0.0001, label + ' rotating keeps the field anchor');
          checkPose(resized, mesh, label + ' resize and rotate');

          select(copy);
          const drag = editor.interaction.moveBehavior;
          drag.onDragStartObservable.notifyObservers({});
          clone.position.addInPlace(new Vector(1, 0.5, -2));
          check(rowById(copy.id) === resized, label + ' drag defers the field update');
          expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), label + ' drag completion');
          const moved = rowById(copy.id);
          check(close(rowPose(moved), [resized.x + 1, resized.y - 2, resized.startHeight + 0.5])
            && moved.length === length && moved.width === resized.width && moved.height === resized.height && moved.angle === 35,
          label + ' drag commits only its position');
          checkPose(moved, mesh, label + ' drag');
          expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), label + ' replayed drag');

          expectWrites(1, () => cardFor(copy.id).querySelector('.clear-btn').click(), label + ' panel deletion');
          expectWrites(0, () => panel.onClearObstacle(moved), label + ' repeated deletion');
          check(!rowById(copy.id) && clone.isDisposed() && mesh.isDisposed(), label + ' deletes the copy row and scene nodes');
          check(originals.every(original => rowById(original.row.id) === original.row && !original.mesh.isDisposed()
            && original.mesh.material === original.material && close(measure(original.mesh).pose, original.geometry.pose)
            && close(measure(original.mesh).dimensions, original.geometry.dimensions)), label + ' original and neighboring furniture survive');
          check(!floor.isDisposed() && close(measure(floor).pose, floorBefore.pose)
            && close(measure(floor).dimensions, floorBefore.dimensions), label + ' structural mesh survives');
        }
        const chair = originals.find(original => original.row.objectName === 'chair');
        const table = originals.find(original => original.row.objectName === 'table');
        expectWrites(1, () => cardFor(chair.row.id).querySelector('.clear-btn').click(), 'delete imported chair');
        expectWrites(0, () => panel.onClearObstacle(chair.row), 'repeated imported chair deletion');
        check(chair.mesh.isDisposed() && !rowById(chair.row.id), 'the original chair is removed');
        check(!floor.isDisposed() && !table.mesh.isDisposed() && rowById(table.row.id) === table.row
          && close(measure(floor).pose, floorBefore.pose) && close(measure(table.mesh).pose, table.geometry.pose),
        'deleting the original node leaves the table and floor that reference the same GLB mesh');
      } finally {
        subscription.unsubscribe();
      }
    });
    assert.deepEqual(errors, []);
    console.log('GLB imported furniture synchronization passed: chair, rotated table, isolated copies and single writes');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGlbPlacement(browser, origin) {
  const { page, errors } = await fixture(browser, origin, { enable_ris: 1 });
  const editor = page.locator('app-glbmap');
  try {
    await page.goto(origin + '/project/new');
    await page.locator('app-new-project').evaluate(async (host, data) => {
      const project = window.ng.getComponent(host);
      project.draft.setProjectMeta({
        projectName: ' GLB placement ', fieldMapSource: 'glb', networkType: '5G', band: 'n78',
        fieldSize: { length: 1, width: 1, height: 0.5 },
      });
      const bytes = Uint8Array.from(atob(data), character => character.charCodeAt(0));
      project.glbTestService.setFile(new File([bytes], 'placement.glb'));
      await project.router.navigate(['/GLBmap']);
    }, classifiedGlbFixture().buffer.toString('base64'));
    await page.waitForFunction(() => window.ng.getComponent(document.querySelector('app-glbmap'))?.isGlbLoaded);
    const placed = await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      const store = component.fieldDomainStore;
      const Vector = component.baseModelRoot.position.constructor;
      const at = (index) => new Vector(index + 2, 1.5, index + 5);
      const place = position => component.placement.placePendingItem(position);
      const { projectName, length, width, height, networkType, band } = component.fieldSettingsState;
      component.onModelButtonClick('antenna_placeable');
      const planningOnly = component.placementMode === 'none';
      component.onModelButtonClick('box');
      const picked = component.placementMode === 'obstacle';
      component.onModelButtonClick('box');
      const toggled = component.placementMode === 'none';
      const plan = () => component.onPlanningModeCommitted({
        fromGoalMode: 'simulation', toGoalMode: 'planning', fromPlanningMode: 'current', toPlanningMode: 'whole',
      });
      plan();
      const actions = [
        ['box', 'obstacles'], ['cylinder', 'obstacles'], ['tree', 'obstacles'], ['phone', 'ueList'],
        ['antenna', 'existingBs'], ['antenna_placeable', 'candidateBs'], ['ris_panel', 'intelligentPanels'],
        ['ris_placeable', 'candidateRis'], ['zone_rect', 'zones'], ['observe_rect', 'observes'],
      ];
      const counts = [];
      for (const [index, [tool, list]] of actions.entries()) {
        const before = store.snapshot[list].length;
        component.onModelButtonClick(tool);
        await place(at(index));
        counts.push([tool, store.snapshot[list].length - before, component.placementMode]);
      }
      component.onModelButtonClick('ris_placeable');
      component.onPlanningModeCommitted({
        fromGoalMode: 'planning', toGoalMode: 'simulation', fromPlanningMode: 'whole', toPlanningMode: 'current',
      });
      const sampleBox = store.snapshot.obstacles.find(row => row.shape === 'box');
      const runtime = component.sceneRuntime;
      const load = runtime.loadMeshes;
      const delayed = window.glbDelayedPlacement = { release: null, task: null };
      runtime.loadMeshes = async (...args) => {
        runtime.loadMeshes = load;
        const result = await load(...args);
        await new Promise(resolve => { delayed.release = resolve; });
        return result;
      };
      component.onModelButtonClick('phone');
      delayed.task = place(at(15));
      return {
        meta: [projectName, length, width, height, networkType, band], defaults: component.defaultFieldSize,
        picked, toggled, planningOnly, counts, scaledBox: sampleBox.length,
        candidates: store.snapshot.candidateBs.length + store.snapshot.candidateRis.length,
      };
    });
    assert.deepEqual(placed.meta, ['GLB placement', 1, 1, 0.5, '5G', 'n78']);
    assert.deepEqual(placed.defaults, { length: 1, width: 1, height: 0.5 });
    assert.ok(placed.picked && placed.toggled && placed.planningOnly);
    assert.ok(placed.counts.every(([, count, mode]) => count === 1 && mode === 'none'), JSON.stringify(placed.counts));
    near(placed.scaledBox, 4.8);
    assert.equal(placed.candidates, 2);

    await page.waitForFunction(() => typeof window.glbDelayedPlacement?.release === 'function');
    await editor.evaluate(host => window.ng.getComponent(host).retryBootstrapLoading());
    await page.waitForFunction(() => window.ng.getComponent(document.querySelector('app-glbmap'))?.isGlbLoaded);
    const fresh = await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      const { fieldDomainStore: store } = component;
      const activeScene = component.scene;
      let emissions = 0;
      const subscription = store.state$.subscribe(() => emissions++);
      window.glbDelayedPlacement.release();
      await window.glbDelayedPlacement.task;
      subscription.unsubscribe();
      return { writes: emissions - 1, sameScene: component.scene === activeScene, terminals: store.snapshot.ueList.length, mode: component.placementMode };
    });
    assert.deepEqual(fresh, { writes: 0, sameScene: true, terminals: 0, mode: 'none' });
    assert.deepEqual(errors, []);
    console.log('GLB placement and project settings passed: tool dispatch, project sizing, planning and abandoned model import');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGlbInteraction(browser, origin) {
  const { page, errors } = await fixture(browser, origin);
  const editor = page.locator('app-glbmap');
  const dialog = page.locator('app-confirm-dialog').filter({ hasText: '確定要刪除' });
  const requestDelete = async name => {
    await editor.evaluate((host, name) => {
      const component = window.ng.getComponent(host);
      const row = component.fieldDomainStore.snapshot.obstacles.find(item => item.objectName === name);
      component.onScenePointer({
        type: 1,
        event: new PointerEvent('pointerdown', { button: 2, clientX: 160, clientY: 180 }),
        pickInfo: { pickedMesh: component.scene.getMeshByUniqueId(row.meshId) },
      });
      window.ng.applyChanges(component);
    }, name);
    await editor.getByRole('button', { name: '刪除物件', exact: true }).click();
    await page.locator('app-confirm-dialog').last().evaluate(host => window.ng.applyChanges(window.ng.getComponent(host)));
  };
  const readRows = () => editor.evaluate(host => window.ng.getComponent(host).fieldDomainStore.snapshot.obstacles.map(row => [row.id, row.ownerMeshId]));
  const saveDialog = () => dialog.getByRole('button', { name: '確定', exact: true }).evaluate(button => {
    window.retiredDeleteButton = button;
  });
  const replayDialog = () => page.evaluate(() => window.retiredDeleteButton.click());
  try {
    await openGlbFixture(page, origin, 'GLB interactions', classifiedGlbFixture(true));
    const originalRows = await readRows();
    await requestDelete('chair');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await readRows(), originalRows, 'cancelling deletion leaves both furniture rows');

    await requestDelete('chair');
    await saveDialog();
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      component.sourceFile = new File([component.sourceFile], 'replacement.glb');
      component.retryBootstrapLoading();
    });
    await dialog.waitFor({ state: 'hidden', timeout: 6000 });
    await page.waitForFunction(() => window.ng.getComponent(document.querySelector('app-glbmap'))?.isGlbLoaded);
    const replacementRows = await readRows();
    assert.equal(replacementRows.length, 2);
    await replayDialog();
    assert.deepEqual(await readRows(), replacementRows, 'a retired confirmation cannot remove replacement rows');

    const transactions = await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      const { fieldDomainStore: store, scene } = component;
      const [first, second] = store.snapshot.obstacles;
      const firstOwner = scene.getMeshByUniqueId(first.ownerMeshId);
      const secondOwner = scene.getMeshByUniqueId(second.ownerMeshId);
      const select = row => component.onFieldCardSelect({ rowId: row.id, kind: 'obstacle', sectionId: 'obstacle' });
      const equal = (actual, expected) => Math.abs(actual - expected) < 0.0001;
      const initialY = firstOwner.position.y;
      const secondY = secondOwner.position.y;
      let writes = 0;
      const subscription = store.state$.subscribe(() => writes++);
      try {
        select(first);
      const drag = component.interaction.moveBehavior;
        drag.onDragStartObservable.notifyObservers({});
        firstOwner.position.y += 0.5;
        let before = writes;
        select(second);
        drag.onDragEndObservable.notifyObservers({});
        const cancelledDrag = writes === before && equal(firstOwner.position.y, initialY)
          && store.snapshot.obstacles[0] === first && component.selectedMesh === secondOwner;

        select(first);
        component.onMenuAction('enterScaleEdit');
        const rotation = component.sceneRuntime.gizmos.gizmos.rotationGizmo;
        const yaw = firstOwner.rotation.y;
        rotation.onDragStartObservable.notifyObservers({});
        firstOwner.rotation.y += 0.5;
        before = writes;
        select(second);
        rotation.onDragEndObservable.notifyObservers({});
        const cancelledGizmo = writes === before && equal(firstOwner.rotation.y, yaw)
          && component.sceneRuntime.gizmos.attachedMesh === secondOwner;

        select(first);
        component.onMenuAction('properties');
        before = writes;
        component.updateMeshTransform('height', initialY + 1);
        select(second);
        component.cancelChanges();
        const restoredProperties = writes - before === 2 && equal(firstOwner.position.y, initialY)
          && equal(secondOwner.position.y, secondY)
          && store.snapshot.obstacles[1] === second;
        return { cancelledDrag, cancelledGizmo, restoredProperties };
      } finally {
        subscription.unsubscribe();
      }
    });
    assert.deepEqual(transactions, { cancelledDrag: true, cancelledGizmo: true, restoredProperties: true });

    await requestDelete('chair');
    await dialog.getByRole('button', { name: '確定', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await readRows(), replacementRows.filter(([id]) => !id.includes('chair')), 'confirmed deletion removes the selected chair');
    await requestDelete('table');
    await saveDialog();
    const beforeLeave = await readRows();
    await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      window.retiredGlbInteractions = component.fieldDomainStore;
      await component.router.navigate(['/project/new']);
    });
    await dialog.waitFor({ state: 'hidden', timeout: 6000 });
    await replayDialog();
    assert.deepEqual(await page.evaluate(() => window.retiredGlbInteractions.snapshot.obstacles.map(row => [row.id, row.ownerMeshId])), beforeLeave,
      'a confirmation emitted after navigation causes no writes');
    assert.deepEqual(errors, []);
    console.log('GLB interaction lifecycle passed: target switching, rollback, confirmation, replacement and leave');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGlbSceneRetry(browser, origin) {
  const { page, errors } = await fixture(browser, origin);
  const editor = page.locator('app-glbmap');
  const readScene = () => editor.evaluate(host => {
    const component = window.ng.getComponent(host);
    const { fieldDomainStore, sceneRuntime: { scene, engine, highlight: highlightLayer } } = component;
    const floor = scene.getMeshByName('base_floor_fixture');
    const chair = scene.getMeshByName('base_chair_fixture');
    const [row] = fieldDomainStore.snapshot.obstacles;
    return {
      loops: engine.activeRenderLoops.length, highlight: scene.effectLayers.includes(highlightLayer),
      picks: [floor.isPickable, chair.isPickable, component.interaction.resolveOwner(chair)?.uniqueId === row.ownerMeshId],
      types: [floor.metadata.movable, chair.metadata.movable, row.objectName],
      geometry: [floor, chair].map(mesh => {
        mesh.computeWorldMatrix(true);
        const bounds = mesh.getBoundingInfo().boundingBox;
        return [mesh.getTotalVertices(), mesh.getTotalIndices(), bounds.minimumWorld.asArray(), bounds.maximumWorld.asArray()];
      }),
    };
  });
  try {
    await openGlbFixture(page, origin, 'GLB scene retry', classifiedGlbFixture());
    const before = await readScene();
    assert.equal(before.loops, 1);
    assert.ok(before.highlight);
    assert.deepEqual(before.picks, [true, true, true]);
    assert.deepEqual(before.types, [false, true, 'chair']);
    assert.deepEqual(before.geometry.map(([vertices, indices]) => [vertices, indices]), [[4, 12], [4, 12]]);

    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      const { sourceFile, sceneRuntime: { scene, engine } } = component;
      window.retiredGlbScene = { scene, engine, render: engine.activeRenderLoops[0], sourceFile };
      component.sourceFile = new File(['invalid GLB'], 'invalid.glb');
      component.retryBootstrapLoading();
    });
    await page.waitForFunction(() => !!window.ng.getComponent(document.querySelector('app-glbmap')).loadingError);
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      component.sourceFile = window.retiredGlbScene.sourceFile;
      window.ng.applyChanges(component);
    });
    await editor.getByRole('button', { name: '重新載入', exact: true }).click();
    await page.waitForFunction(() => {
      const component = window.ng.getComponent(document.querySelector('app-glbmap'));
      return component.isGlbLoaded && !component.loading;
    });
    assert.deepEqual(await readScene(), before, 'GLB retry restores one renderer, a current highlight layer, pickability and geometry');

    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      const runtime = component.sceneRuntime;
      const load = runtime.loadMeshes;
      const register = component.placement.registerBaseFurnitureObstacle;
      const probe = window.glbLateLoad = { writes: 0, release: null, scene: null, engine: null };
      component.placement.registerBaseFurnitureObstacle = function (item) {
        probe.writes++;
        return register.call(this, item);
      };
      runtime.loadMeshes = async (...args) => {
        runtime.loadMeshes = load;
        probe.scene = runtime.scene;
        probe.engine = runtime.engine;
        const result = await load(...args);
        await new Promise(resolve => { probe.release = resolve; });
        return result;
      };
      component.retryBootstrapLoading();
    });
    await page.waitForFunction(() => typeof window.glbLateLoad?.release === 'function');
    await editor.evaluate(host => window.ng.getComponent(host).retryBootstrapLoading());
    await page.waitForFunction(() => {
      const component = window.ng.getComponent(document.querySelector('app-glbmap'));
      return component.isGlbLoaded && !component.loading;
    });
    const late = await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      const { scene, baseModelRoot } = component;
      const probe = window.glbLateLoad;
      probe.release();
      await new Promise(resolve => setTimeout(resolve, 0));
      return {
        sameModel: component.scene === scene && component.baseModelRoot === baseModelRoot,
        loaded: component.isGlbLoaded && !component.loadingError,
        rows: component.fieldDomainStore.snapshot.obstacles.length,
        writes: probe.writes,
        previousDisposed: probe.scene.isDisposed && probe.engine.activeRenderLoops.length === 0,
      };
    });
    assert.deepEqual(late, { sameModel: true, loaded: true, rows: 1, writes: 1, previousDisposed: true });

    const releases = await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      const retired = window.retiredGlbScene;
      const { scene, engine } = component.sceneRuntime;
      let staleRenders = 0;
      const render = scene.render;
      scene.render = () => { staleRenders++; };
      retired.render();
      scene.render = render;
      await component.router.navigate(['/project/new']);
      const alt = new KeyboardEvent('keydown', { key: 'Alt', cancelable: true });
      window.dispatchEvent(alt);
      return {
        staleRenders, oldDisposed: retired.scene.isDisposed, oldLoops: retired.engine.activeRenderLoops.length,
        disposed: scene.isDisposed, loops: engine.activeRenderLoops.length, altHandled: alt.defaultPrevented,
      };
    });
    assert.deepEqual(releases, { staleRenders: 0, oldDisposed: true, oldLoops: 0, disposed: true, loops: 0, altHandled: false });
    assert.deepEqual(errors, []);
    console.log('GLB retry and leave release the old scene and preserve movable and structural geometry and pickability');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGlbSaveAvailability(browser, origin) {
  const { page, errors } = await fixture(browser, origin);
  try {
    await openGlbFixture(page, origin, 'GLB save fixture');

    const requests = [];
    const notices = [];
    page.on('request', req => {
      if (req.method() === 'POST' && new URL(req.url()).pathname.startsWith('/api/')) requests.push(req.url());
    });
    const dialog = page.locator('.planner-modal-card');
    const text = async box => {
      await box.locator('.message:not(:empty)').waitFor();
      return `${await box.locator('.title').innerText()} ${await box.locator('.message').innerText()}`;
    };
    const capture = async (source, action) => {
      await action();
      if (source === 'right sidebar') {
        await dialog.waitFor({ timeout: 1500 }).catch(error => {
          if (error.name !== 'TimeoutError') throw error;
        });
      } else {
        await dialog.waitFor();
      }
      const question = page.locator('.planner-modal-card.type-question');
      let prompt = '';
      if (await question.isVisible()) {
        prompt = await text(question);
        await question.getByRole('button', { name: '確定', exact: true }).click();
        await question.waitFor({ state: 'hidden' });
        if (source !== 'result banner') await dialog.waitFor();
      }
      notices.push({
        source,
        confirmed: prompt,
        message: await dialog.isVisible() ? await text(dialog) : '',
      });
      if (await dialog.isVisible()) {
        await dialog.getByRole('button', { name: '確定', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
      }
    };

    await page.locator('app-right-sidebar button[title="檔案"]').click();
    await capture('file panel', () => page.getByRole('button', { name: '儲存專案', exact: true }).click());
    await capture('right sidebar', () => page.locator('app-right-sidebar').evaluate(host => {
      const sidebar = window.ng.getComponent(host);
      sidebar.onSaveProject();
      window.ng.applyChanges(sidebar);
    }));
    await page.locator('app-glbmap').evaluate(host => {
      window.ng.getComponent(host).fieldDomainStore.addCandidateBs({ x: 1, y: 1, z: 0 });
    });
    await page.getByRole('button', { name: '開始預覽', exact: true }).click();
    const banner = page.locator('app-banner');
    await capture('result banner', () => banner.getByRole('button', { name: '儲存結果', exact: true }).click());
    await capture('banner project event', () => banner.evaluate(host => window.ng.getComponent(host).onSaveProjectClick()));
    assert.deepEqual(requests, [], 'GLB save entrances issue no save requests');
    assert.deepEqual(errors, []);
    console.log('GLB save notices', notices);
    assert.deepEqual(notices, ['file panel', 'right sidebar', 'result banner', 'banner project event'].map(source => ({
      source, confirmed: '', message: '系統提示 GLB 專案目前尚未支援儲存。',
    })));
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGlbPreviewCoverage(browser, origin) {
  const { page, state, errors } = await fixture(browser, origin);
  try {
    await page.clock.install();
    await openGlbFixture(page, origin, 'GLB coverage fixture');
    const editor = page.locator('app-glbmap');
    await editor.locator('app-right-sidebar button[title="場域設定"]').click();
    const fieldPanel = editor.locator('app-edit-field-panel');
    const sizes = fieldPanel.locator('.field-size-item');
    await sizes.first().waitFor();
    assert.deepEqual(await sizes.locator('.field-size-tag').allTextContents(), ['長', '寬']);
    assert.deepEqual(await sizes.locator('.unit-text').allTextContents(), ['公尺', '公尺']);
    const initialSizes = await sizes.locator('input').evaluateAll(inputs => inputs.map(input => input.value));
    await editor.evaluate(host => { window.ng.getComponent(host).fieldSettingsState.height = 49; });
    await sizes.nth(0).locator('input').fill('321');
    await sizes.nth(1).locator('input').fill('123');
    const before = state.stores.length;
    await page.clock.fastForward(300000);
    assert.equal(state.stores.length, before, 'editing a GLB field does not trigger a five-minute save');
    await fieldPanel.getByRole('button', { name: '回復預設值' }).click();
    assert.deepEqual(await sizes.locator('input').evaluateAll(inputs => inputs.map(input => input.value)), initialSizes);
    assert.equal(await editor.evaluate(host => window.ng.getComponent(host).fieldSettingsState.height), 49);
    await editor.locator('app-right-sidebar button[title="場域設定"]').click();
    const preview = editor.getByRole('button', { name: '開始預覽', exact: true });
    const shown = editor.locator('app-banner').getByRole('button', { name: '儲存結果', exact: true });
    const coverages = [];
    for (const terminalCount of [0, 1, 20]) {
      await editor.evaluate((host, count) => {
        const component = window.ng.getComponent(host);
        const field = component.fieldDomainStore;
        if (!component.isEditMode()) component.onBackToEditMode();
        if (!field.snapshot.existingBs.length) field.addExistingBs({ x: 0, y: 0, z: 17, antenna: { antennaID: 21 } });
        if (count > 0) Object.assign(component.fieldSettingsState, { gpsOriginLat: 24.77, gpsOriginLon: 121.04 });
        for (const { id } of field.snapshot.ueList) field.removeUe(id);
        for (let index = 0; index < count; index++) field.addUe({ x: 2 + index, y: 1, z: 0 });
      }, terminalCount);
      await preview.click();
      await shown.waitFor();
      await editor.evaluate(host => {
        const component = window.ng.getComponent(host);
        component.handleOpenAnalysis('object');
        window.ng.applyChanges(component);
      });
      const position = terminalCount ? '經緯度 24.77000, 121.04000' : '—';
      const located = editor.locator('.left-panel .kv-row');
      assert.equal(await located.filter({ hasText: 'BS-1 基站位置' }).locator('.v').innerText(), position);
      assert.equal(await located.filter({ hasText: '天線 1 位置' }).locator('.v').first().innerText(), position);
      coverages.push(await editor.evaluate(host => {
        const result = window.ng.getComponent(host).resultService.resultMvp();
        const goal = result.meta.goal;
        const { totalUe, coveredUe, coveragePct } = result.analysis.ueAnalysis;
        return [totalUe, coveredUe, coveragePct, result.analysis.overallCoverage.coveragePct, goal.thresholdCoveragePct, goal.passed];
      }));
    }
    const previewLabel = await editor.locator('app-banner').getByText('GLB 預覽結果・示意資料', { exact: true }).isVisible();
    const settingsButton = editor.locator('app-right-sidebar button[title="場域設定"]');
    await settingsButton.click();
    const dimensions = editor.locator('app-right-sidebar .info-item').filter({ has: page.getByText('場域尺寸', { exact: true }) });
    assert.equal(await dimensions.locator('.value').innerText(), '長 ' + Number(initialSizes[0]) + ' 公尺 × 寬 ' + Number(initialSizes[1]) + ' 公尺');
    await settingsButton.click();
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      component.handleOpenAnalysis('bs');
      window.ng.applyChanges(component);
    });
    const summary = editor.locator('.kv-block').filter({ hasText: '場域總和' });
    assert.deepEqual(await summary.locator('.v').allTextContents().then(values => values.map(value => value.trim())),
      ['彙總', '20', '44.3 Mbps', '886 Mbps']);
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      component.handleOpenAnalysis('stats');
      window.ng.applyChanges(component);
    });
    const chartSelector = 'app-glbmap .stats-card [echarts]';
    await page.waitForFunction(selector => {
      const nodes = [...document.querySelectorAll(selector)];
      return nodes.length === 4 && nodes.every(node =>
        window.ng.getDirectives(node).some(directive => directive.chart?.getOption()?.series?.length));
    }, chartSelector);
    const charts = await page.locator(chartSelector).evaluateAll(nodes => nodes.map(node => {
      const { chart } = window.ng.getDirectives(node).find(directive => directive.chart);
      const { series: [series], xAxis: [axis], yAxis: [scale] } = chart.getOption();
      return [series.type, axis.data, series.data, scale.min, scale.max, series.label.formatter({ value: 21.67 })];
    }));
    const modulation = ['QPSK', '16-QAM', '64-QAM', '256-QAM'];
    const strength = ['0', '1', '2', '3', '4', '5'];
    assert.deepEqual(charts, [
      ['bar', modulation, [0, 0, 0, 100], 0, 100, '21.67%'],
      ['line', modulation, [0, 0, 0, 100], 0, 100, '21.67%'],
      ['bar', strength, [0, 0, 0, 21.67, 76.97, 1.36], 0, 100, '21.67%'],
      ['line', strength, [0, 0, 0, 21.67, 98.64, 100], 0, 100, '21.67%'],
    ]);
    const chartWidth = await page.locator(chartSelector).first().evaluate(node =>
      window.ng.getDirectives(node).find(directive => directive.chart).chart.getWidth());
    await page.setViewportSize({ width: 540, height: 850 });
    await page.waitForFunction(({ selector, oldWidth }) => {
      const node = document.querySelector(selector);
      const chart = node && window.ng.getDirectives(node).find(directive => directive.chart)?.chart;
      return chart && chart.getWidth() < oldWidth && Math.abs(chart.getWidth() - node.clientWidth) <= 1;
    }, { selector: chartSelector, oldWidth: chartWidth });
    await page.setViewportSize({ width: 1280, height: 850 });
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      component.onBackToEditMode();
      const start = component.onStartCompute.bind(component);
      const publish = component.resultService.setResultMvp.bind(component.resultService);
      window.glbPreviewProbe = { runs: [], writes: 0 };
      component.onStartCompute = () => {
        const operation = start();
        window.glbPreviewProbe.runs.push(operation);
        return operation;
      };
      component.resultService.setResultMvp = result => {
        if (window.glbPreviewProbe.failNext) {
          window.glbPreviewProbe.failNext = false;
          throw Error('fixture preview failure');
        }
        window.glbPreviewProbe.writes++;
        publish(result);
      };
    });
    await preview.click();
    await editor.evaluate(host => window.ng.getComponent(host).retryStartCompute());
    const retryWrites = await page.evaluate(async () => {
      await Promise.all(window.glbPreviewProbe.runs);
      return window.glbPreviewProbe.writes;
    });
    assert.equal(retryWrites, 1, 'retry replaces the pending preview');

    await editor.evaluate(host => {
      window.ng.getComponent(host).onBackToEditMode();
      window.glbPreviewProbe.failNext = true;
    });
    await preview.click();
    await editor.getByText('預覽失敗，請稍後再試', { exact: true }).waitFor();
    await editor.getByRole('button', { name: '再試一次', exact: true }).click();
    await shown.waitFor();

    await editor.evaluate(host => {
      window.ng.getComponent(host).onBackToEditMode();
      window.glbPreviewProbe.runs = [];
      window.glbPreviewProbe.writes = 0;
    });
    await preview.click();
    const replaced = await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      component.sourceFile = new File([component.sourceFile], 'replacement.glb');
      component.retryBootstrapLoading();
      await Promise.all(window.glbPreviewProbe.runs);
      return window.glbPreviewProbe.writes;
    });
    assert.equal(replaced, 0, 'changing the model invalidates the pending preview');
    await page.waitForFunction(() => {
      const host = document.querySelector('app-glbmap');
      const component = host && window.ng.getComponent(host);
      return component?.isGlbLoaded && !component.loading;
    });
    await editor.evaluate(host => {
      const component = window.ng.getComponent(host);
      component.fieldDomainStore.addCandidateBs({ x: 1, y: 1, z: 0 });
      window.ng.applyChanges(component);
    });
    await preview.click();
    const abandoned = await editor.evaluate(async host => {
      const component = window.ng.getComponent(host);
      await component.router.navigate(['/project/new']);
      await Promise.all(window.glbPreviewProbe.runs);
      return window.glbPreviewProbe.writes;
    });
    console.log('GLB preview coverage and eligible writes', { coverages, previewLabel, retryWrites, replaced, abandoned });
    assert.equal(abandoned, 0);
    assert.equal(previewLabel, true);
    assert.deepEqual(coverages, [[0, 0, 0, 0, 95, false], [1, 1, 100, 94.5, 95, false], [20, 19, 95, 94.5, 95, false]]);
    assert.deepEqual(errors, []);
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyBuildingSync(page, state) {
  await page.evaluate(() => window.__editScene.handleRightPanelChange('field'));
  await page.waitForSelector('app-edit-field-panel');
  const edited = await page.evaluate(async () => {
    const c = window.__editScene;
    const store = c.fieldDomainStore;
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const rowById = id => store.snapshot.obstacles.find(row => row.id === id);
    const meshById = id => c.sceneObjectRegistry.get(id)?.ownerNode;
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const near = (a, b, tolerance = 0.001) => Math.abs(a - b) < tolerance;
    const row = store.snapshot.obstacles.find(item => meshById(item.id)?.metadata.osmId === 'way/102');
    check(row, 'concave OSM building is registered');
    const source = meshById(row.id);
    const originalFootprint = JSON.stringify(source.metadata.footprintVertices);
    const neighbors = store.snapshot.obstacles.map(item => ({
      row: item, mesh: meshById(item.id), geometry: meshById(item.id).geometry,
      footprint: JSON.stringify(meshById(item.id).metadata.footprintVertices),
    }));
    let writes = 0;
    const subscription = store.state$.subscribe(() => { writes++; });
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': ' + (writes - before));
    };
    const bounds = (mesh) => {
      mesh.computeWorldMatrix(true);
      return mesh.getBoundingInfo().boundingBox;
    };
    const verifyGeometry = (id, bottom, vertices, top) => {
      const mesh = meshById(id);
      const box = bounds(mesh);
      const footprint = mesh.metadata.footprintVertices;
      check(footprint.length === vertices, 'polygon keeps all footprint vertices');
      check(near(box.minimumWorld.y, bottom) && near(box.maximumWorld.y, top), 'building bottom and top match field height');
      const points = mesh.getVerticesData('position');
      const Vector = mesh.position.constructor;
      const world = [];
      for (let i = 0; i < points.length; i += 3) {
        world.push(Vector.TransformCoordinates(new Vector(points[i], points[i + 1], points[i + 2]), mesh.getWorldMatrix()));
      }
      check(footprint.every(point => world.some(v => near(v.x, point.x) && near(v.z, point.z))),
        'footprint metadata matches actual mesh vertices');
      return footprint.map(point => ({ ...point }));
    };
    let copyId;
    try {
      const selection = { kind: 'obstacle', rowId: row.id, sectionId: 'obstacles' };
      expectWrites(0, () => c.onFieldCardSelect(selection), 'selecting the building does not write');
      expectWrites(1, () => c.onMenuAction('duplicate'), 'the duplicate menu action writes once');
      expectWrites(0, () => c.onFieldCardSelect(selection), 'clearing the selection does not write');
      const copy = store.snapshot.obstacles.at(-1);
      copyId = copy.id;
      const clone = meshById(copy.id);
      check(copy.id !== row.id && clone.uniqueId !== source.uniqueId && copy.meshId === clone.uniqueId
        && copy.ownerMeshId === clone.uniqueId, 'copy gets its own field and mesh IDs');
      const sourceOutline = source.metadata.footprintVertices;
      const cloneOutline = clone.metadata.footprintVertices;
      const offset = { x: cloneOutline[0].x - sourceOutline[0].x, z: cloneOutline[0].z - sourceOutline[0].z };
      check(cloneOutline.length === sourceOutline.length && cloneOutline.every((point, i) =>
        near(point.x, sourceOutline[i].x + offset.x) && near(point.z, sourceOutline[i].z + offset.z)),
      'duplicate preserves the complete footprint');

      expectWrites(1, () => panel.onObstacleFieldChange(copy, 'height', copy.height + 2), 'panel height writes once');
      const tallGeometry = clone.geometry;
      c.floorMesh.computeWorldMatrix(true);
      const { minimumWorld, maximumWorld } = c.floorMesh.getBoundingInfo().boundingBox;
      const center = { x: (maximumWorld.x - minimumWorld.x) / 2, y: (maximumWorld.z - minimumWorld.z) / 2, z: copy.startHeight };
      expectWrites(1, () => panel.onObstaclePositionChange(copy, center), 'move copy clear of the clipping boundary');
      const beforeSize = verifyGeometry(copy.id, copy.startHeight, 6, copy.startHeight + copy.height + 2);
      check(meshById(copy.id) === clone, 'panel resize preserves the mesh ID');
      check(tallGeometry.isDisposed(), 'replaced geometry is released when it has no other owner');
      expectWrites(0, () => panel.onObstacleFieldChange(copy, 'height', copy.height + 2), 'replayed panel resize does not write');
      expectWrites(1, () => panel.onObstacleDimensionChange(copy, 'length', copy.length * .55), 'panel length writes once');
      expectWrites(1, () => panel.onObstacleDimensionChange(copy, 'width', copy.width * .55), 'panel width writes once');
      expectWrites(0, () => c.selectionVisuals.attachGizmo(clone), 'selecting the copy for rotation does not write');
      expectWrites(1, () => panel.onObstacleFieldChange(copy, 'angle', copy.angle + 24), 'panel rotation writes once');
      check(c.sceneRuntime.gizmos.attachedMesh === clone.parent && !clone.parent.isDisposed(), 'gizmo stays attached to the edited building');
      const position = { x: center.x + .02, y: center.y + .03, z: 2.25 };
      expectWrites(1, () => panel.onObstaclePositionChange(copy, position), 'panel position writes once');
      expectWrites(0, () => panel.onObstaclePositionChange(copy, position), 'replayed panel position does not write');
      const beforeDrag = verifyGeometry(copy.id, 2.25, 6, 2.25 + copy.height + 2);
      const turn = 24 * Math.PI / 180;
      check(beforeDrag.every((point, i) => {
        const dx = beforeSize[i].x - beforeSize[0].x;
        const dz = beforeSize[i].z - beforeSize[0].z;
        return near(point.x - beforeDrag[0].x, .55 * (dx * Math.cos(turn) - dz * Math.sin(turn)))
          && near(point.z - beforeDrag[0].z, .55 * (dx * Math.sin(turn) + dz * Math.cos(turn)));
      }), 'panel size and angle transform every footprint vertex');
      const beforeRow = rowById(copy.id);
      const mid = bounds(clone).centerWorld;
      const expected = window.__gisTestCoordinates.worldPoint([position.x, position.y, position.z]);
      check(near(mid.x, expected.x) && near(mid.z, expected.z), 'panel position centers the live footprint');

      c.selectionVisuals.attachGizmo(null);
      c.selectionVisuals.selectedOwner = source;
      c.selectionVisuals.bindMove(clone);
      const drag = c.selectionVisuals.gestures.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      const target = clone.getAbsolutePosition().clone();
      target.x += 3;
      target.z += 2;
      clone.setAbsolutePosition(target);
      clone.computeWorldMatrix(true);
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'building drag writes once');
      const moved = rowById(copy.id);
      check(near(moved.x, beforeRow.x + 3) && near(moved.y, beforeRow.y + 2) && near(moved.angle, beforeRow.angle),
        'drag commits the copy position and preserves its angle: ' + JSON.stringify({ before: [beforeRow.x,beforeRow.y,beforeRow.angle], after: [moved.x,moved.y,moved.angle] }));
      const afterDrag = verifyGeometry(copy.id, 2.25, 6, 2.25 + copy.height + 2);
      check(afterDrag.every((point, i) => near(point.x, beforeDrag[i].x + 3) && near(point.z, beforeDrag[i].z + 2)),
        'drag translates the complete concave footprint');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'replayed building drag does not write');
      c.selectionVisuals.gestures.detachMove();

      c.selectionVisuals.bindMove(clone);
      const cancelled = c.selectionVisuals.gestures.moveBehavior;
      const savedPosition = clone.getAbsolutePosition().clone();
      cancelled.onDragStartObservable.notifyObservers({});
      const interrupted = savedPosition.clone();
      interrupted.y += 3;
      clone.setAbsolutePosition(interrupted);
      clone.computeWorldMatrix(true);
      expectWrites(0, () => c.selectionVisuals.gestures.detachMove(), 'cancelling building drag does not write');
      expectWrites(0, () => cancelled.onDragEndObservable.notifyObservers({}), 'late completion after cancellation does not write');
      check(clone.getAbsolutePosition().equalsWithEpsilon(savedPosition), 'cancellation restores the building position');
      check(rowById(copy.id) === moved, 'cancellation preserves the committed field row');
      check(JSON.stringify(verifyGeometry(copy.id, 2.25, 6, 2.25 + copy.height + 2)) === JSON.stringify(afterDrag),
        'cancellation preserves the committed footprint and bottom height');

      await c.executeStoreTask('update');
      expectWrites(1, () => panel.onClearObstacle(moved), 'delete writes once');
      expectWrites(0, () => panel.onClearObstacle(moved), 'replayed delete does not write');
      check(!rowById(copy.id) && !meshById(copy.id) && clone.isDisposed(), 'delete removes only the copy');
      check(neighbors.every(item => rowById(item.row.id) === item.row && meshById(item.row.id) === item.mesh
        && !item.mesh.isDisposed() && item.mesh.geometry === item.geometry && !item.geometry.isDisposed()
        && JSON.stringify(item.mesh.metadata.footprintVertices) === item.footprint),
        'original and other OSM buildings remain unchanged');
      check(JSON.stringify(source.metadata.footprintVertices) === originalFootprint, 'source footprint remains unchanged');
      return {
        id: copy.id, sourceId: row.id, bottom: 2.25, height: copy.height + 2,
        footprint: afterDrag.map(point => c.obstacleScene.sceneXZToFieldFootprintPoint(point.x, point.z)),
      };
    } finally {
      subscription.unsubscribe();
      c.selectionVisuals.gestures.detachMove();
      c.selectionVisuals.selectedOwner = null;
      c.handleRightPanelChange(null);
      const leftover = copyId && rowById(copyId);
      if (leftover) panel.onClearObstacle(leftover);
    }
  });
  const input = state.stores.at(-1);
  const copy = input.obstacleList.find(item => item.name === edited.id);
  assert.equal(copy.shape, 4);
  near(copy.position.heightM, edited.bottom, .001);
  near(copy.obstHeight, edited.height, .001);
  const savedFootprint = await page.evaluate(points => window.__gisTestCoordinates.footprint(points), copy.footprintPoints);
  assertFootprint(savedFootprint, edited.footprint);
  assert.equal(input.obstacleList.find(item => item.name === edited.sourceId).footprintPoints.length, 6);
  console.log('GIS OSM building synchronization, footprint, base height and repeated operations passed');
  return { edited, input };
}

function assertFootprint(actual, expected) {
  assert.equal(actual.length, expected.length);
  for (const point of expected) {
    assert.ok(actual.some(candidate => Math.abs(point.x - candidate.x) < .01 && Math.abs(point.z - candidate.z) < .01),
      'missing footprint vertex ' + JSON.stringify(point));
  }
}

async function verifyBuildingHistory(page, state, { edited, input }) {
  const savedTasks = state.stores.length;
  const queriesBeforeHistory = state.queries.length;
  state.history = { taskId: 'historic-map-project', taskName: 'Map export fixture', input };
  state.fail = 4;
  await page.goto(new URL('/project/new', page.url()).href);
  await page.waitForSelector('app-new-project');
  await page.evaluate(() => window.ng.getComponent(document.querySelector('app-new-project'))
    .onEditHistoryTask({ taskId: 'historic-map-project', taskName: 'Map export fixture' }));
  await page.waitForFunction(() => {
    const host = document.querySelector('app-edit-scene');
    return host && window.ng.getComponent(host).loadingError;
  }).catch(async error => {
    const status = await page.evaluate(() => ({
      url: location.pathname,
      title: window.__editScene?.fieldSettingsState.projectName,
      error: window.__editScene?.loadingErrorMessage,
      taskId: window.__editScene?.storedTaskId,
    }));
    throw new Error(`Historical opening did not pause for retry: ${JSON.stringify({ status, queries: state.queries.length - queriesBeforeHistory, unusedFailures: state.fail })}`, { cause: error });
  });
  await page.locator('app-edit-scene .loading-overlay').getByRole('button', { name: '再試一次', exact: true }).click();
  await page.waitForFunction(id => {
    const c = window.__editScene;
    return c?.floorMesh && !c.loading && c.sceneObjectRegistry.get(id)?.ownerNode;
  }, edited.id);
  assert.equal(state.stores.length, savedTasks, 'history retry never creates a different project');
  assert.equal(await page.evaluate(() => window.__editScene.storedTaskId), 'historic-map-project');
  assert.deepEqual(state.queries.at(-1), state.queries.at(-2), 'history retry uses the original bbox');
  const restored = await page.evaluate(id => {
    const c = window.__editScene;
    const row = c.fieldDomainStore.snapshot.obstacles.find(row => row.id === id);
    const mesh = c.sceneObjectRegistry.get(id).ownerNode;
    mesh.computeWorldMatrix(true);
    const box = mesh.getBoundingInfo().boundingBox;
    return {
      footprint: mesh.metadata.footprintVertices.map(point => c.obstacleScene.sceneXZToFieldFootprintPoint(point.x, point.z)),
      bottom: box.minimumWorld.y, top: box.maximumWorld.y, rowBottom: row.startHeight,
      meshId: mesh.uniqueId, rowMeshId: row.meshId,
    };
  }, edited.id);
  assert.equal(restored.meshId, restored.rowMeshId);
  near(restored.bottom, edited.bottom, .001);
  near(restored.rowBottom, edited.bottom, .001);
  near(restored.top, edited.bottom + edited.height, .001);
  assertFootprint(restored.footprint, edited.footprint);
  console.log('GIS history restored the saved polygon ID, footprint and base height');
}

async function verifyObstacleSettings(page, state, id, label) {
  const modal = page.locator('app-object-settings-modal .modal-overlay');
  const control = name => modal.locator(`[formcontrolname="${name}"]`);
  const read = () => page.evaluate(id => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const row = store.snapshot.obstacles.find(item => item.id === id);
    const { ownerNode, rootMesh } = editor.sceneObjectRegistry.get(id);
    const meshes = [rootMesh, ...ownerNode.getChildMeshes(false)].filter(mesh => mesh && mesh.isVisible && mesh.getTotalVertices() > 0);
    const bounds = meshes.map(mesh => {
      mesh.computeWorldMatrix(true);
      return mesh.getBoundingInfo().boundingBox;
    });
    return {
      row, others: store.snapshot.obstacles.filter(item => item.id !== id), writes: window.obstacleSettingsWrites,
      meshId: rootMesh?.uniqueId ?? ownerNode.uniqueId,
      bottom: Math.min(...bounds.map(box => box.minimumWorld.y)),
      top: Math.max(...bounds.map(box => box.maximumWorld.y)),
      colors: meshes.map(mesh => (mesh.material?.diffuseColor ?? mesh.material?.albedoColor)?.toHexString().toLowerCase()),
      footprint: rootMesh?.metadata?.footprintVertices ?? ownerNode.metadata?.footprintVertices ?? [],
    };
  }, id);
  const open = async () => {
    await page.evaluate(id => {
      const editor = window.__editScene;
      const { scene } = editor;
      const canvas = editor.renderCanvas.nativeElement;
      const bounds = canvas.getBoundingClientRect();
      editor.clearCurrentSelection();
      const { rootMesh, ownerNode } = editor.sceneObjectRegistry.get(id);
      const mesh = rootMesh ?? ownerNode.getChildMeshes(false).find(item => item.getTotalVertices() > 0) ?? ownerNode;
      const pick = scene.pick;
      const multiPick = scene.multiPickWithRay;
      const pointer = (target, type) => target.dispatchEvent(new PointerEvent(type, {
        button: 2, pointerId: 94, pointerType: 'mouse', clientX: bounds.left + 42,
        clientY: bounds.top + 38, bubbles: true, cancelable: true,
      }));
      try {
        scene.pick = () => ({ hit: true, pickedMesh: mesh });
        scene.multiPickWithRay = () => [{ hit: true, pickedMesh: mesh, distance: 1 }];
        pointer(canvas, 'pointerdown');
        pointer(window, 'pointerup');
      } finally {
        scene.pick = pick;
        scene.multiPickWithRay = multiPick;
      }
    }, id);
    await page.locator('.menu-actions').getByText('材質設定', { exact: true }).click();
    await modal.waitFor();
    await control('materialId').getByRole('option', { name: 'Fixture glass' }).waitFor({ state: 'attached' });
  };
  await page.evaluate(() => {
    window.obstacleSettingsSubscription?.unsubscribe();
    window.obstacleSettingsWrites = -1;
    window.obstacleSettingsSubscription = window.__editScene.fieldDomainStore.state$.subscribe(() => window.obstacleSettingsWrites++);
  });
  try {
    const original = await read();
    if (label === 'historical OSM') {
      const selection = await page.evaluate(id => {
        const editor = window.__editScene;
        const { scene } = editor;
        const canvas = editor.renderCanvas.nativeElement;
        const bounds = canvas.getBoundingClientRect();
        const { rootMesh, ownerNode } = editor.sceneObjectRegistry.get(id);
        const pick = scene.pick;
        const multiPick = scene.multiPickWithRay;
        const pointer = (target, type) => target.dispatchEvent(new PointerEvent(type, {
          button: 2, pointerId: 93, pointerType: 'mouse', clientX: bounds.left + 35,
          clientY: bounds.top + 25, bubbles: true, cancelable: true,
        }));
        try {
          editor.clearCurrentSelection();
          scene.pick = () => ({ hit: true, pickedMesh: rootMesh });
          scene.multiPickWithRay = () => [{ hit: true, pickedMesh: rootMesh, distance: 1 }];
          pointer(canvas, 'pointerdown');
          pointer(window, 'pointerup');
          const menu = editor.isMenuVisible && editor.getContextMenuDisplayId();
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
          const closed = !editor.isMenuVisible;
          editor.onFieldCardSelect({ kind: 'obstacle', rowId: id, sectionId: 'obstacles' });
          return { menu, closed, owner: ownerNode.uniqueId, pinned: editor.selectionVisuals.pinnedId };
        } finally {
          scene.pick = pick;
          scene.multiPickWithRay = multiPick;
          editor.clearCurrentSelection();
          editor.closeContextMenu();
        }
      }, id);
      assert.equal(selection.menu, `building_${String(original.row.seq).padStart(3, '0')}`);
      assert.equal(selection.closed, true);
      assert.equal(selection.pinned, selection.owner);
      assert.equal((await read()).writes, 0);
      console.log('Historical GIS OSM building resolves the same right-click and field selection without writes');
    }
    await open();
    for (const [key, value] of Object.entries({
      startHeight: original.row.startHeight, obstacleHeight: original.row.height, length: original.row.length,
      width: original.row.width, angle: original.row.angle,
    })) assert.equal(await control(key).inputValue(), String(value), `${label} prefills ${key}`);
    assert.equal(await control('shape').count(), 0, `${label} has no editable shape`);
    assert.doesNotMatch(await modal.innerText(), /形狀/);
    assert.equal((await read()).writes, 0, `${label} opening leaves the field unchanged`);

    const changes = {
      startHeight: original.row.startHeight + .4, obstacleHeight: original.row.height + .75,
      width: original.row.width * .9, length: original.row.length * .9, angle: original.row.angle + 11,
      color: '#2f6991',
    };
    await modal.evaluate((element, changes) => {
      for (const [key, value] of Object.entries(changes)) {
        const input = element.querySelector(`[formcontrolname="${key}"]`);
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, changes);
    await page.waitForFunction(({ id, height }) => window.__editScene.fieldDomainStore.snapshot.obstacles.find(row => row.id === id)?.height === height, { id, height: changes.obstacleHeight });
    const live = await read();
    assert.equal(live.writes, 1, `${label} edits are applied in one write`);
    assert.deepEqual(live.others, original.others);
    assert.equal(live.meshId, original.meshId);
    assert.equal(live.row.id, id);
    assert.equal(live.row.shape, original.row.shape);
    for (const key of ['startHeight', 'width', 'length', 'angle', 'color']) assert.equal(live.row[key], changes[key]);
    near(live.row.height, changes.obstacleHeight, .001);
    near(live.bottom, changes.startHeight, .025);
    near(live.top - live.bottom, changes.obstacleHeight, .025);
    if (label === 'landscape') {
      assert.deepEqual(live.colors, original.colors, 'landscape keeps its imported mesh materials');
    } else {
      assert.ok(live.colors.includes(changes.color), `${label} projects its color to the mesh`);
    }
    assert.equal(live.footprint.length, original.footprint.length);
    if (label === 'historical OSM') assert.equal(live.footprint.length, 6);
    await modal.getByRole('button', { name: '取消', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
    assert.deepEqual(await read(), live, `${label} cancel retains the live edit`);

    await open();
    assert.equal(await control('color').inputValue(), changes.color);
    await control('materialId').selectOption({ label: 'Fixture glass' });
    await page.waitForFunction(id => window.__editScene.fieldDomainStore.snapshot.obstacles.find(row => row.id === id)?.materialId === 9, id);
    const material = await read();
    assert.equal(material.writes, live.writes + 1);
    assert.equal(material.row.materialDecay, 6.25);
    assert.equal(material.row.materialName, 'Fixture glass');
    await modal.click({ position: { x: 8, y: 8 } });
    await modal.waitFor({ state: 'hidden' });
    assert.deepEqual(await read(), material, `${label} backdrop retains the live material edit`);

    await open();
    assert.equal(await control('materialId').locator('option:checked').textContent().then(text => text.trim()), 'Fixture glass');
    await modal.getByRole('button', { name: '確定', exact: true }).click();
    await modal.waitFor({ state: 'hidden' });
    const confirmed = await read();
    assert.deepEqual(confirmed, { ...material, writes: material.writes + 1 }, `${label} confirm submits once and closes`);
    await page.evaluate(() => window.__editScene.executeStoreTask('update'));
    const saved = state.stores.at(-1).obstacleList.find(item => item.name === id);
    assert.equal(saved.materialId, 9);
    assert.equal(saved.color, changes.color);
    near(saved.obstHeight, changes.obstacleHeight, .001);
    near(saved.position.heightM, changes.startHeight, .001);
    // The GIS API measures counterclockwise from east. The editor displays clockwise degrees.
    near(saved.angle, (360 - changes.angle % 360) % 360, .001);
    if (label === 'historical OSM') {
      assert.equal(saved.shape, 4);
      assert.equal(saved.obstLength, undefined);
      assert.equal(saved.obstWidth, undefined);
      const [persisted, scene] = await page.evaluate(({ id, points }) => {
        const c = window.__editScene;
        const mesh = c.sceneObjectRegistry.get(id).ownerNode;
        return [window.__gisTestCoordinates.footprint(points), mesh.metadata.footprintVertices
          .map(point => c.obstacleScene.sceneXZToFieldFootprintPoint(point.x, point.z))];
      }, { id, points: saved.footprintPoints });
      assertFootprint(persisted, scene);
    } else {
      near(saved.obstLength, changes.width, .001);
      near(saved.obstWidth, changes.length, .001);
    }
  } finally {
    await page.evaluate(() => window.obstacleSettingsSubscription.unsubscribe());
  }
  console.log(`GIS obstacle settings prefill, live changes, close and saved data passed: ${label}`);
}

async function enterGisEditor(page, bbox, projectName) {
  await page.waitForSelector('app-new-project');
  await page.evaluate(({ bbox, projectName }) => {
    const editor = window.ng.getComponent(document.querySelector('app-new-project'));
    editor.draft.setProjectMeta({ projectName, fieldMapSource: 'gis', networkType: '5G', band: 'n78' });
    editor.onCommittedFromPicker({ provider: 'osm', zoom: 17, committedAtISO: new Date().toISOString(), bbox });
  }, { bbox, projectName });
  await page.waitForSelector('app-edit-scene');
}

async function verifyCameraControls(page, projectName) {
  await page.waitForFunction(name => {
    const editor = window.__editScene;
    return editor?.fieldSettingsState.projectName === name && editor.fpsCamera && !editor.loading && editor.storedTaskId;
  }, projectName);
  const result = await page.evaluate(() => {
    const editor = window.__editScene;
    const canvas = editor.renderCanvas.nativeElement;
    const camera = editor.fpsCamera;
    const center = editor.floorMesh.getBoundingInfo().boundingBox.centerWorld;
    const radius = () => camera.position.subtract(center).length();
    const wheel = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
    canvas.dispatchEvent(wheel);
    const afterZoom = radius();
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    const zoomRatio = radius() / afterZoom;
    const azimuth = () => Math.atan2(camera.position.x - center.x, camera.position.z - center.z);
    const rect = canvas.getBoundingClientRect();
    const pointer = (target, type, button, x, y) => target.dispatchEvent(new PointerEvent(type, {
      pointerId: 91, pointerType: 'mouse', button, clientX: rect.left + x, clientY: rect.top + y,
      bubbles: true, cancelable: true,
    }));
    let menus = 0;
    const open = editor.openContextMenuFromScenePointer;
    editor.openContextMenuFromScenePointer = () => menus++;
    try {
      const beforeOrbit = azimuth();
      pointer(canvas, 'pointerdown', 0, 20, 20);
      pointer(window, 'pointermove', -1, 32, 20);
      pointer(window, 'pointerup', 0, 32, 20);
      const orbit = azimuth() - beforeOrbit;
      const start = camera.position.clone();
      pointer(canvas, 'pointerdown', 2, 20, 20);
      pointer(window, 'pointermove', -1, 40, 20);
      pointer(window, 'pointerup', 2, 40, 20);
      const pan = camera.position.subtract(start).length();
      pointer(canvas, 'pointerdown', 2, 20, 20);
      pointer(window, 'pointerup', 2, 20, 20);
      return {
        zoomRatio, wheelHandled: wheel.defaultPrevented, orbit: Math.atan2(Math.sin(orbit), Math.cos(orbit)), pan, menus,
        cameras: editor.scene.cameras.filter(item => item.name === 'fpsCamera').length,
        active: editor.scene.activeCamera === camera && editor.scene.cameraToUseForPointers === camera,
      };
    } finally {
      editor.openContextMenuFromScenePointer = open;
    }
  });
  assert.ok(result.wheelHandled && result.active);
  assert.equal(result.cameras, 1);
  near(result.zoomRatio, 1.1, .001);
  near(result.orbit, .06, .001);
  near(result.pan, 2, .001);
  assert.equal(result.menus, 1, 'right-click menu opens once and a right drag never opens it');

  await page.evaluate(() => {
    const editor = window.__editScene;
    editor.renderCanvas.nativeElement.focus();
    window.beforeCameraKey = editor.fpsCamera.position.clone();
  });
  await page.keyboard.down('w');
  try {
    await page.waitForFunction(() => window.__editScene.fpsCamera.position.subtract(window.beforeCameraKey).length() > 1,
      null, { timeout: 5000 });
  } finally {
    await page.keyboard.up('w');
  }
  for (const { key, direction } of [{ key: 'Space', direction: 1 }, { key: 'Shift', direction: -1 }]) {
    const before = await page.evaluate(() => window.__editScene.fpsCamera.position.y);
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(({ before, direction }) =>
        (window.__editScene.fpsCamera.position.y - before) * direction > .5, { before, direction }, { timeout: 5000 });
    } finally {
      await page.keyboard.up(key);
    }
  }

  const gizmoCalls = await page.evaluate(() => {
    const editor = window.__editScene;
    editor.spawnObstaclePrimitiveAt('box', window.__gisTestCoordinates.worldPoint([45, 55, 0]), 'ground');
    const row = editor.fieldDomainStore.snapshot.obstacles.at(-1);
    const owner = editor.sceneObjectRegistry.get(row.id).ownerNode;
    const camera = editor.scene.activeCamera;
    let detached = 0;
    let attached = 0;
    const detach = camera.detachControl;
    const attach = camera.attachControl;
    camera.detachControl = (...args) => { detached++; return detach.apply(camera, args); };
    camera.attachControl = (...args) => { attached++; return attach.apply(camera, args); };
    try {
      editor.selectionVisuals.attachGizmo(owner);
      editor.selectionVisuals.attachGizmo(owner);
      const { rotationGizmo, scaleGizmo } = editor.sceneRuntime.gizmos.gizmos;
      rotationGizmo.onDragStartObservable.notifyObservers({});
      rotationGizmo.onDragEndObservable.notifyObservers({});
      scaleGizmo.onDragStartObservable.notifyObservers({});
      scaleGizmo.onDragEndObservable.notifyObservers({});
      rotationGizmo.onDragStartObservable.notifyObservers({});
      editor.selectionVisuals.attachGizmo(null);
      rotationGizmo.onDragEndObservable.notifyObservers({});
      return { detached, attached, dragging: editor.selectionVisuals.gestures.usingGizmo };
    } finally {
      camera.detachControl = detach;
      camera.attachControl = attach;
      editor.selectionVisuals.attachGizmo(null);
    }
  });
  assert.deepEqual(gizmoCalls, { detached: 3, attached: 3, dragging: false },
    'a completed or cancelled gizmo gesture suspends and resumes the camera once');
}

async function verifyGisObjectGestures(page) {
  await page.evaluate(() => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const at = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 0]);
    const add = (x, y) => {
      editor.spawnObstaclePrimitiveAt('box', at(x, y), 'ground');
      const row = store.snapshot.obstacles.at(-1);
      return { row, mesh: editor.sceneObjectRegistry.get(row.id).ownerNode };
    };
    const [source, target] = [add(52, 66), add(91, 87)];
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const close = (a, b) => Math.abs(a - b) < .001;
    const rowFor = ({ row }) => store.snapshot.obstacles.find(item => item.id === row.id);
    const position = mesh => { mesh.computeWorldMatrix(true); return mesh.getAbsolutePosition().clone(); };
    const move = (mesh, x, y, z) => {
      const next = position(mesh);
      mesh.setAbsolutePosition(next.set(next.x + x, next.y + y, next.z + z));
    };
    const multiPick = editor.scene.multiPickWithRay;
    const commit = editor.selectionVisuals.commitTransform;
    const commits = [];
    let writes = 0;
    const subscription = store.state$.subscribe(() => { writes++; });
    editor.selectionVisuals.commitTransform = (owner, reason) => {
      commits.push([owner, reason]);
      commit.call(editor.selectionVisuals, owner, reason);
    };
    const select = mesh => {
      editor.scene.multiPickWithRay = () => [{ pickedMesh: mesh, distance: 1 }];
      editor.scene.onPointerObservable.notifyObservers({
        type: 1, event: new PointerEvent('pointerdown', { button: 0, pointerId: 71 }), pickInfo: null,
      }, 1);
    };
    const begin = mesh => {
      const drag = editor.selectionVisuals.gestures.moveBehavior;
      check(drag && mesh.behaviors.includes(drag), 'selected mesh owns the drag behavior');
      drag.startDrag(71, undefined, position(mesh));
      check(drag.dragging, 'Babylon starts the drag');
      return drag;
    };
    const key = (type, key) => window.dispatchEvent(new KeyboardEvent(type, { key, cancelable: true }));
    const unchanged = (before, label) => check(writes === before[0] && commits.length === before[1], label);
    const count = () => [writes, commits.length];
    const once = (before, owner, reason) => check(writes === before[0] + 1 && commits.length === before[1] + 1
      && commits.at(-1)[0] === owner && commits.at(-1)[1] === reason, `one ${reason} commit for the gesture owner`);

    try {
      const sourceStart = position(source.mesh);
      select(source.mesh);
      const oldDrag = begin(source.mesh);
      const beforeSwitch = count();
      move(source.mesh, 4, 0, 2);
      select(target.mesh);
      unchanged(beforeSwitch, 'switching the selection cancels the old drag without writeback');
      check(position(source.mesh).equalsWithEpsilon(sourceStart) && rowFor(source) === source.row
        && !source.mesh.behaviors.includes(oldDrag) && editor.selectionVisuals.gestures.moveOwner === target.mesh,
      'selection switch restores the previous mesh and moves the drag binding to the new mesh');
      oldDrag.onDragEndObservable.notifyObservers({});
      unchanged(beforeSwitch, 'detached drag cannot write back');

      const click = begin(target.mesh);
      const beforeClick = count();
      click.releaseDrag();
      unchanged(beforeClick, 'selection without movement does not write back');

      const horizontal = begin(target.mesh);
      const beforeMove = count();
      move(target.mesh, 5, 0, 3);
      horizontal.releaseDrag();
      once(beforeMove, target.mesh, 'position');
      check(close(rowFor(target).x, target.row.x + 5) && close(rowFor(target).y, target.row.y + 3), 'horizontal drag updates the target');
      const moved = rowFor(target);
      const afterMove = count();
      horizontal.onDragEndObservable.notifyObservers({});
      unchanged(afterMove, 'replayed body drag completion is ignored');

      key('keydown', 'Alt');
      const vertical = begin(target.mesh);
      check(vertical.options.dragAxis?.y === 1, 'Alt uses the world Y axis');
      move(target.mesh, 0, 2, 0);
      const beforeVertical = count();
      vertical.releaseDrag();
      once(beforeVertical, target.mesh, 'position');
      key('keyup', 'Alt');
      const raised = rowFor(target);
      check(raised.x === moved.x && raised.y === moved.y && close(raised.startHeight, moved.startHeight + 2), 'Alt drag only changes height');

      const cancelled = begin(target.mesh);
      const start = position(target.mesh);
      move(target.mesh, 3, 0, 1);
      const beforeEscape = count();
      key('keydown', 'Escape');
      cancelled.onDragEndObservable.notifyObservers({});
      unchanged(beforeEscape, 'Escape and a late completion event do not write');
      check(position(target.mesh).equalsWithEpsilon(start), 'Escape restores the mesh to its starting position');

      select(target.mesh);
      const interrupted = begin(target.mesh);
      const beforeCancel = count();
      move(target.mesh, 2, 0, 2);
      window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 71, pointerType: 'mouse' }));
      interrupted.onDragEndObservable.notifyObservers({});
      unchanged(beforeCancel, 'pointer cancellation and a late completion do not write');
      check(position(target.mesh).equalsWithEpsilon(start), 'pointer cancellation restores the mesh');

      editor.selectionVisuals.startGizmo(target.mesh);
      const { rotationGizmo, scaleGizmo } = editor.sceneRuntime.gizmos.gizmos;
      rotationGizmo.onDragStartObservable.notifyObservers({});
      target.mesh.rotation.y += .4;
      editor.selectionVisuals.selectedOwner = source.mesh;
      const beforeRotation = count();
      rotationGizmo.onDragEndObservable.notifyObservers({});
      once(beforeRotation, target.mesh, 'rotation');
      const rotated = rowFor(target);
      const afterRotation = count();
      rotationGizmo.onDragEndObservable.notifyObservers({});
      unchanged(afterRotation, 'replayed rotation completion is ignored');

      const originalScale = target.mesh.scaling.clone();
      scaleGizmo.onDragStartObservable.notifyObservers({});
      target.mesh.scaling.y *= 1.4;
      const beforeScaleCancel = count();
      select(source.mesh);
      scaleGizmo.onDragEndObservable.notifyObservers({});
      unchanged(beforeScaleCancel, 'switching a gizmo target cancels the previous scale');
      check(target.mesh.scaling.equalsWithEpsilon(originalScale) && rowFor(target) === rotated && rowFor(source) === source.row,
        'gizmo cancellation restores only its owner');

      const beforeScale = count();
      scaleGizmo.onDragStartObservable.notifyObservers({});
      source.mesh.scaling.y *= 1.2;
      scaleGizmo.onDragEndObservable.notifyObservers({});
      once(beforeScale, source.mesh, 'scale');
      check(rowFor(target) === rotated, 'completed scale only affects the active gizmo owner');
      const beforeIdleScale = count();
      scaleGizmo.onDragStartObservable.notifyObservers({});
      scaleGizmo.onDragEndObservable.notifyObservers({});
      unchanged(beforeIdleScale, 'gizmo without a transform change does not write back');

      const beforeDelete = count();
      editor.deleteSceneObjectByOwner(source.mesh);
      check(writes === beforeDelete[0] + 1 && commits.length === beforeDelete[1], 'deleting a selected mesh writes once without a transform commit');
      check(source.mesh.isDisposed() && !rowFor(source) && !editor.sceneObjectRegistry.has(source.row.id), 'selected mesh and field registration are removed');
      check(!editor.selectionVisuals.editingOwner && !editor.selectionVisuals.gestures.gizmoOwner && !editor.sceneRuntime.gizmos.attachedMesh,
        'deleting the owner releases its transform state and gizmo');
      check(!target.mesh.isDisposed() && rowFor(target) === rotated, 'deleting the selection preserves its neighbor');
    } finally {
      editor.scene.multiPickWithRay = multiPick;
      editor.selectionVisuals.commitTransform = commit;
      subscription.unsubscribe();
      editor.selectionVisuals.exitEditing();
      key('keyup', 'Alt');
    }
  });
}

async function verifyGisPlacement(page) {
  const rail = page.locator('app-left-sidebar button[title="行動終端"]');
  await rail.click();
  const terminal = page.locator('.leftsidepatal-btn').filter({ hasText: '行動終端' });
  await terminal.waitFor();
  await page.evaluate(() => {
    const editor = window.__editScene;
    const models = editor.stageModels;
    const load = models.ensure;
    const spawn = editor.spawnTerminalAt;
    const pick = editor.scene.pick;
    const requests = [];
    const placements = [];
    let point = window.__gisTestCoordinates.worldPoint([33, 45, 0]);
    models.ensure = model => model === 'terminal' ? new Promise(resolve => requests.push(resolve)) : load.call(models, model);
    editor.spawnTerminalAt = (position, surface) => placements.push([position.asArray(), surface]);
    editor.scene.pick = () => ({ hit: true, pickedPoint: point, pickedMesh: editor.floorMesh });
    window.pendingTerminalFixture = {
      requests, placements,
      press: () => editor.scene.onPointerObservable.notifyObservers({
        type: 1, event: new PointerEvent('pointerdown', { button: 0 }), pickInfo: null,
      }),
      move: () => {
        point = window.__gisTestCoordinates.worldPoint([85, 93, 0]);
        return point.asArray();
      },
      restore: () => {
        models.ensure = load;
        editor.spawnTerminalAt = spawn;
        editor.scene.pick = pick;
      },
    };
  });
  try {
    await terminal.click();
    const loadsAfterReplay = await page.evaluate(() => {
      const fixture = window.pendingTerminalFixture;
      fixture.press();
      fixture.press();
      return fixture.requests.length;
    });
    assert.equal(loadsAfterReplay, 1, 'one captured click starts one placement while its model is loading');
    await terminal.click();
    const result = await page.evaluate(async () => {
      const { press, move, requests, placements } = window.pendingTerminalFixture;
      const expected = move();
      press();
      requests[0]();
      await Promise.resolve();
      const spawnsAfterStaleResponse = placements.length;
      requests[1]();
      await Promise.resolve();
      return { spawnsAfterStaleResponse, placements, expected };
    });
    assert.equal(result.spawnsAfterStaleResponse, 0, 'the old model response cannot commit the newer placement');
    assert.deepEqual(result.placements, [[result.expected, 'ground']]);
    console.log('GIS placement consumes each click once and ignores superseded model responses');
  } finally {
    await page.evaluate(() => {
      window.pendingTerminalFixture.restore();
      delete window.pendingTerminalFixture;
    });
    await rail.click();
  }
}

async function verifyGisFrameUpdates(page, opening) {
  const updates = await page.evaluate(() => {
    const { scene, engine, sceneEditing, resultRays, sceneLabels } = window.__editScene;
    const effects = [
      [sceneEditing, 'applyModelVisibilityScale'],
      [resultRays, 'resize'],
      [sceneLabels, 'update'],
    ];
    const calls = effects.map(() => 0);
    const originals = effects.map(([object, method], index) => {
      const original = object[method];
      object[method] = function (...args) {
        calls[index]++;
        return original.apply(this, args);
      };
      return original;
    });
    try {
      scene.onBeforeRenderObservable.notifyObservers(scene);
      return { calls, loops: engine.activeRenderLoops.length };
    } finally {
      effects.forEach(([object, method], index) => { object[method] = originals[index]; });
    }
  });
  assert.deepEqual(updates, { calls: [1, 1, 1], loops: 1 }, `${opening} updates models, rays and labels once per frame`);
}

async function verifyGisEngineLifecycle(browser, origin) {
  const { page, state, errors } = await fixture(browser, origin);
  try {
    await page.goto(origin + '/project/new');
    await page.evaluate(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...options) {
        return type.includes('webgl') ? null : getContext.call(this, type, ...options);
      };
      window.resumeGraphics = () => { HTMLCanvasElement.prototype.getContext = getContext; };
    });
    await enterGisEditor(page, bboxA, 'Graphics startup retry');
    const retry = page.getByRole('button', { name: '再試一次', exact: true });
    await retry.waitFor({ timeout: 5000 });
    assert.equal(state.queries.length, 0, 'opening waits for a usable graphics context');
    assert.equal(await page.evaluate(() => !window.__editScene.engine && !window.__editScene.scene), true);

    await page.evaluate(() => window.resumeGraphics());
    await retry.click();
    await page.waitForFunction(() => {
      const editor = window.__editScene;
      return editor?.storedTaskId && editor.fpsCamera && !editor.loading;
    });
    const initialWidth = await page.evaluate(() => {
      const editor = window.__editScene;
      editor.babylonHostRef.nativeElement.style.width = '70%';
      return editor.engine.getRenderWidth(true);
    });
    await page.waitForFunction(width => {
      const { engine } = window.__editScene;
      return engine.activeRenderLoops.length === 1 && engine.getRenderWidth(true) < width;
    }, initialWidth);
    await verifyGisFrameUpdates(page, 'graphics retry');
    assert.deepEqual(errors, []);
    console.log('Babylon startup failure can retry and resize the recovered rendering surface');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    await page.close();
  }
}

async function verifyGisCameraLifecycle(browser, origin) {
  const { page, state, errors } = await fixture(browser, origin);
  let releaseMap;
  try {
    await page.goto(origin + '/project/new');
    state.hold = new Promise(resolve => { releaseMap = resolve; });
    const firstRequest = page.waitForRequest(req => req.url().endsWith('/interpreter'));
    await enterGisEditor(page, bboxA, 'Camera failure and retry');
    await firstRequest;
    await page.evaluate(() => {
      const editor = window.__editScene;
      const runtime = editor.sceneRuntime;
      const init = runtime.mountEditStage.bind(runtime);
      runtime.mountEditStage = async (...args) => {
        await init(...args);
        runtime.mountEditStage = init;
        editor.spawnObstaclePrimitiveAt('box', window.__gisTestCoordinates.worldPoint([55, 75, 0]), 'ground');
        const row = editor.fieldDomainStore.snapshot.obstacles.at(-1);
        const mesh = editor.sceneObjectRegistry.get(row.id).ownerNode;
        const start = mesh.getAbsolutePosition().clone();
        editor.selectionVisuals.startDrag(mesh);
        const drag = editor.selectionVisuals.gestures.moveBehavior;
        drag.startDrag(73, undefined, start);
        if (!drag.dragging) throw Error('fixture could not start an object drag');
        mesh.setAbsolutePosition(start.clone().addInPlaceFromFloats(2, 0, 1));
        window.failedGesture = { drag, row, mesh, start };
        throw Error('fixture failed after camera bindings');
      };
    });
    state.hold = null;
    releaseMap();
    await page.getByText('地圖載入失敗，請再試一次', { exact: true }).waitFor();
    assert.deepEqual(state.stores, [], 'an opening that fails after binding the camera never starts an automatic save');
    const cancelledByRetry = await page.evaluate(() => {
      const { drag, row, mesh, start } = window.failedGesture;
      drag.onDragEndObservable.notifyObservers({});
      return !drag.dragging && !mesh.behaviors.includes(drag) && mesh.getAbsolutePosition().equalsWithEpsilon(start)
        && window.__editScene.fieldDomainStore.snapshot.obstacles.includes(row);
    });
    assert.ok(cancelledByRetry, 'failed initialization cancels and detaches the active object drag without writing');
    await page.evaluate(() => window.__editScene.draft.setHistoryDetailDraft({
      taskId: 'unrelated-late-history', taskName: 'Unrelated history', input: { map: {} },
    }));
    await page.getByRole('button', { name: '再試一次', exact: true }).click();
    await verifyCameraControls(page, 'Camera failure and retry');
    await verifyGisFrameUpdates(page, 'camera retry');
    assert.equal(await page.evaluate(() => window.__editScene.storedTaskId), 'map-project', 'retry uses only its initial project data');
    assert.deepEqual(state.stores.map(({ action }) => action), ['create']);
    assert.ok(state.stores[0].obstacleList.some(row => row.shape === 4 && row.footprintPoints?.length > 2),
      'the first automatic save includes the registered OSM footprint');
    await page.evaluate(() => window.__editScene.draft.consumeHistoryDetailDraft());
    await verifyGisObjectGestures(page);
    await verifyGisPlacement(page);

    await page.evaluate(async () => {
      const editor = window.__editScene;
      const canvas = editor.renderCanvas.nativeElement;
      const row = editor.fieldDomainStore.snapshot.obstacles.at(-1);
      const mesh = editor.sceneObjectRegistry.get(row.id).ownerNode;
      editor.selectionVisuals.startGizmo(mesh);
      const rotation = editor.sceneRuntime.gizmos.gizmos.rotationGizmo;
      rotation.onDragStartObservable.notifyObservers({});
      mesh.rotation.y += .3;
      window.exitedEditor = { editor, canvas, rotation, row, engine: editor.engine, scene: editor.scene,
        render: editor.engine.activeRenderLoops[0] };
      canvas.dispatchEvent(new PointerEvent('pointerdown', {
        pointerId: 92, pointerType: 'mouse', button: 2, bubbles: true, cancelable: true,
      }));
      await editor.router.navigate(['/project/new']);
    });
    const inputHandledWithoutEditor = await page.evaluate(() => {
      const down = new KeyboardEvent('keydown', { key: 'Alt', cancelable: true });
      window.dispatchEvent(down);
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
      const move = new PointerEvent('pointermove', { pointerId: 92, pointerType: 'mouse', clientX: 20, cancelable: true });
      window.dispatchEvent(move);
      return { alt: down.defaultPrevented, pointer: move.defaultPrevented };
    });
    assert.deepEqual(inputHandledWithoutEditor, { alt: false, pointer: false },
      'the route without an editor does not intercept Alt or a pointer gesture left in progress');
    state.hold = new Promise(resolve => { releaseMap = resolve; });
    const pendingRequest = page.waitForRequest(req => req.url().endsWith('/interpreter') && queryBounds(req).west === bboxA.west);
    await enterGisEditor(page, bboxA, 'Camera abandoned during loading');
    await pendingRequest;
    assert.equal(state.stores.length, 1, 'a project still loading its map has no automatic save');
    await page.evaluate(async () => {
      const editor = window.__editScene;
      const icons = editor.modelToolIconService;
      const { get5gOutdoorAntennaThumbnail, getGlbThumbnail } = icons;
      let finishThumbnail;
      icons.get5gOutdoorAntennaThumbnail = () => new Promise(resolve => { finishThumbnail = resolve; });
      icons.getGlbThumbnail = async () => null;
      const thumbnail = editor.loadAntennaToolbarIcons().then(() => null, error => error.message);
      icons.get5gOutdoorAntennaThumbnail = get5gOutdoorAntennaThumbnail;
      icons.getGlbThumbnail = getGlbThumbnail;
      window.abandonedEditor = { editor, canvas: editor.renderCanvas.nativeElement, engine: editor.engine, scene: editor.scene,
        render: editor.engine.activeRenderLoops[0], thumbnail, finishThumbnail };
      await editor.router.navigate(['/project/new']);
    });
    state.createId = 'map-project-reopened';
    await enterGisEditor(page, bboxB, 'Camera quickly reopened');
    await verifyCameraControls(page, 'Camera quickly reopened');
    await verifyGisFrameUpdates(page, 'quick reopen');
    await verifyGisObjectGestures(page);
    state.hold = null;
    releaseMap();

    const afterExit = await page.evaluate(async () => {
      const current = window.__editScene;
      const exited = [window.exitedEditor, window.abandonedEditor];
      const abandoned = window.abandonedEditor;
      const lateIcon = 'data:image/png;base64,late-gis-thumbnail';
      abandoned.finishThumbnail(lateIcon);
      const thumbnailError = await abandoned.thumbnail;
      const thumbnailUpdated = abandoned.editor.antennaShapes.some(shape => shape.icon === lateIcon);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', cancelable: true }));
      const alt = [...exited.map(({ editor }) => editor), current].map(editor => editor.sceneRuntime.camera?.altHeld ?? false);
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt' }));
      const oldWheelHandled = exited.map(({ canvas }) => {
        const event = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true });
        canvas.dispatchEvent(event);
        return event.defaultPrevented;
      });
      const { rotation, row, editor } = window.exitedEditor;
      rotation.onDragEndObservable.notifyObservers({});
      let lateRenders = 0;
      for (const previous of exited) {
        previous.scene.render = () => { lateRenders++; };
        previous.render();
      }
      return {
        alt, oldWheelHandled, lateRenders, thumbnailError, thumbnailUpdated,
        scenesReleased: exited.every(({ editor }) => editor.scene === null && editor.engine === null && !editor.fpsCamera),
        runtimesReleased: exited.every(({ engine, scene }) => scene.isDisposed && engine.activeRenderLoops.length === 0),
        currentRenderLoops: current.engine.activeRenderLoops.length,
        project: {
          taskId: current.storedTaskId,
          bbox: current.committedMapData.bbox,
          gpsOrigin: [current.fieldSettingsState.gpsOriginLat, current.fieldSettingsState.gpsOriginLon],
        },
        gestureReleased: !editor.selectionVisuals.gestures.usingGizmo && editor.fieldDomainStore.snapshot.obstacles.includes(row),
      };
    });
    assert.deepEqual(afterExit, { alt: [false, false, true], oldWheelHandled: [false, false], lateRenders: 0,
      thumbnailError: null, thumbnailUpdated: false, scenesReleased: true,
      runtimesReleased: true, currentRenderLoops: 1, gestureReleased: true,
      project: { taskId: 'map-project-reopened', bbox: bboxB, gpsOrigin: afterExit.project.gpsOrigin } });
    near(afterExit.project.gpsOrigin[0], bboxB.south, .0000002);
    near(afterExit.project.gpsOrigin[1], bboxB.west, .0000002);
    assert.deepEqual(state.stores.map(({ action }) => action), ['create', 'create'],
      'successful openings create once each and the abandoned request stays excluded');
    assert.deepEqual(errors, []);
    console.log('GIS camera navigation and event teardown passed after retry, quick exit and re-entry');
  } catch (error) {
    await captureFailure(error);
    throw error;
  } finally {
    releaseMap?.();
    await page.close();
  }
}

async function verify(browser,origin){
  const {page,state,errors}=await fixture(browser,origin);
  try{
    await openPicker(page,origin);
    let release;
    state.hold=new Promise(resolve=>release=resolve);
    const firstQuery=page.waitForRequest(req=>req.url().endsWith('/interpreter'));
    await selectBBox(page,bboxA);
    await firstQuery;
    await page.evaluate(()=>window.oldPreviewController=window.ng.getComponent(document.querySelector('app-map-picker')).previewLoad.request);
    await selectBBox(page,bboxB);
    await waitPreview(page);
    await validatePreview(page,bboxB);
    assert.equal(await page.evaluate(()=>window.oldPreviewController.signal.aborted),true);
    state.hold=null;release();
    const shifted={...bboxB,west:bboxB.west+.00001,east:bboxB.east+.00001};
    await selectBBox(page,shifted);
    await waitPreview(page);
    await validatePreview(page,shifted);
    console.log('Rapid bbox switching cancelled old work and preserved the exact small bbox change');

    state.fail=4;
    const failedBox={...shifted,south:shifted.south+.0001,north:shifted.north+.0001};
    await selectBBox(page,failedBox);
    await page.waitForFunction(()=>window.ng.getComponent(document.querySelector('app-map-picker')).previewStatus==='error');
    const failure=await page.evaluate(()=>{
      const c=window.ng.getComponent(document.querySelector('app-map-picker'));
      return {busy:c.isGenerating,ready:c.canConfirmMap,roots:c.previewScene.transformNodes.filter(n=>n.name==='mapPreviewRoot').length};
    });
    assert.deepEqual(failure,{busy:false,ready:false,roots:0});
    await page.evaluate(()=>window.ng.getComponent(document.querySelector('app-map-picker')).onRetry());
    await waitPreview(page);
    await validatePreview(page,failedBox);
    console.log('Gateway timeout exhausted backups, cleared partial assets and retried the same bbox');

    await page.evaluate(()=>window.ng.getComponent(document.querySelector('app-map-picker')).onConfirm());
    await page.waitForFunction(()=>window.__editScene?.floorMesh&&!window.__editScene.loading&&window.__editScene.storedTaskId);
    await verifyGisFrameUpdates(page, 'new project');
    const buildingHistory=await verifyBuildingSync(page,state);
    const source=await page.evaluate(()=>{
      const c=window.__editScene;
      if(c.fieldDomainStore.snapshot.obstacles.length!==3)throw Error('Building rows were not restored');
      c.spawnObstaclePrimitiveAt('box',window.__gisTestCoordinates.worldPoint([40,60,2]),'ground');
      const row=c.fieldDomainStore.snapshot.obstacles.at(-1);
      const owner=c.sceneObjectRegistry.get(row.id).ownerNode;
      const parent=new c.scene.transformNodes[0].constructor('roundtrip_parent',c.scene);
      parent.position.set(7,0,11);parent.rotation.y=.3;
      owner.setParent(parent,true);
      const mesh=owner.getChildMeshes(false).find(m=>m.getTotalVertices()>0)||owner;
      for(const name of ['signal_heat_ray_export_probe','GiZmO_export_probe','geometry_export_probe']) {
        mesh.clone(name,parent,true).setEnabled(true);
      }
      c.fieldSettingsState.projectName='Map Export: GIS? Fixture';
      mesh.computeWorldMatrix(true);
      const b=mesh.getBoundingInfo().boundingBox;
      return {name:mesh.name,min:b.minimumWorld.asArray(),max:b.maximumWorld.asArray(),vertices:mesh.getTotalVertices(),indices:mesh.getTotalIndices(),bbox:c.committedMapMeta.bbox};
    });
    assert.deepEqual(source.bbox,failedBox);
    await failExport(page);
    const gis=await exportFile(page);
    assert.equal(gis.fileName,'Map_Export__GIS__Fixture.glb');
    assert.ok(gis.json.nodes.some(n=>n.name==='roundtrip_parent'));
    assert.ok(gis.json.nodes.some(n=>n.name==='geometry_export_probe'));
    await importExportedFile(page,gis);
    const imported=await modelBounds(page,'base_'+source.name);
    assert.deepEqual([imported.vertices,imported.indices],[source.vertices,source.indices]);
    for(const axis of [0,1,2]){near(imported.min[axis],source.min[axis]);near(imported.max[axis],source.max[axis]);}
    console.log('GIS GLB export reimported with nested transforms, indices and world bounds preserved');

    await failExport(page,true);
    const glb=await exportFile(page,true);
    assert.equal(glb.fileName,'Roundtrip_model.glb');
    assert.ok(glb.json.nodes.every(n=>n.name!=='glbmap_ground_picker'));
    await importExportedFile(page,glb,true);
    const twice=await modelBounds(page,'base_'+imported.name);
    assert.deepEqual([twice.vertices,twice.indices],[imported.vertices,imported.indices]);
    for(const axis of [0,1,2]){near(twice.min[axis],imported.min[axis]);near(twice.max[axis],imported.max[axis]);}
    console.log('GLB export reimported; both success and failure restored live geometry, materials and textures');
    await verifyBuildingHistory(page,state,buildingHistory);
    await verifyGisFrameUpdates(page, 'historical project');
    await verifyObstacleSettings(page,state,buildingHistory.edited.id,'historical OSM');
    const box = await page.evaluate(async () => {
      const c = window.__editScene;
      const at = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 0]);
      const store = c.fieldDomainStore;
      c.spawnObstaclePrimitiveAt('box', at(48, 60), 'ground');
      const id = store.snapshot.obstacles.at(-1).id;
      await c.sceneRuntime.models.ensure('tree');
      c.spawnLandscapeFromTemplate('tree', at(54, 72), 'ground');
      return id;
    });
    await page.waitForFunction(() => window.__editScene.fieldDomainStore.snapshot.obstacles.some(row => row.shape === 'tree'));
    const tree = await page.evaluate(() => window.__editScene.fieldDomainStore.snapshot.obstacles.find(row => row.shape === 'tree').id);
    await verifyObstacleSettings(page,state,box,'primitive');
    await verifyObstacleSettings(page,state,tree,'landscape');
    assert.deepEqual(errors,[]);
  } catch (error) {
    await captureFailure(error);
    throw error;
  }finally{await page.close();}
}
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const origin='http://127.0.0.1:'+server.address().port;
  try{
    if (process.argv.includes('--gis-camera-lifecycle')) {
      await verifyGisCameraLifecycle(browser, origin);
      return;
    }
    if (process.argv.includes('--gis-building')) {
      await verify(browser, origin);
      return;
    }
    if (process.argv.includes('--glb-scene-retry')) {
      await verifyGlbSceneRetry(browser, origin);
      return;
    }
    if (process.argv.includes('--glb-furniture')) {
      await verifyGlbFurnitureSync(browser, origin);
      return;
    }
    if (process.argv.includes('--glb-interaction')) {
      await verifyGlbInteraction(browser, origin);
      return;
    }
    if (process.argv.includes('--glb-placement')) {
      await verifyGlbPlacement(browser, origin);
      return;
    }
    if (process.argv.includes('--glb-preview')) {
      await verifyGlbPreviewCoverage(browser, origin);
      return;
    }
    if (process.argv.includes('--glb-export-lifecycle')) {
      await verifyGlbExportLifecycle(browser, origin);
      return;
    }
    await verifyGlbSaveAvailability(browser, origin);
    if (!process.argv.includes('--glb-save')) {
      await verifyGlbPreviewCoverage(browser, origin);
      await verifyGlbSceneRetry(browser, origin);
      await verifyGlbFurnitureSync(browser, origin);
      await verifyGlbInteraction(browser, origin);
      await verifyGlbPlacement(browser, origin);
      await verifyGlbExportLifecycle(browser, origin);
      await verifyGisEngineLifecycle(browser,origin);await verifyGisCameraLifecycle(browser,origin);await verify(browser,origin);
    }
  } catch (error) {
    await captureFailure(error);
    throw error;
  }
  finally{await browser.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());

