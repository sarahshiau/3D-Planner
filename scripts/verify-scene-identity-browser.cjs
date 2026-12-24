const { installGisEditorAccess } = require('./gis-editor-browser.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, process.env.PLANNER_BROWSER_DIST || '../dist/digital-twin-ui');
const saves = [];
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg', '.glb': 'model/gltf-binary',
};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jpX8AAAAASUVORK5CYII=','base64');
let historical;
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost'), file=path.resolve(root,'.'+u.pathname);
 if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(404).end();return;}
 const filePath=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(root,'index.html');
 res.setHeader('Content-Type',mime[path.extname(filePath)]??'application/octet-stream');
 fs.createReadStream(filePath).pipe(res);
});
const near = (actual, expected, tolerance) => {
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);
};

function readSavedRegionPoints(page, shape) {
  return page.evaluate(shape => {
    const fieldPoint = point => {
      const { x, y } = window.__gisTestCoordinates.fieldPoint(point);
      return [x, y];
    };
    return { vertices: shape.vertices.map(fieldPoint), center: fieldPoint(shape.rotateCenter) };
  }, shape);
}

async function verifyPlanningModeEvent(page, selector) {
  const editorMode = () => page.evaluate(selector => window.ng.getComponent(document.querySelector(selector)).goalMode, selector);
  assert.equal(await editorMode(), 'simulation');
  await page.evaluate(selector => window.ng.getComponent(document.querySelector(selector)).handleRightPanelChange('task'), selector);
  const panel = page.locator('app-edit-task-panel');
  await panel.getByText('以整體場域為主進行規劃', { exact: true }).click();
  assert.equal(await editorMode(), 'planning');
  const simulation = panel.getByText('進行現有場域訊號模擬', { exact: true });
  const dialog = page.locator('.planner-modal-card').filter({ hasText: '是否繼續執行' });
  await simulation.click();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('app-edit-task-panel .mode-option.is-active')?.textContent.includes('以整體場域為主進行規劃'));
  assert.equal(await editorMode(), 'planning');
  await simulation.click();
  await dialog.getByRole('button', { name: '確定', exact: true }).click();
  await page.waitForFunction(selector => window.ng.getComponent(document.querySelector(selector)).goalMode === 'simulation', selector);
}

async function verifyFieldCardEvent(page, selector) {
  const expected = await page.evaluate(selector => {
    const editor = window.ng.getComponent(document.querySelector(selector));
    editor.handleRightPanelChange('field');
    const rowId = editor.fieldDomainStore.snapshot.obstacles[0].id;
    const owner = editor.sceneObjectRegistry?.get(rowId)?.ownerNode ?? editor.fieldScene.findSceneOwnerByRowId(rowId);
    return { rowId, ownerId: owner.uniqueId };
  }, selector);
  const panel = page.locator('app-edit-field-panel');
  await panel.getByRole('button', { name: /場域障礙物資訊/ }).click();
  await panel.locator('.obstacle-item .obstacle-header > span').first().click();
  await page.waitForFunction(({ selector, expected }) => {
    const editor = window.ng.getComponent(document.querySelector(selector));
    const selected = selector === 'app-edit-scene' ? editor.sceneRuntime.gizmos?.attachedMesh : editor.selectedMesh;
    return editor.selectedContextRowId === expected.rowId && selected?.uniqueId === expected.ownerId;
  }, { selector, expected });
  assert.equal(await panel.locator('.obstacle-item.is-selected').count(), 1);
  await page.evaluate(selector => window.ng.getComponent(document.querySelector(selector)).handleRightPanelChange(null), selector);
  console.log(`${selector} planning mode, confirmation, and field card selection passed`);
}

async function verifyGisFieldSceneSync(page, kind) {
  await page.evaluate(() => window.__editScene.handleRightPanelChange('field'));
  await page.waitForSelector('app-edit-field-panel');
  await page.evaluate((kind) => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const fixtures = {
      ue: {
        list: 'ueList', update: 'updateUe', changePosition: 'onUePositionChange', remove: 'onClearUe',
        settings: { rxGain: 4 },
      },
      intelligentPanel: {
        list: 'intelligentPanels', update: 'updateIntelligentPanel', changePosition: 'onRisPositionChange',
        remove: 'onClearIntelligentPanel', settings: { risID: 50, profileID: 51, insHorizontal: 23, insVertical: 7 },
      },
      candidateRis: {
        list: 'candidateRis', update: 'updateCandidateRis', changePosition: 'onCandidateRisPositionChange',
        remove: 'onClearAvailablePanel', settings: { installation: 'Ceiling', risId: 37, profileId: 38 },
      },
      candidateBs: {
        list: 'candidateBs', update: 'updateCandidateBs', changePosition: 'onCandidateBsPositionChange',
        remove: 'onClearAvailableBs', settings: { installation: 'Hanging' },
      },
      existingBs: {
        list: 'existingBs', update: 'updateExistingBs', changePosition: 'onExistingBsPositionChange',
        remove: 'onClearExistingBs', protocol: '5G', settings: { txPower: 27 },
      },
      wifiAp: {
        list: 'existingBs', update: 'updateExistingBs', changePosition: 'onExistingBsPositionChange',
        remove: 'onClearExistingBs', protocol: 'Wi-Fi', settings: { wifiChannel: '38', wifiBandwidth: 40 },
      },
    };
    const { list, update, changePosition, remove, protocol, settings } = fixtures[kind];
    const target = store.snapshot[list].find(row => protocol == null || row.protocol === protocol);
    if (!target) throw Error("Missing source: " + kind);
    store[update](target.id, settings);
    const source = store.snapshot[list].find(row => row.id === target.id);
    const sourceOwner = editor.sceneObjectRegistry.get(source.id).ownerNode;
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const world = (owner) => {
      owner.computeWorldMatrix(true);
      return owner.getAbsolutePosition().asArray();
    };
    const near = (actual, expected) => actual.every((value, axis) => Math.abs(value - expected[axis]) < 0.0001);
    const sourceWorld = world(sourceOwner);
    const otherRows = store.snapshot[list].filter(row => row.id !== source.id).map(row => {
      const owner = editor.sceneObjectRegistry.get(row.id).ownerNode;
      return { row, owner, position: world(owner) };
    });
    let emissions = 0;
    const subscription = store.state$.subscribe(() => { emissions++; });
    const expectWrites = (count, action, message) => {
      const before = emissions;
      action();
      check(emissions - before === count, message + ': ' + (emissions - before));
    };
    const currentRow = (id) => store.snapshot[list].find(row => row.id === id);
    const checkRisPosition = (row) => {
      if (kind !== 'intelligentPanel') return;
      check(row.position && near([row.position.x, row.position.y, row.position.z], [row.x, row.y, row.z]),
        'RIS position alias matches the field coordinates');
    };
    try {
      expectWrites(1, () => editor.duplicateSceneObjectByOwner(sourceOwner), 'duplicate writes once');
      const copy = store.snapshot[list].at(-1);
      const clone = editor.sceneObjectRegistry.get(copy.id).ownerNode;
      check(copy.id !== source.id && clone.uniqueId !== sourceOwner.uniqueId
        && copy.ownerMeshId === clone.uniqueId, 'copy has distinct field and mesh IDs');
      check(Object.entries(settings).every(([key, value]) => copy[key] === value), 'copy keeps equipment settings');
      if (protocol) {
        check(copy.protocol === protocol, 'copy keeps radio protocol');
        check(copy.radioConfig && source.radioConfig && copy.radioConfig !== source.radioConfig
          && JSON.stringify(copy.radioConfig) === JSON.stringify(source.radioConfig),
        'copy has independent radio settings');
        if (source.antenna) {
          check(copy.antenna !== source.antenna && JSON.stringify(copy.antenna) === JSON.stringify(source.antenna),
            'copy has independent antenna data');
        }
      }
      checkRisPosition(copy);
      const baselineSource = currentRow(source.id);
      const baselineCopyWorld = world(clone);

      const position = { x: copy.x + 0.02, y: copy.y, z: copy.z };
      expectWrites(1, () => panel[changePosition](copy, position), 'panel edit writes once');
      check(near(world(clone), [baselineCopyWorld[0] + 0.02, baselineCopyWorld[1], baselineCopyWorld[2]]),
        'panel projects the two-centimeter change to the copy');
      checkRisPosition(currentRow(copy.id));
      if (protocol) {
        const label = editor.antennaLabels.find(item => item.ownerUniqueId === clone.uniqueId);
        check(label?.title === (kind === 'wifiAp' ? 'WiFi AP' : '基站'), 'copy keeps the protocol label');
      }
      expectWrites(0, () => panel[changePosition](copy, position), 'identical panel edit has no write');
      check(currentRow(source.id) === baselineSource && near(world(sourceOwner), sourceWorld), 'panel leaves the source in place');

      expectWrites(1, () => panel.onActorYawChange(protocol ? 'existingBs' : kind, copy.id, 45), 'panel yaw writes once');
      check(Math.abs(clone.rotation.y - Math.PI / 4) < 0.0001, 'panel projects yaw to the copy');
      expectWrites(1, () => store[update](copy.id, { angle: undefined }), 'legacy yaw stays unset without a projection write');
      check(currentRow(copy.id).angle === undefined, 'rendering does not fill legacy yaw');

      const beforeDrag = currentRow(copy.id);
      editor.selectionVisuals.selectedOwner = sourceOwner;
      editor.selectionVisuals.bindMove(clone);
      const drag = editor.selectionVisuals.gestures.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      clone.computeWorldMatrix(true);
      const dragTarget = clone.getAbsolutePosition().clone();
      dragTarget.x += 6;
      dragTarget.z += 2;
      clone.setAbsolutePosition(dragTarget);
      clone.computeWorldMatrix(true);
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'drag commits once');
      const moved = currentRow(copy.id);
      checkRisPosition(moved);
      check(near([moved.x, moved.y, moved.z], [beforeDrag.x + 6, beforeDrag.y + 2, beforeDrag.z]), 'drag writes the copy field position');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'replayed drag end has no write');
      editor.selectionVisuals.gestures.detachMove();
      check(currentRow(source.id) === baselineSource && near(world(sourceOwner), sourceWorld), 'drag leaves the source in place');

      if (kind === 'intelligentPanel') {
        const sourceYaw = sourceOwner.rotation.y;
        const selection = { kind, rowId: copy.id, sectionId: 'intelligentPanels' };
        const openProperties = () => {
          editor.clearCurrentSelection();
          editor.onFieldCardSelect(selection);
          editor.selectionVisuals.selectedMesh = clone;
          editor.onMenuAction('properties');
          check(editor.isPropertiesMode && editor.propertiesCoordKey === copy.id, 'properties panel targets the selected RIS');
        };
        openProperties();
        const coordinate = { x: moved.x + 1, y: moved.y + 2, z: moved.z + 0.5 };
        expectWrites(1, () => editor.onPropertiesCoordinateChange(coordinate), 'RIS properties coordinate writes once');
        expectWrites(0, () => editor.onPropertiesCoordinateChange(coordinate), 'identical RIS properties coordinate has no write');
        expectWrites(1, () => editor.onPropertiesYawChange(32.126), 'RIS properties yaw writes once');
        expectWrites(0, () => editor.onPropertiesYawChange(32.126), 'identical RIS properties yaw has no write');
        const committed = currentRow(copy.id);
        checkRisPosition(committed);
        check(near([committed.x, committed.y, committed.z], [coordinate.x, coordinate.y, coordinate.z])
          && committed.angle === 32.13 && Math.abs(clone.rotation.y - 32.13 * Math.PI / 180) < 0.0001,
        'RIS properties project normalized coordinates and angle');
        expectWrites(0, () => editor.confirmChanges(), 'confirming a live RIS edit has no extra write');
        const committedWorld = world(clone);
        const committedYaw = clone.rotation.y;
        check(currentRow(copy.id) === committed && panel.intelligentPanelList.find(row => row.id === copy.id) === committed,
          'confirmed coordinates and yaw remain in the field list');
        openProperties();
        expectWrites(0, () => editor.cancelChanges(), 'cancel without editing does not write');
        openProperties();
        expectWrites(1, () => editor.onPropertiesCoordinateChange({ ...coordinate, x: coordinate.x + 1 }),
          'RIS property changes apply live before cancel');
        expectWrites(1, () => editor.onPropertiesYawChange(-63), 'RIS yaw applies live before cancel');
        editor.selectionVisuals.selectedMesh = sourceOwner;
        expectWrites(1, () => editor.cancelChanges(), 'cancel restores the edited RIS in one write');
        expectWrites(0, () => editor.cancelChanges(), 'replayed cancel does not write');
        const restored = currentRow(copy.id);
        checkRisPosition(restored);
        check(near([restored.x, restored.y, restored.z], [committed.x, committed.y, committed.z])
          && restored.angle === committed.angle && panel.intelligentPanelList.find(row => row.id === copy.id) === restored,
        'cancel restores the field row and list coordinates and yaw');
        check(near(world(clone), committedWorld) && Math.abs(clone.rotation.y - committedYaw) < 0.0001,
          'cancel restores the scene coordinates and yaw');
        expectWrites(1, () => store[update](copy.id, { angle: undefined, position: undefined }), 'load a legacy RIS pose');
        openProperties();
        expectWrites(1, () => editor.onPropertiesCoordinateChange({ ...coordinate, x: coordinate.x + 2 }), 'edit a legacy RIS position');
        expectWrites(1, () => editor.onPropertiesYawChange(-20), 'edit a legacy RIS yaw');
        expectWrites(1, () => editor.cancelChanges(), 'cancel restores the legacy RIS pose in one write');
        const legacy = currentRow(copy.id);
        check(legacy.angle === undefined && legacy.position === undefined && near(world(clone), committedWorld)
          && Math.abs(clone.rotation.y - committedYaw) < 0.0001, 'cancel preserves an unset legacy yaw and its original scene transform');
        check(currentRow(source.id) === baselineSource && near(world(sourceOwner), sourceWorld)
          && sourceOwner.rotation.y === sourceYaw,
          'RIS properties leave the source in place');
      }

      expectWrites(1, () => panel[remove](moved), 'panel delete writes once');
      check(!currentRow(copy.id) && !editor.sceneObjectRegistry.has(copy.id) && clone.isDisposed(), 'panel deletes the copy and its owner');
      expectWrites(0, () => panel[remove](moved), 'replayed panel delete has no write');
      check(otherRows.every(({ row, owner, position }) => currentRow(row.id) === row && !owner.isDisposed()
        && near(world(owner), position)), 'copy, edit, drag and delete leave other objects in place');
      check(!sourceOwner.isDisposed() && currentRow(source.id) === baselineSource
        && near(world(sourceOwner), sourceWorld), 'delete leaves the source in place');
    } finally {
      subscription.unsubscribe();
      editor.selectionVisuals.gestures.detachMove();
      editor.selectionVisuals.selectedOwner = null;
      editor.handleRightPanelChange(null);
    }
  }, kind);
  console.log('GIS panel and drag synchronization, copy/delete isolation, and idempotent commits passed:', kind);
}

async function verifyGisRightClickTargets(page) {
  const cases = [['intelligentPanels', 1], ['candidateRis', 0], ['candidateBs', 0]];
  for (const [list, index] of cases) {
    const result = await page.evaluate(({ list, index }) => {
      const editor = window.__editScene;
      const { scene, fieldDomainStore: store } = editor;
      const row = store.snapshot[list][index];
      const owner = editor.sceneObjectRegistry.get(row.id).ownerNode;
      const child = owner.getChildMeshes(false).find(mesh => mesh.getTotalVertices() > 0) ?? owner;
      const pick = scene.pick;
      const multiPick = scene.multiPickWithRay;
      const canvas = editor.renderCanvas.nativeElement;
      const bounds = canvas.getBoundingClientRect();
      const pointer = (target, type) => target.dispatchEvent(new PointerEvent(type, {
        pointerId: 92, pointerType: 'mouse', button: 2, clientX: bounds.left + 32, clientY: bounds.top + 24,
        bubbles: true, cancelable: true,
      }));
      const expected = list === 'intelligentPanels' ? store.snapshot.intelligentPanels[0] : null;
      editor.clearCurrentSelection();
      let emits = -1;
      const subscription = store.state$.subscribe(() => emits++);
      try {
        scene.pick = () => ({ hit: true, pickedMesh: child });
        scene.multiPickWithRay = () => [{ hit: true, pickedMesh: child, distance: 1 }];
        pointer(canvas, 'pointerdown');
        pointer(window, 'pointerup');
        const menu = { visible: editor.isMenuVisible, id: editor.getContextMenuDisplayId(), marker: editor.isPlaceableContextMenu };
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        const closed = !editor.isMenuVisible;
        editor.onFieldCardSelect({ kind: row.category, sectionId: list, rowId: row.id });
        return {
          menu, closed, pinned: editor.selectionVisuals.pinnedId, expectedId: row.id, emits,
          child: child !== owner, sameRisModel: !expected || (expected.id !== row.id && (expected.risID ?? expected.risId) === (row.risID ?? row.risId)),
          selected: editor.sceneRuntime.gizmos.attachedMesh?.uniqueId ?? null, owner: owner.uniqueId,
        };
      } finally {
        scene.pick = pick;
        scene.multiPickWithRay = multiPick;
        subscription.unsubscribe();
        editor.clearCurrentSelection();
        editor.closeContextMenu();
      }
    }, { list, index });
    const marker = list !== 'intelligentPanels';
    assert.deepEqual(result.menu, { visible: true, id: result.expectedId, marker });
    assert.equal(result.pinned, result.owner);
    assert.ok(result.closed && result.sameRisModel);
    assert.equal(result.emits, 0);
    assert.equal(result.selected, marker ? null : result.owner);
    if (!marker) assert.equal(result.child, true);
  }
  console.log('GIS right-click and field card select the same child owner, including same-model RIS and markers');
}


async function verifyGisBasicObstacleSync(page) {
  await page.evaluate(() => window.__editScene.handleRightPanelChange('field'));
  await page.waitForSelector('app-edit-field-panel');
  await page.evaluate(() => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const rowById = (id) => store.snapshot.obstacles.find(row => row.id === id);
    const ownerById = (id) => editor.sceneObjectRegistry.get(id)?.ownerNode;
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const near = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 0.0002);
    const bounds = (mesh) => {
      mesh.computeWorldMatrix(true);
      const { minimumWorld: min, maximumWorld: max, extendSize } = mesh.getBoundingInfo().boundingBox;
      return {
        anchor: [(min.x + max.x) / 2, min.y, (min.z + max.z) / 2],
        dimensions: [
          extendSize.x * 2 * Math.abs(mesh.scaling.x),
          extendSize.z * 2 * Math.abs(mesh.scaling.z),
          max.y - min.y,
        ],
      };
    };
    const testIds = [];
    for (const [shape, x, y] of [['sphere', 68, 75], ['cylinder', 92, 105]]) {
      editor.spawnObstaclePrimitiveAt(shape, window.__gisTestCoordinates.worldPoint([x, y, 2]), 'ground');
      testIds.push(store.snapshot.obstacles.at(-1).id);
    }
    let writes = 0;
    const subscription = store.state$.subscribe(() => { writes++; });
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': ' + (writes - before));
    };
    const checkAlias = (row) => check(row.position && near(
      [row.position.x, row.position.y, row.position.z], [row.x, row.y, row.startHeight],
    ), 'obstacle position fields agree');

    try {
      for (const shape of ['box', 'sphere', 'cylinder']) {
        const originals = store.snapshot.obstacles.map(row => {
          const mesh = ownerById(row.id);
          return { row, mesh, anchor: bounds(mesh).anchor, scale: mesh.scaling.asArray(), angle: mesh.rotation.y };
        });
        const source = originals.find(item => item.row.shape === shape);
        expectWrites(1, () => editor.duplicateSceneObjectByOwner(source.mesh), shape + ' duplicate writes once');
        const copy = store.snapshot.obstacles.at(-1);
        const clone = ownerById(copy.id);
        check(copy.id !== source.row.id && clone.uniqueId !== source.mesh.uniqueId
          && copy.ownerMeshId === clone.uniqueId && copy.meshId === clone.uniqueId, shape + ' has independent IDs');
        check(copy.shape === shape && copy.material === source.row.material, shape + ' copy keeps settings');
        checkAlias(copy);

        const start = bounds(clone).anchor;
        const position = { x: copy.x + 0.02, y: copy.y, z: copy.startHeight + 0.03 };
        expectWrites(1, () => panel.onObstaclePositionChange(copy, position), shape + ' panel position writes once');
        check(near(bounds(clone).anchor, [start[0] + 0.02, start[1] + 0.03, start[2]]),
          shape + ' panel projects the two-centimeter change while preserving bottom semantics');
        checkAlias(rowById(copy.id));
        expectWrites(0, () => panel.onObstaclePositionChange(copy, position), shape + ' repeated panel position');

        const anchor = bounds(clone).anchor;
        expectWrites(1, () => panel.onObstacleFieldChange(copy, 'angle', 32), shape + ' panel rotation');
        expectWrites(1, () => panel.onObstacleFieldChange(copy, 'height', copy.height + 3), shape + ' panel height');
        expectWrites(1, () => panel.onObstacleDimensionChange(copy, 'length', copy.length + 4), shape + ' panel length');
        expectWrites(0, () => panel.onObstacleDimensionChange(copy, 'length', copy.length + 4), shape + ' repeated dimension');
        const resized = rowById(copy.id);
        check(Math.abs(clone.rotation.y - 32 * Math.PI / 180) < 0.0002, shape + ' projects angle');
        check(near(bounds(clone).anchor, anchor), shape + ' resize and rotate hold center and bottom');
        check(near(bounds(clone).dimensions, [resized.length, resized.width, resized.height]), shape + ' projects semantic dimensions');
        if (shape === 'cylinder') check(resized.length === resized.width, 'cylinder keeps a common diameter');

        editor.selectionVisuals.selectedOwner = source.mesh;
        editor.selectionVisuals.bindMove(clone);
        const drag = editor.selectionVisuals.gestures.moveBehavior;
        drag.onDragStartObservable.notifyObservers({});
        const target = clone.getAbsolutePosition().clone();
        target.x += 6;
        target.z += 2;
        clone.setAbsolutePosition(target);
        clone.computeWorldMatrix(true);
        expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), shape + ' drag writes once');
        const moved = rowById(copy.id);
        check(near([moved.x, moved.y, moved.startHeight], [resized.x + 6, resized.y + 2, resized.startHeight]),
          shape + ' drag only updates the copy position');
        check(near([moved.length, moved.width, moved.height], [resized.length, resized.width, resized.height]),
          shape + ' drag keeps dimensions');
        checkAlias(moved);
        expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), shape + ' replayed drag end');
        editor.selectionVisuals.gestures.detachMove();

        expectWrites(1, () => panel.onClearObstacle(moved), shape + ' panel delete writes once');
        expectWrites(0, () => panel.onClearObstacle(moved), shape + ' replayed delete');
        check(!rowById(copy.id) && !ownerById(copy.id) && clone.isDisposed(), shape + ' deletes only the copy');
        check(originals.every(({ row, mesh, anchor, scale, angle }) =>
          rowById(row.id) === row && !mesh.isDisposed() && near(bounds(mesh).anchor, anchor)
            && near(mesh.scaling.asArray(), scale) && mesh.rotation.y === angle), shape + ' leaves other obstacles intact');
      }
    } finally {
      subscription.unsubscribe();
      editor.selectionVisuals.gestures.detachMove();
      editor.selectionVisuals.selectedOwner = null;
      for (const id of testIds) panel.onClearObstacle(rowById(id));
      editor.handleRightPanelChange(null);
    }
  });
  console.log('GIS basic obstacle synchronization passed: box, sphere and cylinder');
}

async function verifyGlbBasicObstacleSync(page) {
  await page.evaluate(() => window.ng.getComponent(document.querySelector('app-glbmap')).handleRightPanelChange('field'));
  await page.waitForSelector('app-edit-field-panel');
  await page.locator('app-edit-field-panel').getByRole('button', { name: /場域障礙物資訊/ }).click();
  await page.evaluate(() => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const store = editor.fieldDomainStore;
    const scene = editor.scene;
    const Vector = editor.baseModelRoot.position.constructor;
    const rowById = id => store.snapshot.obstacles.find(row => row.id === id);
    const meshById = id => scene.getMeshByUniqueId(id);
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const near = (actual, expected) => actual.every((value, i) => Math.abs(value - expected[i]) < 0.0002);
    const anchor = mesh => {
      mesh.computeWorldMatrix(true);
      const { centerWorld, minimumWorld } = mesh.getBoundingInfo().boundingBox;
      return [centerWorld.x, centerWorld.z, minimumWorld.y];
    };
    const pose = row => [row.x, row.y, row.startHeight];
    const checkPose = (row, mesh, label) => {
      check(near(pose(row), anchor(mesh)), label + ': field and visible mesh positions agree');
      check(row.position && near([row.position.x, row.position.y, row.position.z], pose(row)), label + ': position alias agrees');
    };
    const select = row => editor.onFieldCardSelect({ rowId: row.id, category: 'obstacle', section: 'obstacle' });
    const cardFor = id => [...document.querySelectorAll('app-edit-field-panel .obstacle-item')]
      .find(card => card.querySelector('.obstacle-header > span')?.textContent.trim() === id);
    const editCardInput = (id, name, value) => {
      const field = [...cardFor(id).querySelectorAll('label.dim-field, .field-line')]
        .find(element => element.firstElementChild?.textContent.trim() === name)?.querySelector('input');
      check(field, 'missing obstacle input: ' + name);
      field.value = String(value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const sourceRows = ['box', 'cylinder'].map((shape, index) => {
      editor.placement.placePrimitive(shape, new Vector(2 + index * 6, 1.5, 4));
      return store.snapshot.obstacles.at(-1);
    });
    let writes = 0;
    const subscription = store.state$.subscribe(() => writes++);
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': expected ' + count + ' writes, got ' + (writes - before));
    };
    const originals = sourceRows.map(row => ({ row, mesh: meshById(row.meshId), pose: anchor(meshById(row.meshId)) }));

    try {
      for (const { row: source, mesh: sourceMesh } of originals) {
        const { shape } = source;
        select(source);
        expectWrites(1, () => editor.onMenuAction('duplicate'), shape + ' duplicate');
        const copy = store.snapshot.obstacles.at(-1);
        const clone = meshById(copy.ownerMeshId);
        const visible = meshById(copy.meshId);
        check(copy.id !== source.id && clone?.uniqueId !== source.ownerMeshId && visible?.uniqueId !== source.meshId
          && visible?.parent === clone && copy.shape === shape && visible.material === sourceMesh.material,
        shape + ' copy has separate IDs and preserves settings');
        checkPose(copy, visible, shape + ' copy');

        const position = { x: copy.x + 0.02, y: copy.y + 0.04, z: copy.startHeight + 0.03 };
        expectWrites(1, () => panel.onObstaclePositionChange(copy, position), shape + ' panel position');
        check(near(anchor(visible), [position.x, position.y, position.z]), shape + ' panel projects to the visible mesh');
        checkPose(rowById(copy.id), visible, shape + ' panel position');
        expectWrites(0, () => panel.onObstaclePositionChange(copy, position), shape + ' repeated panel position');

        window.ng.applyChanges(editor);
        expectWrites(1, () => editCardInput(copy.id, '角度', 32), shape + ' panel angle');
        expectWrites(1, () => editCardInput(copy.id, '高', 3), shape + ' panel height');
        expectWrites(1, () => editCardInput(copy.id, shape === 'cylinder' ? '直徑' : '長', 4), shape + ' panel length');
        expectWrites(0, () => panel.onObstacleDimensionChange(copy, 'length', 4), shape + ' repeated dimension');
        const resized = rowById(copy.id);
        checkPose(resized, visible, shape + ' resize keeps bottom and center');
        const local = visible.getBoundingInfo().boundingBox.extendSize;
        check(near([2 * local.x * clone.scaling.x, 2 * local.z * clone.scaling.z, 2 * local.y * clone.scaling.y],
          [4, shape === 'cylinder' ? 4 : resized.width, 3]), shape + ' projects local dimensions');
        check(Math.abs(clone.rotation.y - 32 * Math.PI / 180) < 0.0002, shape + ' projects degrees');

        select(copy);
        const drag = editor.interaction.moveBehavior;
        drag.onDragStartObservable.notifyObservers({});
        clone.position.addInPlace(new Vector(2, 0.5, -1));
        check(rowById(copy.id) === resized, shape + ' moving the mesh leaves the row unchanged until drop');
        expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), shape + ' drag completion');
        const moved = rowById(copy.id);
        check(near(pose(moved), [resized.x + 2, resized.y - 1, resized.startHeight + 0.5]), shape + ' drag axes and bottom');
        check(near([moved.length, moved.width, moved.height, moved.angle], [resized.length, resized.width, resized.height, 32]),
          shape + ' dragging preserves dimensions and angle');
        checkPose(moved, visible, shape + ' drag');
        expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), shape + ' replayed drag completion');

        select(source);
        editor.onMenuAction('enterScaleEdit');
        select(copy);
        check(editor.sceneRuntime.gizmos.attachedMesh === clone, shape + ' switching field cards moves the gizmo to the copy');
        const rotation = editor.sceneRuntime.gizmos.gizmos.rotationGizmo;
        rotation.onDragStartObservable.notifyObservers({});
        clone.rotation.y = Math.PI / 4;
        expectWrites(1, () => rotation.onDragEndObservable.notifyObservers({}), shape + ' gizmo rotation');
        expectWrites(0, () => rotation.onDragEndObservable.notifyObservers({}), shape + ' replayed gizmo rotation');
        check(rowById(copy.id).angle === 45, shape + ' gizmo updates the copy angle');
        checkPose(rowById(copy.id), visible, shape + ' gizmo');

        expectWrites(1, () => cardFor(copy.id).querySelector('.clear-btn').click(), shape + ' panel deletion');
        expectWrites(0, () => panel.onClearObstacle(moved), shape + ' replayed deletion');
        check(!rowById(copy.id) && clone.isDisposed() && visible.isDisposed(), shape + ' deletion removes only the copy');
        check(originals.every(original => rowById(original.row.id) === original.row && !original.mesh.isDisposed()
          && near(anchor(original.mesh), original.pose)), shape + ' originals and neighboring obstacles are unchanged');
      }
    } finally {
      subscription.unsubscribe();
      for (const row of sourceRows) panel.onClearObstacle(row);
      editor.handleRightPanelChange(null);
    }
  });
  console.log('GLB basic obstacle synchronization passed: box and cylinder, single writes and isolated copies');
}


async function verifyGlbRadioSync(page, kind) {
  const spec = {
    ue: { list: 'ueList', place: 'placeTerminal', section: 'ueDistribution', title: '場域內行動終端分佈資訊', card: '行動終端', move: 'onUePositionChange', remove: 'onClearUe' },
    existingBs: { list: 'existingBs', place: 'placeAntenna', section: 'existingBs', title: '場域內既有基站與天線位置', card: '基站', move: 'onExistingBsPositionChange', remove: 'onClearExistingBs' },
    candidateBs: { list: 'candidateBs', place: 'placeCandidateAntenna', section: 'availableBs', title: '場域內可安裝無線基站位置', card: '可放置基站位置', move: 'onCandidateBsPositionChange', remove: 'onClearAvailableBs', marker: true, withStation: true },
    intelligentPanel: { list: 'intelligentPanels', place: 'placeRis', section: 'intelligentPanel', title: '場域內既有智慧反射面板位置', card: '智慧反射面板', move: 'onRisPositionChange', remove: 'onClearIntelligentPanel' },
    candidateRis: { list: 'candidateRis', place: 'placeCandidateRis', section: 'availablePanel', title: '場域內可安裝智慧反射面板位置', card: '可放置RIS位置', move: 'onCandidateRisPositionChange', remove: 'onClearAvailablePanel', marker: true },
  }[kind];
  const placements = [[3, 1.5, 5], [10, 2.5, 13]];
  if (spec.marker) {
    await page.locator('app-glbmap').evaluate(host => {
      const editor = window.ng.getComponent(host);
      editor.handleRightPanelChange('task');
      window.ng.applyChanges(editor);
    });
    await page.locator('app-edit-task-panel').getByText('以整體場域為主進行規劃', { exact: true }).click();
    await page.waitForFunction(() => window.ng.getComponent(document.querySelector('app-glbmap')).goalMode === 'planning');
  }
  await page.evaluate(async ({ placements, spec }) => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const Vector = editor.baseModelRoot.position.constructor;
    window.ng.applyChanges(editor);
    if (spec.withStation) await editor.placement.placeAntenna(new Vector(17, 2, 8));
    for (const position of placements) await editor.placement[spec.place](new Vector(...position));
    editor.handleRightPanelChange('field');
    window.ng.applyChanges(editor);
  }, { placements, spec });
  const fieldPanel = page.locator('app-edit-field-panel');
  await fieldPanel.getByRole('button', { name: new RegExp(spec.title) }).click({ timeout: 6000 });
  await fieldPanel.locator('.simple-item-header').filter({ hasText: spec.card }).nth(1).waitFor();
  await fieldPanel.evaluate((host, { placements, spec, kind }) => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const panel = window.ng.getComponent(host);
    const { fieldDomainStore: store, scene } = editor;
    const Vector = editor.baseModelRoot.position.constructor;
    const check = (ok, message) => { if (!ok) throw Error(kind + ': ' + message); };
    const near = (actual, expected) => actual.every((value, i) => Math.abs(value - expected[i]) < 0.00015);
    const rowById = id => store.snapshot[spec.list].find(row => row.id === id);
    const meshById = id => scene.getMeshByUniqueId(id);
    const world = owner => {
      owner.computeWorldMatrix(true);
      return owner.getAbsolutePosition().asArray();
    };
    const boundsBottom = owner => Math.min(...owner.getChildMeshes(false)
      .filter(mesh => mesh.isVisible && mesh.getTotalVertices() > 0)
      .map(mesh => { mesh.computeWorldMatrix(true); return mesh.getBoundingInfo().boundingBox.minimumWorld.y; }));
    const field = row => [row.x, row.y, row.z];
    const select = row => editor.onFieldCardSelect({ rowId: row.id, kind, sectionId: spec.section });
    const cardFor = row => [...host.querySelectorAll('.simple-item')].find(card =>
      card.querySelector('.simple-item-header > span')?.textContent.trim() === spec.card + ' ' + row.seq);
    const ids = store.snapshot[spec.list].map(row => row.id);
    check(ids.length === 2, 'placed two models');
    if (kind === 'ue') panel.onConfirmUeSettings({ rowId: ids[0], rxGain: 7 });
    if (kind === 'candidateBs') store.updateCandidateBs(ids[0], { installation: 'Hanging' });
    if (kind === 'candidateRis') store.updateCandidateRis(ids[0], { installation: 'Hanging', risId: 50, profileId: 51 });
    if (kind === 'intelligentPanel') ids.forEach((rowId, index) => editor.onConfirmRisSettings({
      rowId, risId: 50, profileId: 51, installHorizontalAngle: 23 + index, installVerticalAngle: 7 + index,
    }));
    if (kind === 'existingBs') {
      const source = rowById(ids[0]);
      check(store.snapshot.existingBs.every(row => row.protocol === '5G' && row.radioConfig.band === 'n78'),
        'GLB placement uses the existing project protocol and band');
      store.updateExistingBs(source.id, { txPower: 27, radioConfig: { ...source.radioConfig, txPower: 27 } });
    }
    const originals = ids.map(id => {
      const row = rowById(id);
      const owner = meshById(row.ownerMeshId);
      return { row, owner, pose: world(owner), yaw: owner.rotation.y };
    });
    const existing = spec.withStation ? store.snapshot.existingBs.map(row => {
      const owner = meshById(row.ownerMeshId);
      return { row, owner, pose: world(owner) };
    }) : [];

    let writes = 0;
    const subscription = store.state$.subscribe(() => writes++);
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': expected ' + count + ' writes, got ' + (writes - before));
    };
    let copy;
    let translatedParent;
    const checkRisPosition = row => {
      if (kind !== 'intelligentPanel') return;
      check(row.position && near([row.position.x, row.position.y, row.position.z], field(row)), 'RIS position aliases match');
    };
    try {
      const { row: source, owner: sourceOwner } = originals[0];
      if (kind === 'intelligentPanel') {
        select(originals[1].row);
        check(editor.selectedMesh === originals[1].owner, 'RIS field card selects the correct model of the same type');
        const child = sourceOwner.getChildMeshes(false).find(mesh => mesh !== meshById(source.meshId));
        check(child, 'RIS fixture contains selectable descendants');
        expectWrites(0, () => editor.onScenePointer({
          type: 1,
          event: new PointerEvent('pointerdown', { button: 2, clientX: 150, clientY: 190 }),
          pickInfo: { pickedMesh: child },
        }), 'RIS child hit changes selection only');
        check(editor.selectedMesh === sourceOwner && editor.selectedContextRowId === source.id, 'RIS child hit selects its owner');
      } else select(source);
      expectWrites(1, () => editor.onMenuAction('duplicate'), 'duplicate');
      copy = store.snapshot[spec.list].at(-1);
      const clone = meshById(copy.ownerMeshId);
      const sourceMesh = meshById(source.meshId);
      const copyMesh = meshById(copy.meshId);
      checkRisPosition(copy);
      const position = { x: copy.x + 0.02, y: copy.y - 0.04, z: copy.z + 0.03 };
      expectWrites(1, () => panel[spec.move](copy, position), 'panel position');
      check(near(world(clone), [position.x, position.z, position.y]), 'panel moves only the selected model to the field position');
      checkRisPosition(rowById(copy.id));
      expectWrites(0, () => panel[spec.move](copy, position), 'repeated position');

      for (let i = 0; i < originals.length; i++) {
        const { row, owner } = originals[i];
        const [x, y, z] = placements[i];
        check(near(field(row), [x, z, y]) && near(world(owner), [x, y, z])
          && Math.abs(boundsBottom(owner) - y) < 0.00015, 'placement aligns the model base and field height');
      }
      check(copy.id !== source.id && copy.ownerMeshId !== source.ownerMeshId && copy.meshId !== source.meshId
        && sourceMesh?.getTotalVertices() > 0 && copyMesh?.getTotalVertices() > 0 && copyMesh.isDescendantOf(clone),
      'copy has independent field, owner and visible mesh IDs');
      check(copyMesh.material === sourceMesh.material
        && clone.getDescendants(false).every(mesh => mesh.metadata?.rowId === copy.id && mesh.metadata?.glbmapOwnerId === clone.uniqueId),
      'copy preserves material and ownership');
      if (kind === 'ue') check(copy.rxGain === 7 && copy.type === source.type, 'UE copy preserves receive gain and type');
      if (kind === 'candidateBs') check(copy.installation === 'Hanging', 'candidate copy preserves its installation setting');
      if (kind === 'candidateRis') check(copy.installation === 'Hanging' && copy.risId === 50 && copy.profileId === 51,
        'candidate RIS copy preserves placement, model and configuration');
      if (kind === 'intelligentPanel') check(copy.risId === 50 && copy.risID === 50 && copy.profileId === 51 && copy.profileID === 51
        && copy.insHorizontal === 23 && copy.installHorizontalAngle === 23 && copy.insVertical === 7 && copy.installVerticalAngle === 7,
      'RIS copy preserves model, profile and installation settings');
      if (kind === 'existingBs') check(copy.protocol === source.protocol && copy.txPower === 27 && copy.radioConfig !== source.radioConfig
        && JSON.stringify(copy.radioConfig) === JSON.stringify(source.radioConfig), 'base station copy preserves independent radio settings');
      check(Math.abs(boundsBottom(clone) - position.z) < 0.00015, 'UE panel height moves the visible model base');

      window.ng.applyChanges(editor);
      if (!spec.marker) {
        const yaw = cardFor(copy).querySelector('.field-line input');
        yaw.value = '35';
        expectWrites(1, () => yaw.dispatchEvent(new Event('input', { bubbles: true })), 'panel angle');
        expectWrites(0, () => panel.onActorYawChange(kind, copy.id, 35), 'repeated angle');
        check(Math.abs(clone.rotation.y - 35 * Math.PI / 180) < 0.00015 && clone.rotation.x === sourceOwner.rotation.x,
          'panel yaw keeps the imported model orientation');
      }

      translatedParent = new clone.constructor('translated-ue-test-parent', scene);
      translatedParent.position.set(5, 1, -4);
      clone.setParent(translatedParent);
      select(copy);
      const drag = editor.interaction.moveBehavior;
      const beforeMove = rowById(copy.id);
      if (kind === 'intelligentPanel') {
        check(beforeMove.angle === 35 && beforeMove.installHorizontalAngle === 35 && beforeMove.insHorizontal === 35,
          'RIS yaw updates both horizontal installation fields before dragging');
      }
      drag.onDragStartObservable.notifyObservers({});
      clone.position.addInPlace(new Vector(2, 0.5, -1));
      check(rowById(copy.id) === beforeMove, 'movement defers committing until drop');
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'drag completion');
      const moved = rowById(copy.id);
      checkRisPosition(moved);
      check(near(field(moved), [position.x + 2, position.y - 1, position.z + 0.5])
        && moved.angle === beforeMove.angle && (kind === 'ue' ? moved.rxGain === 7 : moved.radioConfig === copy.radioConfig)
        && near(world(clone), [moved.x, moved.z, moved.y]), 'drag writes world position and preserves settings');
      if (kind === 'intelligentPanel') {
        check(moved.installHorizontalAngle === 35 && moved.installVerticalAngle === 7
          && moved.insHorizontal === 35 && moved.insVertical === 7 && moved.risId === 50 && moved.profileId === 51,
          'RIS drag preserves the updated yaw, vertical angle, model and profile');
      }
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'replayed drag completion');

      if (kind === 'candidateRis') {
        const switchMode = (fromGoalMode, toGoalMode) => {
          editor.onPlanningModeCommitted({
            fromGoalMode, toGoalMode,
            fromPlanningMode: fromGoalMode === 'planning' ? 'whole' : 'current',
            toPlanningMode: toGoalMode === 'planning' ? 'whole' : 'current',
          });
          window.ng.applyChanges(editor);
        };
        expectWrites(0, () => switchMode('planning', 'simulation'), 'switching to simulation preserves candidate rows');
        check(!cardFor(copy) && rowById(copy.id) === moved && !clone.isDisposed() && copyMesh.isVisible
          && near(world(clone), [moved.x, moved.z, moved.y]), 'candidate marker and data survive when its planning card is hidden');
        expectWrites(0, () => switchMode('simulation', 'planning'), 'returning to planning preserves candidate rows');
        const header = [...host.querySelectorAll('button.field-accordion-header')].find(button => button.textContent.includes(spec.title));
        check(header, 'candidate RIS section returns in planning');
        if (!cardFor(copy)) header.click();
        window.ng.applyChanges(editor);
        check(cardFor(copy) && rowById(copy.id) === moved && !clone.isDisposed(), 'same candidate RIS returns to its planning card');
      }

      expectWrites(1, () => cardFor(copy).querySelector('.clear-btn').click(), 'panel deletion');
      expectWrites(0, () => panel[spec.remove](moved), 'repeated deletion');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'deleted target replayed drag');
      check(!rowById(copy.id) && clone.isDisposed() && copyMesh.isDisposed(), 'deletion removes only the copy and its visible model');
      check(originals.every(({ row, owner, pose, yaw }) => rowById(row.id) === row && !owner.isDisposed()
        && near(world(owner), pose) && owner.rotation.y === yaw), 'original and neighboring models keep their field rows and poses');
      check(existing.every(({ row, owner, pose }) => store.snapshot.existingBs.includes(row)
        && !owner.isDisposed() && near(world(owner), pose)), 'candidate operations leave existing stations intact');
    } finally {
      subscription.unsubscribe();
      for (const id of [...ids, copy?.id]) {
        const row = rowById(id);
        if (row) panel[spec.remove](row);
      }
      for (const { row } of existing) panel.onClearExistingBs(row);
      if (spec.marker) editor.onPlanningModeCommitted({
        fromPlanningMode: 'whole', toPlanningMode: 'current', fromGoalMode: 'planning', toGoalMode: 'simulation',
      });
      translatedParent?.dispose();
      editor.handleRightPanelChange(null);
    }
  }, { placements, spec, kind });
  console.log('GLB radio synchronization passed: ' + kind + ', panel, world-space drag, independent copies and single writes');
}

async function verifyGlbZoneSync(page) {
  await page.evaluate(() => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const Vector = editor.baseModelRoot.position.constructor;
    window.ng.applyChanges(editor);
    editor.placement.placeZone(new Vector(4, 1.5, 6));
    editor.placement.placeZone(new Vector(11, 2.5, 13));
    editor.handleRightPanelChange('field');
    window.ng.applyChanges(editor);
  });
  const fieldPanel = page.locator('app-edit-field-panel');
  await fieldPanel.getByRole('button', { name: /場域內自訂分區位置/ }).click();
  await fieldPanel.locator('.simple-item-header').filter({ hasText: /分區/ }).nth(1).waitFor();
  await fieldPanel.evaluate(host => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const panel = window.ng.getComponent(host);
    const { fieldDomainStore: store, scene } = editor;
    const Vector = editor.baseModelRoot.position.constructor;
    const near = (actual, expected) => actual.every((value, i) => Math.abs(value - expected[i]) < 0.0003);
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const rowById = id => store.snapshot.zones.find(row => row.id === id);
    const geometry = mesh => {
      mesh.computeWorldMatrix(true);
      const { minimum, maximum, minimumWorld } = mesh.getBoundingInfo().boundingBox;
      return {
        bottom: minimumWorld.y,
        footprint: [[minimum.x, minimum.z], [maximum.x, minimum.z], [maximum.x, maximum.z], [minimum.x, maximum.z]]
          .map(([x, z]) => {
            const world = Vector.TransformCoordinates(new Vector(x, minimum.y, z), mesh.getWorldMatrix());
            return [world.x, world.z];
          }),
      };
    };
    const checkGeometry = (row, mesh, bottom) => {
      const angle = row.angle * Math.PI / 180;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([signX, signZ]) => {
        const x = signX * row.length / 2, y = signZ * row.width / 2;
        return [row.x + x * Math.cos(angle) - y * Math.sin(angle), row.y + x * Math.sin(angle) + y * Math.cos(angle)];
      });
      const actual = geometry(mesh);
      check(corners.every(corner => actual.footprint.some(point => near(point, corner)))
        && Math.abs(actual.bottom - bottom) < 0.0003, 'GLB zone visible boundary and elevation match the field');
    };
    const select = row => editor.onFieldCardSelect({ rowId: row.id, kind: 'zone', sectionId: 'zone' });
    const cardFor = row => [...host.querySelectorAll('.simple-item')].find(card =>
      card.querySelector('.simple-item-header > span')?.textContent.trim() === '分區 ' + row.seq);
    const ids = store.snapshot.zones.map(row => row.id);
    check(ids.length === 2, 'placed two GLB zones');
    store.updateZone(ids[0], { pathLossModelId: 33, pathLossModelName: 'Fixture model' });
    const originals = ids.map(id => {
      const row = rowById(id);
      const mesh = scene.getMeshByUniqueId(row.meshId);
      return { row, mesh, geometry: geometry(mesh) };
    });
    let writes = 0;
    const subscription = store.state$.subscribe(() => writes++);
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': expected ' + count + ' writes, got ' + (writes - before));
    };
    let copy;
    try {
      const source = originals[0].row;
      select(source);
      expectWrites(1, () => editor.onMenuAction('duplicate'), 'duplicate zone');
      copy = store.snapshot.zones.at(-1);
      const owner = scene.getMeshByUniqueId(copy.ownerMeshId);
      const mesh = scene.getMeshByUniqueId(copy.meshId);
      const bottom = geometry(mesh).bottom;
      check(copy.id !== source.id && copy.meshId !== source.meshId && copy.ownerMeshId !== source.ownerMeshId
        && mesh.isDescendantOf(owner) && copy.pathLossModelId === 33 && copy.pathLossModelName === source.pathLossModelName,
      'zone copy has independent IDs and retains the assigned model');
      const position = { x: copy.x + 0.02, y: copy.y - 0.04, z: 90 };
      expectWrites(1, () => panel.onZonePositionChange(copy, position), 'panel position');
      checkGeometry(rowById(copy.id), mesh, bottom);
      expectWrites(0, () => panel.onZonePositionChange(copy, position), 'repeated panel position');

      window.ng.applyChanges(editor);
      const inputs = cardFor(copy).querySelectorAll('.field-line input');
      for (const [index, value] of [4, 2, 32].entries()) {
        inputs[index].value = String(value);
        expectWrites(1, () => inputs[index].dispatchEvent(new Event('input', { bubbles: true })), 'panel geometry');
      }
      expectWrites(0, () => panel.onZoneFieldChange(copy, 'length', 4), 'repeated dimension');
      const resized = rowById(copy.id);
      check(resized.length === 4 && resized.width === 2 && resized.angle === 32, 'zone field geometry updates');
      checkGeometry(resized, mesh, bottom);

      select(copy);
      const drag = editor.interaction.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      owner.position.addInPlace(new Vector(2, 0, -1));
      check(rowById(copy.id) === resized, 'zone moves provisionally during the drag');
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'zone drag completion');
      checkGeometry(rowById(copy.id), mesh, bottom);
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'replayed zone drag');
      editor.onMenuAction('enterScaleEdit');
      const scale = editor.sceneRuntime.gizmos.gizmos.scaleGizmo;
      scale.onDragStartObservable.notifyObservers({});
      owner.scaling.x *= 1.25;
      expectWrites(1, () => scale.onDragEndObservable.notifyObservers({}), 'zone axis scale');
      expectWrites(0, () => scale.onDragEndObservable.notifyObservers({}), 'replayed zone scale');
      const scaled = rowById(copy.id);
      check(Math.abs(scaled.length - 5) < 0.0003 && scaled.width === 2 && scaled.pathLossModelId === 33,
        'scene scale retains width and path-loss model');
      checkGeometry(scaled, mesh, bottom);
      const rotation = editor.sceneRuntime.gizmos.gizmos.rotationGizmo;
      rotation.onDragStartObservable.notifyObservers({});
      owner.rotation.y = -48 * Math.PI / 180;
      expectWrites(1, () => rotation.onDragEndObservable.notifyObservers({}), 'zone axis rotation');
      expectWrites(0, () => rotation.onDragEndObservable.notifyObservers({}), 'replayed zone rotation');
      const changed = rowById(copy.id);
      check(changed.angle === 48, 'scene rotation writes field degrees');
      checkGeometry(changed, mesh, bottom);

      expectWrites(1, () => cardFor(copy).querySelector('.clear-btn').click(), 'zone deletion');
      expectWrites(0, () => panel.onClearZone(copy), 'repeated zone deletion');
      check(!rowById(copy.id) && owner.isDisposed() && mesh.isDisposed(), 'zone deletion removes the copy only');
      check(originals.every(original => rowById(original.row.id) === original.row
        && !original.mesh.isDisposed()
        && JSON.stringify(geometry(original.mesh)) === JSON.stringify(original.geometry)), 'neighboring zone geometry and settings are intact');
    } finally {
      subscription.unsubscribe();
      for (const id of [...ids, copy?.id]) {
        const row = rowById(id);
        if (row) panel.onClearZone(row);
      }
      editor.handleRightPanelChange(null);
    }
  });
  console.log('GLB custom zone synchronization passed: visible boundaries, single writes and isolated copies');
}

async function verifyGlbObserveSync(page) {
  await page.evaluate(() => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const Vector = editor.baseModelRoot.position.constructor;
    window.ng.applyChanges(editor);
    editor.placement.placeObserveZone(new Vector(5, 1.5, 7));
    editor.placement.placeObserveZone(new Vector(12, 2.5, 15));
    editor.handleRightPanelChange('field');
    window.ng.applyChanges(editor);
  });
  const fieldPanel = page.locator('app-edit-field-panel');
  await fieldPanel.getByRole('button', { name: /場域內觀測區域位置/ }).click();
  await fieldPanel.locator('.simple-item-header').filter({ hasText: /觀測區/ }).nth(1).waitFor();
  await fieldPanel.evaluate(host => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const panel = window.ng.getComponent(host);
    const { fieldDomainStore: store, scene } = editor;
    const Vector = editor.baseModelRoot.position.constructor;
    const near = (actual, expected) => actual.every((value, i) => Math.abs(value - expected[i]) < 0.0003);
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const rowById = id => store.snapshot.observes.find(row => row.id === id);
    const paired = row => store.snapshot.subfields.find(item => item.sceneObjectId === String(row.meshId));
    const meshById = id => scene.getMeshByUniqueId(id);
    const geometry = mesh => {
      mesh.computeWorldMatrix(true);
      const { minimum, maximum, minimumWorld, centerWorld } = mesh.getBoundingInfo().boundingBox;
      return {
        position: [centerWorld.x, centerWorld.z, minimumWorld.y],
        vertices: [[minimum.x, minimum.z], [maximum.x, minimum.z], [maximum.x, maximum.z], [minimum.x, maximum.z]]
          .map(([x, z]) => {
            const world = Vector.TransformCoordinates(new Vector(x, minimum.y, z), mesh.getWorldMatrix());
            return [world.x, world.z];
          }),
      };
    };
    const checkGeometry = (row, mesh) => {
      const actual = geometry(mesh);
      check(near(actual.position, [row.x, row.y, row.z]), 'GLB observation position and elevation match the field');
      const pair = paired(row);
      check(pair && near(pair.rotateCenter, [row.x, row.y])
        && pair.vertices.every(vertex => actual.vertices.some(point => near(point, vertex))),
      'GLB observation corners match the paired subfield');
    };
    const select = row => editor.onFieldCardSelect({ rowId: row.id, kind: 'observe', sectionId: 'observe' });
    const cardFor = row => [...host.querySelectorAll('.simple-item')].find(card =>
      card.querySelector('.simple-item-header > span')?.textContent.trim() === '觀測區 ' + row.seq);
    const originals = store.snapshot.observes.map(row => {
      const mesh = meshById(row.meshId);
      const visible = geometry(mesh);
      const pair = store.addSubfield({
        sceneObjectId: String(row.meshId), shapeType: 'rectangle', visible: true, radius: 0,
        vertices: visible.vertices, rotateAngle: 0, rotateCenter: [row.x, row.y],
      });
      return { row, mesh, visible, pair };
    });
    check(originals.length === 2, 'placed two observation areas');
    let writes = 0;
    const subscription = store.state$.subscribe(() => writes++);
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': expected ' + count + ' writes, got ' + (writes - before));
    };
    let copy;
    try {
      const source = originals[0].row;
      select(source);
      expectWrites(1, () => editor.onMenuAction('duplicate'), 'copy observation and pair');
      copy = store.snapshot.observes.at(-1);
      const owner = meshById(copy.ownerMeshId);
      const mesh = meshById(copy.meshId);
      check(copy.id !== source.id && copy.meshId !== source.meshId && copy.ownerMeshId !== source.ownerMeshId,
        'observation copy has distinct IDs');
      const position = { x: copy.x + 0.02, y: copy.y - 0.04, z: 90 };
      expectWrites(1, () => panel.onObservePositionChange(copy, position), 'observation panel position');
      checkGeometry(rowById(copy.id), mesh);
      check(paired(copy).id !== originals[0].pair.id && paired(copy).subfieldID !== originals[0].pair.subfieldID,
        'observation copy inherits an independent subfield');
      expectWrites(0, () => panel.onObservePositionChange(copy, position), 'repeated observation edit');

      select(copy);
      const drag = editor.interaction.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      owner.position.addInPlace(new Vector(2, 0.5, -1));
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'observation drop');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'replayed observation drop');
      const moved = rowById(copy.id);
      check(near([moved.x, moved.y, moved.z], [position.x + 2, position.y - 1, copy.z + 0.5]),
        'observation drop preserves coordinate mapping');
      checkGeometry(moved, mesh);

      editor.onMenuAction('enterScaleEdit');
      const scale = editor.sceneRuntime.gizmos.gizmos.scaleGizmo;
      scale.onDragStartObservable.notifyObservers({});
      owner.scaling.x *= 1.25;
      expectWrites(1, () => scale.onDragEndObservable.notifyObservers({}), 'observation axis scale');
      expectWrites(0, () => scale.onDragEndObservable.notifyObservers({}), 'replayed observation scale');
      checkGeometry(rowById(copy.id), mesh);
      const rotation = editor.sceneRuntime.gizmos.gizmos.rotationGizmo;
      rotation.onDragStartObservable.notifyObservers({});
      owner.rotation.y = -48 * Math.PI / 180;
      expectWrites(1, () => rotation.onDragEndObservable.notifyObservers({}), 'observation axis rotation');
      expectWrites(0, () => rotation.onDragEndObservable.notifyObservers({}), 'replayed observation rotation');
      check(paired(copy).rotateAngle === 48, 'observation rotation records field degrees');
      checkGeometry(rowById(copy.id), mesh);

      window.ng.applyChanges(editor);
      expectWrites(1, () => cardFor(copy).querySelector('.clear-btn').click(), 'observation deletion');
      expectWrites(0, () => panel.onClearObserve(copy), 'repeated observation deletion');
      check(!rowById(copy.id) && !paired(copy) && owner.isDisposed() && mesh.isDisposed(), 'deletion removes the copied observation and subfield');
      check(originals.every(original => rowById(original.row.id) === original.row && paired(original.row) === original.pair
        && !original.mesh.isDisposed() && JSON.stringify(geometry(original.mesh)) === JSON.stringify(original.visible)),
      'original observation areas, geometry and subfields are intact');
    } finally {
      subscription.unsubscribe();
      for (const id of [...originals.map(original => original.row.id), copy?.id]) {
        const row = rowById(id);
        if (row) panel.onClearObserve(row);
      }
      editor.handleRightPanelChange(null);
    }
  });
  console.log('GLB observation synchronization passed: visible corners, paired subfields and isolated writes');
}

async function verifyGlbLandscapeSync(page) {
  const placements = [[2, 1.5, 4], [9, 2.5, 12]];
  const ids = await page.evaluate(async placements => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const Vector = editor.baseModelRoot.position.constructor;
    window.ng.applyChanges(editor);
    const ids = [];
    for (const point of placements) {
      await editor.placement.placeLandscape(new Vector(...point));
      ids.push(editor.fieldDomainStore.snapshot.obstacles.at(-1).id);
    }
    editor.handleRightPanelChange('field');
    window.ng.applyChanges(editor);
    return ids;
  }, placements);
  const fieldPanel = page.locator('app-edit-field-panel');
  if (await fieldPanel.locator('.obstacle-list').count() === 0) {
    await fieldPanel.getByRole('button', { name: /場域障礙物資訊/ }).click();
  }
  await fieldPanel.locator('.obstacle-list').waitFor({ state: 'visible' });
  await page.evaluate(({ ids, placements }) => {
    const editor = window.ng.getComponent(document.querySelector('app-glbmap'));
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const store = editor.fieldDomainStore;
    const Vector = editor.baseModelRoot.position.constructor;
    const rowById = id => store.snapshot.obstacles.find(row => row.id === id);
    const meshById = id => editor.scene.getMeshByUniqueId(id);
    const check = (condition, message) => { if (!condition) throw Error(message); };
    const near = (actual, expected) => actual.every((value, i) => Math.abs(value - expected[i]) < 0.0003);
    const pose = row => [row.x, row.y, row.startHeight];
    const dimensions = row => [row.length, row.width, row.height];
    const select = row => editor.onFieldCardSelect({ rowId: row.id, category: 'obstacle', section: 'obstacle' });
    const cardFor = id => [...document.querySelectorAll('app-edit-field-panel .obstacle-item')]
      .find(card => card.querySelector('.obstacle-header > span')?.textContent.trim() === id);
    const editCardInput = (id, name, value) => {
      const label = [...cardFor(id).querySelectorAll('label.dim-field, label.field-line')]
        .find(element => element.firstElementChild?.textContent.trim() === name);
      const input = label.querySelector('input');
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const measure = owner => {
      const meshes = owner.getChildMeshes(false).filter(mesh => mesh.isVisible && mesh.getTotalVertices() > 0);
      check(meshes.length > 1, 'GLB tree has multiple visible meshes');
      const boxes = meshes.map(mesh => {
        mesh.computeWorldMatrix(true);
        return mesh.getBoundingInfo().boundingBox;
      });
      const min = axis => Math.min(...boxes.map(box => box.minimumWorld[axis]));
      const max = axis => Math.max(...boxes.map(box => box.maximumWorld[axis]));
      return { meshes, pose: [(min('x') + max('x')) / 2, (min('z') + max('z')) / 2, min('y')], height: max('y') - min('y') };
    };
    const checkPose = (row, owner, label) => {
      check(near(pose(row), measure(owner).pose), label + ': field center and bottom match visible meshes');
      check(row.position && near([row.position.x, row.position.y, row.position.z], pose(row)), label + ': position alias matches');
    };
    const originals = ids.map((id, index) => {
      const row = rowById(id);
      const owner = meshById(row.ownerMeshId);
      const [x, y, z] = placements[index];
      return { row, owner, pose: measure(owner).pose, scale: owner.scaling.asArray(), placement: [x, z, y] };
    });

    let writes = 0;
    const subscription = store.state$.subscribe(() => writes++);
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': expected ' + count + ' writes, got ' + (writes - before));
    };
    const source = originals[0];
    let copyId;
    try {
      select(source.row);
      expectWrites(1, () => editor.onMenuAction('duplicate'), 'GLB tree duplicate');
      const copy = store.snapshot.obstacles.at(-1);
      copyId = copy.id;
      const clone = meshById(copy.ownerMeshId);
      const position = { x: copy.x + 0.02, y: copy.y - 0.04, z: copy.startHeight + 0.03 };
      expectWrites(1, () => panel.onObstaclePositionChange(copy, position), 'GLB tree panel position');
      check(near(measure(clone).pose, [position.x, position.y, position.z]), 'GLB tree panel moves visible geometry');
      checkPose(rowById(copy.id), clone, 'GLB tree panel');
      expectWrites(0, () => panel.onObstaclePositionChange(copy, position), 'GLB tree repeated position');

      for (const original of originals) {
        checkPose(original.row, original.owner, 'GLB tree placement');
        check(near(original.pose, original.placement), 'GLB tree is centered at the placement point');
      }
      const originalMeshes = measure(source.owner).meshes;
      const copyMeshes = measure(clone).meshes;
      check(copy.id !== source.row.id && clone.uniqueId !== source.owner.uniqueId && copy.meshId !== source.row.meshId
        && originalMeshes.includes(meshById(source.row.meshId)) && copyMeshes.includes(meshById(copy.meshId)),
      'GLB tree copy has independent field, owner and visible mesh IDs');
      check(copy.material === source.row.material && copyMeshes.length === originalMeshes.length
        && clone.getChildMeshes(false).every(mesh => mesh.metadata?.rowId === copy.id && mesh.metadata?.glbmapOwnerId === clone.uniqueId),
      'GLB tree copy keeps material and links the whole hierarchy to its own row');

      window.ng.applyChanges(editor);
      expectWrites(1, () => editCardInput(copy.id, '角度', 40), 'GLB tree panel angle');
      const wider = Number((copy.width * 1.25).toFixed(4));
      expectWrites(1, () => editCardInput(copy.id, '寬', wider), 'GLB tree panel width');
      expectWrites(0, () => panel.onObstacleDimensionChange(copy, 'width', wider), 'GLB tree repeated resize');
      const resized = rowById(copy.id);
      check(near(dimensions(resized), dimensions(copy).map(value => value * wider / copy.width))
        && near(clone.scaling.asArray(), source.scale.map(value => value * wider / copy.width))
        && Math.abs(measure(clone).height - resized.height) < 0.0003, 'GLB tree panel resize preserves model proportions');
      check(Math.abs(clone.rotation.y - 40 * Math.PI / 180) < 0.0001 && near(pose(resized), [position.x, position.y, position.z]),
        'GLB tree panel rotation and resize preserve center and bottom');
      checkPose(resized, clone, 'GLB tree resize');

      select(copy);
      const drag = editor.interaction.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      clone.position.addInPlace(new Vector(2, 0.5, -1));
      check(rowById(copy.id) === resized, 'GLB tree drag defers the field update');
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'GLB tree drag completion');
      const moved = rowById(copy.id);
      check(near(pose(moved), [resized.x + 2, resized.y - 1, resized.startHeight + 0.5])
        && near(dimensions(moved), dimensions(resized)) && moved.angle === 40, 'GLB tree drag updates only field position');
      checkPose(moved, clone, 'GLB tree drag');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'GLB tree replayed drag completion');

      editor.onMenuAction('enterScaleEdit');
      const scale = editor.sceneRuntime.gizmos.gizmos.scaleGizmo;
      scale.onDragStartObservable.notifyObservers({});
      clone.scaling.x *= -1.1;
      expectWrites(1, () => scale.onDragEndObservable.notifyObservers({}), 'GLB tree single-axis scale');
      expectWrites(0, () => scale.onDragEndObservable.notifyObservers({}), 'GLB tree replayed scale completion');
      const scaled = rowById(copy.id);
      check(near(dimensions(scaled), [moved.length * 1.1, moved.width, moved.height]), 'GLB tree gizmo preserves the other dimensions');
      const nextPosition = { x: scaled.x + 0.03, y: scaled.y, z: scaled.startHeight };
      expectWrites(1, () => panel.onObstaclePositionChange(scaled, nextPosition), 'GLB tree panel update after scale');
      check(clone.scaling.x < 0, 'GLB tree panel update preserves the gizmo scale direction');
      checkPose(rowById(copy.id), clone, 'GLB tree scale and panel projection');

      expectWrites(1, () => cardFor(copy.id).querySelector('.clear-btn').click(), 'GLB tree deletion');
      expectWrites(0, () => panel.onClearObstacle(moved), 'GLB tree repeated deletion');
      check(!rowById(copy.id) && clone.isDisposed() && copyMeshes.every(mesh => mesh.isDisposed()), 'GLB tree deletion removes the copied hierarchy');
      check(originals.every(original => rowById(original.row.id) === original.row && !original.owner.isDisposed()
        && near(measure(original.owner).pose, original.pose) && near(original.owner.scaling.asArray(), original.scale)),
      'GLB tree operations preserve the source and neighboring tree');
      check(originalMeshes.every(mesh => mesh.material && editor.scene.materials.includes(mesh.material)),
        'GLB tree source materials survive copy deletion');
    } finally {
      subscription.unsubscribe();
      for (const id of [...originals.map(original => original.row.id), copyId]) {
        const row = rowById(id);
        if (row) panel.onClearObstacle(row);
      }
      editor.handleRightPanelChange(null);
    }
  }, { ids, placements });
  console.log('GLB landscape synchronization passed: multi-mesh trees, uniform panel edits and isolated writes');
}

async function verifyGisLandscapeSync(page) {
  await page.evaluate(() => window.__editScene.handleRightPanelChange('field'));
  await page.waitForSelector('app-edit-field-panel');
  const placements = [[86, 104, 2], [140, 160, 3]];
  await page.evaluate(async (placements) => {
    const editor = window.__editScene;
    await editor.sceneRuntime.models.ensure('tree');
    for (const field of placements) {
      editor.spawnLandscapeFromTemplate('tree', window.__gisTestCoordinates.worldPoint(field), 'ground');
    }
  }, placements);
  await page.waitForFunction(() => window.__editScene.fieldDomainStore.snapshot.obstacles
    .filter(row => row.shape === 'tree').length === 2);

  await page.evaluate((placements) => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const originals = store.snapshot.obstacles.filter(row => row.shape === 'tree');
    const rowById = (id) => store.snapshot.obstacles.find(row => row.id === id);
    const ownerById = (id) => editor.sceneObjectRegistry.get(id)?.ownerNode;
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const near = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 0.0003);
    const measure = (owner) => {
      owner.computeWorldMatrix(true);
      const meshes = owner.getChildMeshes(false).filter(mesh => mesh.getTotalVertices() > 0 && mesh.isVisible);
      check(meshes.length > 0, 'tree has visible geometry');
      const boxes = meshes.map(mesh => {
        mesh.computeWorldMatrix(true);
        return mesh.getBoundingInfo().boundingBox;
      });
      const min = axis => Math.min(...boxes.map(box => box.minimumWorld[axis]));
      const max = axis => Math.max(...boxes.map(box => box.maximumWorld[axis]));
      return { anchor: [(min('x') + max('x')) / 2, min('y'), (min('z') + max('z')) / 2], height: max('y') - min('y') };
    };
    const starting = originals.map((row, i) => {
      const owner = ownerById(row.id);
      const projected = measure(owner);
      const world = window.__gisTestCoordinates.worldPoint(placements[i]).asArray();
      check(near([row.x, row.y, row.startHeight], placements[i]) && near(projected.anchor, world),
        'tree placement keeps the visible center and bottom on the placement point');
      return { row, owner, anchor: projected.anchor, scale: owner.scaling.asArray() };
    });
    const source = starting[0];
    let writes = 0;
    const subscription = store.state$.subscribe(() => { writes++; });
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': ' + (writes - before));
    };
    let copyId;
    try {
      expectWrites(1, () => editor.duplicateSceneObjectByOwner(source.owner), 'tree duplicate writes once');
      const copy = store.snapshot.obstacles.at(-1);
      copyId = copy.id;
      const clone = ownerById(copy.id);
      check(copy.id !== source.row.id && clone.uniqueId !== source.owner.uniqueId && copy.ownerMeshId === clone.uniqueId,
        'tree copy has independent IDs');
      check(copy.material === source.row.material && clone.metadata.blocksSignal === false, 'tree copy keeps landscape settings');
      check(clone.getChildMeshes(false).every(child => child.metadata?.ownerMeshUniqueId === clone.uniqueId),
        'tree copy binds child meshes to its own owner');

      const start = measure(clone).anchor;
      const position = { x: copy.x + 0.02, y: copy.y, z: copy.startHeight + 0.03 };
      expectWrites(1, () => panel.onObstaclePositionChange(copy, position), 'tree panel position writes once');
      check(near(measure(clone).anchor, [start[0] + 0.02, start[1] + 0.03, start[2]]), 'tree projects the two-centimeter edit');
      const edited = rowById(copy.id);
      check(near([edited.position.x, edited.position.y, edited.position.z], [edited.x, edited.y, edited.startHeight]),
        'tree position alias stays aligned');
      expectWrites(0, () => panel.onObstaclePositionChange(copy, position), 'tree repeated panel position');

      const anchor = measure(clone).anchor;
      expectWrites(1, () => panel.onObstacleFieldChange(copy, 'angle', 40), 'tree rotates once');
      expectWrites(1, () => panel.onObstacleFieldChange(copy, 'height', copy.height * 1.25), 'tree resizes once');
      expectWrites(0, () => panel.onObstacleFieldChange(copy, 'height', copy.height * 1.25), 'tree repeated resize');
      const resized = rowById(copy.id);
      const geometry = measure(clone);
      check(near(geometry.anchor, anchor) && Math.abs(clone.rotation.y - 40 * Math.PI / 180) < 0.0001,
        'tree rotation and resizing preserve visible center and bottom');
      check(near([resized.length, resized.width, geometry.height], [copy.length * 1.25, copy.width * 1.25, resized.height]),
        'tree resizing preserves proportions and projects height');

      editor.selectionVisuals.selectedOwner = source.owner;
      editor.selectionVisuals.bindMove(clone);
      const drag = editor.selectionVisuals.gestures.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      const target = clone.getAbsolutePosition().clone();
      target.x += 6;
      target.z += 2;
      clone.setAbsolutePosition(target);
      clone.computeWorldMatrix(true);
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'tree drag commits once');
      const moved = rowById(copy.id);
      check(near([moved.x, moved.y, moved.startHeight], [resized.x + 6, resized.y + 2, resized.startHeight])
        && near([moved.length, moved.width, moved.height], [resized.length, resized.width, resized.height]),
        'tree drag changes only the copy position');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'tree replayed drag end');
      editor.selectionVisuals.gestures.detachMove();

      expectWrites(1, () => panel.onClearObstacle(moved), 'tree delete writes once');
      expectWrites(0, () => panel.onClearObstacle(moved), 'tree replayed delete');
      check(!rowById(copy.id) && !ownerById(copy.id) && clone.isDisposed(), 'tree deletes only the copy');
      check(starting.every(({ row, owner, anchor, scale }) => rowById(row.id) === row && !owner.isDisposed()
        && near(measure(owner).anchor, anchor) && near(owner.scaling.asArray(), scale)), 'original trees stay in place');
    } finally {
      subscription.unsubscribe();
      editor.selectionVisuals.gestures.detachMove();
      editor.selectionVisuals.selectedOwner = null;
      for (const id of [...originals.map(row => row.id), copyId]) {
        const remaining = rowById(id);
        if (remaining) panel.onClearObstacle(remaining);
      }
      editor.handleRightPanelChange(null);
    }
  }, placements);
  console.log('GIS landscape synchronization passed: multi-mesh trees, uniform scaling and idempotent edits');
}


async function verifyGisZoneSync(page, restoredRegionId) {
  await page.evaluate(restore => {
    const editor = window.__editScene;
    if (!restore) {
      const at = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 0]);
      editor.spawnRegionBoxAt('customZone', at(90, 75), 'ground');
      editor.spawnRegionBoxAt('customZone', at(135, 100), 'ground');
      const source = editor.fieldDomainStore.snapshot.zones[0];
      editor.fieldDomainStore.updateZone(source.id, { length: 38.5, width: 20.25, angle: 18.5 });
      editor.onConfirmZonePathLoss([{ rowId: source.id, pathLossModelId: 31 }]);
    }
    editor.handleRightPanelChange('field');
  }, restoredRegionId ?? null);
  await page.waitForSelector('app-edit-field-panel');
  const expected = await page.evaluate(async ({ restoredRegionId, savedRegions }) => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const rowById = id => panel.zoneList.find(row => row.id === id);
    const meshById = id => editor.sceneObjectRegistry.get(id)?.ownerNode;
    const pair = row => store.snapshot.regionalDivisions.find(region => region.sceneObjectId === String(row.meshId));
    const check = (ok, message) => { if (!ok) throw Error(message); };
    const near = (a, b, tolerance = .0003) => Math.abs(a - b) < tolerance;
    const samePoints = (actual, expected, tolerance = .0003) => actual.length === expected.length
      && expected.every(([x, y]) => actual.some(([a, b]) => Math.abs(x - a) < tolerance && Math.abs(y - b) < tolerance));
    const floor = editor.floorMesh.getBoundingInfo().boundingBox.minimumWorld;
    const sceneShape = mesh => {
      const matrix = mesh.computeWorldMatrix(true);
      const { minimum, maximum, centerWorld } = mesh.getBoundingInfo().boundingBox;
      const Vector = mesh.position.constructor;
      const vertices = [minimum.x, maximum.x].flatMap(x => [minimum.z, maximum.z].map(z => {
        const world = Vector.TransformCoordinates(new Vector(x, 0, z), matrix);
        return [world.x - floor.x, world.z - floor.z];
      }));
      return { vertices, elevation: centerWorld.y, center: [centerWorld.x - floor.x, centerWorld.z - floor.z] };
    };
    const assertPair = (row, mesh) => {
      const region = pair(row);
      const world = sceneShape(mesh);
      check(row === rowById(row.id) && row.meshId === mesh.uniqueId && mesh.metadata.fieldRowId === row.id,
        'zone list and scene own the same field ID');
      check(near(world.center[0], row.x) && near(world.center[1], row.y), 'zone scene center matches the list');
      // The saved pivot and corners are independently rounded to seven GPS decimal places.
      const tolerance = restoredRegionId == null ? .0003 : .02;
      check(region && near(region.rotateCenter[0], row.x, tolerance) && near(region.rotateCenter[1], row.y, tolerance)
        && near(region.rotateAngle, row.angle) && samePoints(region.vertices, world.vertices, tolerance),
      'zone regionalDivision matches the live rotated mesh');
      return region;
    };
    check(panel.zoneList.length === 2, 'two zones in the field panel');
    const originals = panel.zoneList.map(row => {
      const mesh = meshById(row.id);
      const region = assertPair(row, mesh);
      if (savedRegions) {
        const saved = savedRegions.find(item => item.regionId === region.regionID);
        check(saved?.shape?.rotateCenter, 'restored zone has a saved pivot for its region ID');
        const pivot = window.__gisTestCoordinates.fieldPoint(saved.shape.rotateCenter);
        check(near(region.rotateCenter[0], pivot.x) && near(region.rotateCenter[1], pivot.y),
          'restoring a rectangle retains its saved rotation pivot');
      }
      return { row, mesh, region, scene: sceneShape(mesh), material: mesh.material };
    });
    const source = originals.find(item => item.region.pathLossModelId === 31);
    check(source && (restoredRegionId == null || source.region.regionID === restoredRegionId), 'zone model and region ID restored');
    let writes = 0;
    let lastState;
    const subscription = store.state$.subscribe(state => { writes++; lastState = state; });
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, label + ': ' + (writes - before));
      check(lastState.zones.length === lastState.regionalDivisions.length, 'zone and region are updated together');
    };
    let copyId;
    try {
      expectWrites(1, () => editor.duplicateSceneObjectByOwner(source.mesh), 'zone copy writes once');
      const copy = panel.zoneList.at(-1);
      copyId = copy.id;
      const clone = meshById(copyId);
      const copyRegion = assertPair(copy, clone);
      check(copy.id !== source.row.id && clone.uniqueId !== source.mesh.uniqueId
        && copyRegion.regionID !== source.region.regionID && clone.material !== source.material
        && copyRegion.pathLossModelId === 31, 'zone copy gets independent IDs and preserves the path loss model');
      check(near(copyRegion.rotateCenter[0] - source.region.rotateCenter[0], copy.x - source.row.x)
        && near(copyRegion.rotateCenter[1] - source.region.rotateCenter[1], copy.y - source.row.y),
      'zone copy translates the saved pivot by the same amount as the mesh');

      const position = { x: copy.x + .02, y: copy.y + .03, z: 0 };
      expectWrites(1, () => panel.onZonePositionChange(copy, position), 'zone panel position writes once');
      expectWrites(0, () => panel.onZonePositionChange(copy, position), 'zone repeated panel position');
      expectWrites(1, () => panel.onZoneFieldChange(copy, 'length', 42.12567), 'zone length writes once');
      expectWrites(1, () => panel.onZoneFieldChange(copy, 'width', 18.37569), 'zone width writes once');
      expectWrites(1, () => panel.onZoneFieldChange(copy, 'angle', 37.125), 'zone angle writes once');
      expectWrites(0, () => panel.onZoneFieldChange(copy, 'angle', 37.125), 'zone repeated panel angle');
      const edited = rowById(copyId);
      const editedScene = sceneShape(clone);
      const editedRegion = assertPair(edited, clone);
      check(near(edited.x, position.x) && near(edited.y, position.y) && edited.angle === 37.125
        && edited.length === 42.12567 && edited.width === 18.37569
        && editedRegion.regionID === copyRegion.regionID && editedScene.elevation === source.scene.elevation,
      'panel changes only the requested zone geometry and preserves IDs and elevation');

      editor.selectionVisuals.selectedOwner = source.mesh;
      editor.selectionVisuals.bindMove(clone);
      const drag = editor.selectionVisuals.gestures.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'zone drag without motion');
      drag.onDragStartObservable.notifyObservers({});
      const target = clone.getAbsolutePosition().clone();
      target.x += 6;
      target.z += 2;
      clone.setAbsolutePosition(target);
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'zone drag writes once');
      const moved = rowById(copyId);
      const region = assertPair(moved, clone);
      check(near(moved.x, edited.x + 6) && near(moved.y, edited.y + 2) && moved.angle === edited.angle
        && moved.width === edited.width && moved.length === edited.length && region.regionID === copyRegion.regionID
        && near(region.rotateCenter[0], editedRegion.rotateCenter[0] + 6)
        && near(region.rotateCenter[1], editedRegion.rotateCenter[1] + 2)
        && samePoints(region.vertices, editedRegion.vertices.map(([x, y]) => [x + 6, y + 2])),
      'zone drag translates the region without rewriting the panel dimensions or angle');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'zone repeated drag end');
      editor.selectionVisuals.gestures.detachMove();

      await editor.executeStoreTask('update');
      expectWrites(1, () => panel.onClearZone(moved), 'zone panel deletion writes once');
      expectWrites(0, () => panel.onClearZone(moved), 'zone repeated panel deletion');
      check(!rowById(copyId) && !meshById(copyId) && !pair(moved) && clone.isDisposed(), 'zone delete removes the copy and its region');

      expectWrites(1, () => editor.duplicateSceneObjectByOwner(source.mesh), 'zone second copy writes once');
      const sceneCopy = panel.zoneList.at(-1);
      copyId = sceneCopy.id;
      const sceneClone = meshById(copyId);
      expectWrites(1, () => editor.deleteSceneObjectByOwner(sceneClone), 'zone scene deletion writes once');
      expectWrites(0, () => editor.deleteSceneObjectByOwner(sceneClone), 'zone repeated scene deletion');
      check(!rowById(copyId) && !meshById(copyId) && !pair(sceneCopy) && sceneClone.isDisposed(), 'scene deletion removes the paired region');
      check(originals.every(({ row, mesh, region, scene, material }) => rowById(row.id) === row && pair(row) === region
        && meshById(row.id) === mesh && !mesh.isDisposed() && samePoints(sceneShape(mesh).vertices, scene.vertices)
        && mesh.material === material && editor.scene.materials.includes(material)), 'source and neighboring zone stay intact');
      return { region, sourceId: source.region.regionID };
    } finally {
      subscription.unsubscribe();
      editor.selectionVisuals.gestures.detachMove();
      editor.selectionVisuals.selectedOwner = null;
      const leftover = copyId && rowById(copyId);
      if (leftover) panel.onClearZone(leftover);
      editor.handleRightPanelChange(null);
    }
  }, { restoredRegionId, savedRegions: restoredRegionId == null ? null : historical.field.regionalDivision });
  const saved = saves.at(-1).field.regionalDivision;
  const copy = saved.find(region => region.regionId === expected.region.regionID);
  assert.ok(copy);
  assert.equal(copy.pathLossModel.id, 31);
  assert.equal(copy.shape.rotateAngle, expected.region.rotateAngle);
  const decoded = await readSavedRegionPoints(page, copy.shape);
  const comparePoint = (actual, expected) => {
    near(actual[0], expected[0], .02);
    near(actual[1], expected[1], .02);
  };
  comparePoint(decoded.center, expected.region.rotateCenter);
  assert.equal(decoded.vertices.length, expected.region.vertices.length);
  decoded.vertices.forEach((vertex, index) => comparePoint(vertex, expected.region.vertices[index]));
  assert.ok(saved.some(region => region.regionId === expected.sourceId));
  console.log(`GIS custom zone scene, list and regionalDivision agree (${restoredRegionId == null ? 'new' : 'restored'})`);
  return expected.sourceId;
}

async function verifyGisObservationSync(page, restoredSubfieldId) {
  await page.evaluate(restored => {
    const editor = window.__editScene;
    if (!restored) {
      const at = (x, y) => window.__gisTestCoordinates.worldPoint([x, y, 0]);
      editor.spawnRegionBoxAt('observeZone', at(75, 95), 'ground');
      editor.spawnRegionBoxAt('observeZone', at(130, 125), 'ground');
      const row = editor.fieldDomainStore.snapshot.observes[0];
      const mesh = editor.sceneObjectRegistry.get(row.id).ownerNode;
      mesh.scaling.set(.7, 1, .4);
      mesh.rotation.y = -28.25 * Math.PI / 180;
      editor.selectionVisuals.commitTransform(mesh, 'manual');
    }
    editor.handleRightPanelChange('field');
  }, restoredSubfieldId ?? null);
  await page.waitForSelector('app-edit-field-panel');
  const expected = await page.evaluate(async restoredSubfieldId => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const panel = window.ng.getComponent(document.querySelector('app-edit-field-panel'));
    const rowById = id => panel.observeList.find(row => row.id === id);
    const meshById = id => editor.sceneObjectRegistry.get(id)?.ownerNode;
    const pair = row => store.snapshot.subfields.find(item => item.sceneObjectId === String(row.meshId));
    const check = (ok, label) => { if (!ok) throw Error(label); };
    const close = (actual, expected, tolerance = .0003) => Math.abs(actual - expected) < tolerance;
    const samePoints = (actual, expected, tolerance) => actual.length === expected.length
      && expected.every(([x, y]) => actual.some(([a, b]) => close(x, a, tolerance) && close(y, b, tolerance)));
    const translated = (vertices, x, y) => vertices.map(([a, b]) => [a + x, b + y]);
    const floor = editor.floorMesh.getBoundingInfo().boundingBox.minimumWorld;
    const sceneShape = mesh => {
      const matrix = mesh.computeWorldMatrix(true);
      const { minimum, maximum, centerWorld } = mesh.getBoundingInfo().boundingBox;
      const Vector = mesh.position.constructor;
      const vertices = [minimum.x, maximum.x].flatMap(x => [minimum.z, maximum.z].map(z => {
        const world = Vector.TransformCoordinates(new Vector(x, 0, z), matrix);
        return [world.x - floor.x, world.z - floor.z];
      }));
      return { vertices, x: centerWorld.x - floor.x, y: centerWorld.z - floor.z, z: centerWorld.y };
    };
    const assertPair = row => {
      const mesh = meshById(row.id);
      const subfield = pair(row);
      const scene = sceneShape(mesh);
      const tolerance = restoredSubfieldId == null ? .0003 : .02;
      check(row === rowById(row.id) && mesh.uniqueId === row.meshId && mesh.metadata.fieldRowId === row.id,
        'observation scene and list share the same field ID');
      check(close(scene.x, row.x) && close(scene.y, row.y) && close(scene.z, row.z), 'observation position matches the list');
      check(subfield && close(subfield.rotateCenter[0], row.x) && close(subfield.rotateCenter[1], row.y)
        && samePoints(subfield.vertices, scene.vertices, tolerance), 'subfield matches the observation rectangle');
      return { row, mesh, subfield, scene };
    };
    check(panel.observeList.length === 2, 'two observations appear in the field panel');
    const originals = panel.observeList.map(assertPair);
    const source = originals.find(item => item.subfield.rotateAngle === 28.25);
    check(source && (restoredSubfieldId == null || source.subfield.subfieldID === restoredSubfieldId),
      'saved observation ID and nonzero angle are present');
    let writes = 0;
    let lastState;
    const subscription = store.state$.subscribe(state => { writes++; lastState = state; });
    const expectWrites = (count, action, label) => {
      const before = writes;
      action();
      check(writes - before === count, `${label}: ${writes - before}`);
      check(lastState.observes.length === lastState.subfields.length, 'observation list and subfields are emitted together');
    };
    let copyId;
    try {
      expectWrites(1, () => editor.duplicateSceneObjectByOwner(source.mesh), 'observation copy writes once');
      const copy = panel.observeList.at(-1);
      copyId = copy.id;
      const { mesh: clone, subfield: copyShape } = assertPair(copy);
      check(copyId !== source.row.id && copy.meshId !== source.row.meshId && copyShape.subfieldID !== source.subfield.subfieldID,
        'observation copy has independent IDs');
      const position = { x: copy.x + .02, y: copy.y + .03, z: copy.z };
      expectWrites(1, () => panel.onObservePositionChange(copy, position), 'observation panel position writes once');
      expectWrites(0, () => panel.onObservePositionChange(copy, position), 'observation repeated panel position');
      check(copyShape.rotateAngle === source.subfield.rotateAngle
        && samePoints(copyShape.vertices, translated(source.subfield.vertices, copy.x - source.row.x, copy.y - source.row.y)),
      'observation copy preserves its source footprint and angle');
      const edited = assertPair(rowById(copyId));
      check(close(edited.row.x, position.x) && close(edited.row.y, position.y) && edited.row.z === copy.z
        && samePoints(edited.subfield.vertices, translated(copyShape.vertices, .02, .03)), 'panel translates only the paired footprint');

      editor.selectionVisuals.selectedOwner = source.mesh;
      editor.selectionVisuals.bindMove(clone);
      const drag = editor.selectionVisuals.gestures.moveBehavior;
      drag.onDragStartObservable.notifyObservers({});
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'observation drag without motion');
      drag.onDragStartObservable.notifyObservers({});
      const target = clone.getAbsolutePosition().clone();
      target.x += 6;
      target.z += 2;
      clone.setAbsolutePosition(target);
      expectWrites(1, () => drag.onDragEndObservable.notifyObservers({}), 'observation drag writes once');
      expectWrites(0, () => drag.onDragEndObservable.notifyObservers({}), 'observation repeated drag end');
      editor.selectionVisuals.gestures.detachMove();
      const moved = assertPair(rowById(copyId));
      check(close(moved.row.x, edited.row.x + 6) && close(moved.row.y, edited.row.y + 2) && moved.row.z === edited.row.z
        && moved.subfield.rotateAngle === edited.subfield.rotateAngle && moved.subfield.subfieldID === copyShape.subfieldID
        && samePoints(moved.subfield.vertices, translated(edited.subfield.vertices, 6, 2)), 'drag preserves the observation footprint and IDs');

      clone.scaling.x *= .8;
      clone.rotation.y = -35.5 * Math.PI / 180;
      expectWrites(1, () => editor.selectionVisuals.commitTransform(clone, 'manual'), 'observation scene resize and rotation write once');
      expectWrites(0, () => editor.selectionVisuals.commitTransform(clone, 'manual'), 'observation repeated scene resize and rotation');
      const reshaped = assertPair(rowById(copyId));
      check(reshaped.subfield.rotateAngle === 35.5 && reshaped.subfield.subfieldID === moved.subfield.subfieldID,
        'observation geometry edits retain the paired subfield ID');
      await editor.executeStoreTask('update');

      expectWrites(1, () => panel.onClearObserve(moved.row), 'observation panel deletion writes once');
      expectWrites(0, () => panel.onClearObserve(moved.row), 'observation repeated panel deletion');
      check(!rowById(copyId) && !meshById(copyId) && !pair(moved.row) && clone.isDisposed(), 'panel deletes only the paired observation');
      expectWrites(1, () => editor.duplicateSceneObjectByOwner(source.mesh), 'observation second copy writes once');
      const second = assertPair(panel.observeList.at(-1));
      copyId = second.row.id;
      expectWrites(1, () => editor.deleteSceneObjectByOwner(second.mesh), 'observation scene deletion writes once');
      expectWrites(0, () => editor.deleteSceneObjectByOwner(second.mesh), 'observation repeated scene deletion');
      check(!rowById(copyId) && !meshById(copyId) && !pair(second.row) && second.mesh.isDisposed(), 'scene deletes only its paired observation');
      check(originals.every(({ row, mesh, subfield, scene }) => rowById(row.id) === row && pair(row) === subfield
        && meshById(row.id) === mesh && !mesh.isDisposed() && samePoints(sceneShape(mesh).vertices, scene.vertices)),
      'source and neighboring observation remain unchanged');
      return { subfield: reshaped.subfield, sourceId: source.subfield.subfieldID };
    } finally {
      subscription.unsubscribe();
      editor.selectionVisuals.gestures.detachMove();
      editor.selectionVisuals.selectedOwner = null;
      const leftover = copyId && rowById(copyId);
      if (leftover) panel.onClearObserve(leftover);
      editor.handleRightPanelChange(null);
    }
  }, restoredSubfieldId ?? null);
  const saved = saves.at(-1).field.subfieldList;
  const copy = saved.find(item => item.subfieldId === expected.subfield.subfieldID);
  assert.equal(saved.length, 3);
  assert.ok(copy && saved.some(item => item.subfieldId === expected.sourceId));
  assert.equal(copy.shape.rotateAngle, expected.subfield.rotateAngle);
  const decoded = await readSavedRegionPoints(page, copy.shape);
  const comparePoint = (actual, expected) => actual.forEach((axis, index) => near(axis, expected[index], .02));
  comparePoint(decoded.center, expected.subfield.rotateCenter);
  assert.equal(decoded.vertices.length, expected.subfield.vertices.length);
  decoded.vertices.forEach((vertex, index) => comparePoint(vertex, expected.subfield.vertices[index]));
  console.log(`GIS observation scene, list and subfieldList agree (${restoredSubfieldId == null ? 'new' : 'restored'})`);
  return expected.sourceId;
}

async function verifyDetachedRegistryDelete(page) {
  const removed = await page.evaluate(() => {
    const editor = window.__editScene;
    const store = editor.fieldDomainStore;
    const point = window.__gisTestCoordinates.worldPoint([80, 96, 0]);
    editor.spawnRegionBoxAt('customZone', point, 'ground');
    editor.spawnRegionBoxAt('customZone', point, 'ground');
    const [target, neighbor] = store.snapshot.zones.slice(-2);
    const owner = editor.sceneObjectRegistry.get(target.id).ownerNode;
    const neighborMesh = editor.sceneObjectRegistry.get(neighbor.id).ownerNode;
    const detached = editor.floorMesh.clone('detached_registry_root', null, true);
    detached.isVisible = false;
    detached.isPickable = false;
    detached.metadata = { fieldRowId: neighbor.id };
    editor.sceneObjectRegistry.register(target.id, 'zone', owner, detached, 'customZone');
    try {
      editor.duplicateSceneObjectByOwner(detached);
      const copy = store.snapshot.zones.at(-1);
      const copyOwner = editor.sceneObjectRegistry.get(copy.id).ownerNode;
      const copyRoot = copyOwner.getChildMeshes(false).find(mesh => mesh.name.startsWith('detached_registry_root_dup'));
      const independentCopy = copy.id !== target.id && copyRoot?.uniqueId !== detached.uniqueId
        && editor.sceneObjectRegistry.resolveOwner(editor.scene, copyRoot) === copyOwner;
      if (copy.id !== target.id && copy.id !== neighbor.id) editor.deleteSceneObjectByOwner(copyOwner);
      editor.deleteSceneObjectByOwner(detached);
      return {
        independentCopy,
        targetGone: !store.snapshot.zones.includes(target) && !editor.sceneObjectRegistry.has(target.id),
        meshesGone: owner.isDisposed() && detached.isDisposed(),
        targetPairGone: !store.snapshot.regionalDivisions.some(region => region.sceneObjectId === String(target.meshId)),
        neighborPreserved: !neighborMesh.isDisposed() && store.snapshot.zones.includes(neighbor)
          && store.snapshot.regionalDivisions.some(region => region.sceneObjectId === String(neighbor.meshId)),
      };
    } finally {
      if (!detached.isDisposed()) detached.dispose(false, false);
      editor.deleteSceneObjectByOwner(neighborMesh);
      if (!owner.isDisposed()) editor.deleteSceneObjectByOwner(owner);
    }
  });
  assert.deepEqual(removed, { independentCopy: true, targetGone: true, meshesGone: true, targetPairGone: true, neighborPreserved: true });
}

async function run() {
 assert.ok(fs.existsSync(path.join(root, 'index.html')), 'Build the development app before running this check');
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try {
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 await installGisEditorAccess(page);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('son_auth_state',JSON.stringify({userId:'gis-test',sessionId:'fixture',license:{enable_add_delete:1,enable_cellular:1,enable_wifi:1,enable_multi:1,enable_ris:1}})));
 await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname,method=req.method();
   if(url.origin===origin&&!p.startsWith('/api/') && !p.startsWith('/tile/'))return route.continue();
   const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'*'};
   if(method==='OPTIONS')return route.fulfill({status:204,headers});
   if (p.startsWith('/tile/')) return route.fulfill({ status: 200, headers, contentType: 'image/png', body: png });
   let json={};
   if(p.endsWith('/interpreter'))json={elements:[]};
   if(p.startsWith('/api/history/'))json={history:[]};
   // Scene editing requires real catalog IDs; an empty catalog is tested separately.
   if(p.startsWith('/api/getRis/'))json=[{id:50,risName:'Fixture RIS'}];
   if(p.startsWith('/api/getRisProfiles/'))json=[{profileId:51}];
   if(p.startsWith('/api/historyDetail/'))json={taskId:'saved-task',sessionId:'fixture',taskName:'GIS Fixture',input:historical};
   if(p==='/api/storeTask'&&method==='POST'){saves.push(req.postDataJSON());json={taskId:'saved-task',result:1};}
   return route.fulfill({status:200,headers,json});
 });
 const waitScene=async()=>{
  try{await page.waitForFunction(()=>{const h=document.querySelector('app-edit-scene'),c=h&&window.ng?.getComponent(h);return !!c?.floorMesh&&!c.loading&&!c.loadingError;},null,{timeout:30000});}
  catch(e){console.log('Scene diagnostics',page.url(),errors.slice(-5),await page.locator('body').innerText().then(s=>s.slice(0,600)));throw e;}
 };
 await page.goto(origin+'/project/new');
 await page.waitForFunction(()=>{const h=document.querySelector('app-new-project');return h&&!!window.ng?.getComponent(h);});
 await page.evaluate(()=>{
    const c=window.ng.getComponent(document.querySelector('app-new-project'));
    c.draft.setProjectMeta({projectName:'GIS Fixture',fieldMapSource:'gis',networkType:'5G+WiFi',band:'n78',wifiBand:'5GHz',fieldSize:{length:250,width:250,height:15}});
    c.onCommittedFromPicker({provider:'osm',zoom:17,committedAtISO:new Date().toISOString(),bbox:{south:24.7735,west:121.0438,north:24.7757,east:121.0462}});
 });
 await waitScene();
 await verifyPlanningModeEvent(page, 'app-edit-scene');

 const auditInGis = async (keys) => page.evaluate(keys=>{
    const c=window.__editScene, s=c.fieldDomainStore, inspected=[];
    const check=(ok,what)=>{if(!ok)throw Error(what);};
    for (const key of keys) {
      const src=s.snapshot[key][0], len=s.snapshot[key].length;
      check(src, 'missing GIS '+key);
      const source=c.sceneObjectRegistry.get(src.id)?.ownerNode;
      check(source&&!source.isDisposed(), 'missing owner '+key+'/'+src.id);
      const original=JSON.stringify(src), originalPos=source.position.asArray().join();
      const mesh=c.sceneObjectRegistry.get(src.id).rootMesh;
      const sourceTarget=source.getChildMeshes(false).at(-1)||source;
       c.duplicateSceneObjectByOwner(c.sceneObjectRegistry.resolveOwner(c.scene, sourceTarget));
      const copyRow=s.snapshot[key].at(-1);
      const clone=c.sceneObjectRegistry.get(copyRow.id)?.ownerNode;
      check(s.snapshot[key].length===len+1&&src.id!==copyRow.id&&clone!==source, 'GIS identity '+key);
      const cloneTarget=clone.getChildMeshes(false).at(-1)||clone;
      if (cloneTarget!==clone) cloneTarget.metadata={...cloneTarget.metadata,fieldRowId:src.id,ownerMeshUniqueId:source.uniqueId};
       check(c.sceneObjectRegistry.resolveOwner(c.scene, cloneTarget)===clone,'GIS stale child metadata '+key);
      c.selectionVisuals.bindMove(clone);
      c.selectionVisuals.gestures.moveBehavior.onDragStartObservable.notifyObservers({});
      clone.position.x+=6; clone.position.z+=2; clone.computeWorldMatrix(true);
      c.selectionVisuals.gestures.moveBehavior.onDragEndObservable.notifyObservers({});
      c.selectionVisuals.gestures.detachMove();
      const moved=s.snapshot[key].find(row=>row.id===copyRow.id);
      check(Math.abs(moved.x-copyRow.x)>1&&Math.abs(moved.y-copyRow.y)>1, 'GIS move '+key+': '+JSON.stringify([copyRow,moved]));
      check(JSON.stringify(s.snapshot[key].find(row=>row.id===src.id))===original&&source.position.asArray().join()===originalPos,'GIS original moved '+key);
      c.deleteSceneObjectByOwner(clone);
      check(!s.snapshot[key].find(row=>row.id===copyRow.id)&&clone.isDisposed()&&!source.isDisposed()&&(!mesh||!mesh.isDisposed()),'GIS delete '+key);
      inspected.push(key);
    }
    return inspected;
 },keys);
 await page.evaluate(async()=>{
    const c=window.__editScene, at=(x,y,z=1.3)=>window.__gisTestCoordinates.worldPoint([x,y,z]);
    c.spawnObstaclePrimitiveAt('box',at(23,37),'ground');
    c.spawnBaseStationPlaceableMarkerAt(at(26,38),'ground');
    c.spawnRisPlaceableMarkerAt(at(28,39),'ground');
    c.spawnStandardAntennaProceduralAt(at(30,40),'ground',true);
    await c.sceneRuntime.models.ensure('das');
    c.spawnDasAntennaAt(at(47,60),'ground');
    await c.spawnRISAt(at(32,41),'ground');
    await c.spawnRISAt(at(58,71),'ground');
    await c.sceneRuntime.models.ensure('terminal');
    c.spawnTerminalAt(at(34,42),'ground');
 });
 await verifyFieldCardEvent(page, 'app-edit-scene');
 await verifyGisFieldSceneSync(page, 'ue');
 await verifyGisFieldSceneSync(page, 'candidateRis');
 await verifyGisFieldSceneSync(page, 'candidateBs');
 await verifyGisFieldSceneSync(page, 'existingBs');
 await verifyGisFieldSceneSync(page, 'wifiAp');
 await verifyGisFieldSceneSync(page, 'intelligentPanel');
 await verifyGisRightClickTargets(page);
 await verifyGisBasicObstacleSync(page);
 await verifyGisLandscapeSync(page);
 const sourceRegionId = await verifyGisZoneSync(page);
 await verifyDetachedRegistryDelete(page);
 const sourceSubfieldId = await verifyGisObservationSync(page);
 const types=['obstacles','candidateBs','candidateRis','existingBs','intelligentPanels','ueList'];
 console.log('GIS object isolation:', (await auditInGis(types)).join(', '));
 const original=await page.evaluate(async()=>{
   const c=window.__editScene;
   await c.executeStoreTask('update');
   const {x,y,startHeight:z}=c.fieldDomainStore.snapshot.obstacles[0];
   return {x,y,z};
 });
 assert.ok(saves.length);
 historical=structuredClone(saves.at(-1)); delete historical.output;
 assert.ok(historical.obstacleList.length);
 assert.equal(historical.bsList.defaultBs.length,1);
 assert.equal(historical.apList.defaultAp.length,1);
 assert.equal(historical.risList.defaultRis.length,2);
 historical.obstacleList[0].name='legacy_concrete_wall_1000';
 historical.bsList.candidateBs={position:[{coordinate:[26,38,1.3],installation:'Ceiling'}]};
 historical.apList.candidateAp={position:[{coordinate:[26,38,1.3]},{coordinate:[51,65,2.3],installation:'Hanging'}]};
 historical.risList.candidateRis=[{position:[28,39,1.3],risId:37,profileId:38}];
 await page.evaluate(async()=>{
   const c=window.__editScene;window.oldGis=c;
   window.oldGisScene=c.scene;
   await c.router.navigate(['/project/new']);
 });
 await page.waitForSelector('app-new-project');
 const model=fs.readFileSync(path.join(root,'assets','models','office_chair.glb')).toString('base64');
 await page.evaluate(async base64=>{
   const n=window.ng.getComponent(document.querySelector('app-new-project'));
   n.draft.setProjectMeta({projectName:'GLB Fixture',fieldMapSource:'glb',networkType:'5G',band:'n78'});
   const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
   n.glbTestService.setFile(new File([bytes],'fixture.glb'));
   await n.router.navigate(['/GLBmap']);
 },model);
 try{
  await page.waitForFunction(()=>{const h=document.querySelector('app-glbmap');return !!(h&&window.ng?.getComponent(h)?.isGlbLoaded);},null,{timeout:30000});
 }catch(e){console.log('GLB diagnostics',page.url(),errors,await page.locator('body').innerText().then(s=>s.slice(0,350)));throw e;}
 await verifyPlanningModeEvent(page, 'app-glbmap');
 await verifyGlbBasicObstacleSync(page);
 await verifyGlbLandscapeSync(page);
 await verifyGlbRadioSync(page, 'ue');
 await verifyGlbRadioSync(page, 'existingBs');
 await verifyGlbRadioSync(page, 'candidateBs');
 await verifyGlbRadioSync(page, 'intelligentPanel');
 await verifyGlbRadioSync(page, 'candidateRis');
 await verifyGlbZoneSync(page);
 await verifyGlbObserveSync(page);
 const glbAudit=await page.evaluate(async()=>{
   const c=window.ng.getComponent(document.querySelector('app-glbmap')), s=c.fieldDomainStore;
   const check=(ok,what)=>{if(!ok)throw Error(what);};
   const prev=window.oldGis;
   prev.resultService.setResultMvp({meta:{projectName:'STALE_GIS'}});
   prev.fieldDomainStore.reset();
   check(prev.scene===null&&window.oldGisScene.isDisposed,'GIS scene stayed active after entering GLB');
   check(c.resultService!==prev.resultService&&c.resultService.resultMvp()===null&&c.resultService.viewMode()==='edit','GIS result leaked to GLB');
   check(s!==prev.fieldDomainStore&&s.snapshot.existingBs.length===0&&s.snapshot.candidateBs.length===0&&s.snapshot.ueList.length===0,'GIS field leaked to GLB');
   const V=c.baseModelRoot.position.constructor, at=(x,y,z)=>new V(x,y,z);
   const before=s.snapshot.obstacles.length;
   c.placement.placePrimitive('box',at(2,1.5,4));
   await c.placement.placeAntenna(at(3,2.5,5));
   c.placement.placeCandidateAntenna(at(4,2,6));
   c.placement.placeRis(at(5,3.5,7));
   c.placement.placeCandidateRis(at(6,4.5,8));
   await c.placement.placeTerminal(at(7,5.5,9));
   c.placement.placeZone(at(8,1,10));
   c.placement.placeObserveZone(at(9,2,11));
   const keys=['obstacles','existingBs','candidateBs','intelligentPanels','candidateRis','ueList','zones','observes'];
   const checked=[];
   for (const key of keys) {
     const src=s.snapshot[key][key==='obstacles'?before:0], len=s.snapshot[key].length;
     check(src,'missing GLB '+key);
     const owner=c.fieldScene.findSceneOwnerByRowId(src.id);
     check(owner&&owner.uniqueId===src.ownerMeshId,'GLB owner '+key);
     const oldPos=owner.position.asArray().join(), oldRow=JSON.stringify(src);
     const visible=owner.getChildMeshes(false).find(m=>m.getTotalVertices()>0);
     if (key==='obstacles') {
       const group=new owner.constructor('test-nested-group',c.scene);
       group.parent=owner;
       visible.setParent(group);
     }
     c.fieldScene.duplicateOwner(visible||owner);
     const copied=s.snapshot[key].at(-1),clone=c.fieldScene.findSceneOwnerByRowId(copied.id);
     check(s.snapshot[key].length===len+1&&copied.id!==src.id&&clone.uniqueId!==owner.uniqueId,'GLB identity '+key);
     check(clone.getDescendants(false).length===owner.getDescendants(false).length,'GLB repeated descendants '+key);
     check(clone.getDescendants(false).every(n=>n.metadata?.glbmapOwnerId===clone.uniqueId),'GLB child metadata '+key);
     const material=visible?.material;
     const cloneTarget=clone.getChildMeshes(false).at(-1)||clone;
     if (cloneTarget!==clone) cloneTarget.metadata={...cloneTarget.metadata,rowId:src.id,glbmapOwnerId:owner.uniqueId};
     check(c.interaction.resolveOwner(cloneTarget)===clone,'GLB stale child metadata '+key);
     c.interaction.bindMove(clone);
     c.interaction.moveBehavior.onDragStartObservable.notifyObservers({});
     clone.position.addInPlace(at(3,2,7));
     c.interaction.moveBehavior.onDragEndObservable.notifyObservers({});
     c.interaction.stopTransforms();
     const moved=s.snapshot[key].find(row=>row.id===copied.id);
     check(Math.abs(moved.x-clone.position.x)<1e-5&&Math.abs(moved.y-clone.position.z)<1e-5,'GLB planar axes '+key);
     if (key!=='zones') check(Math.abs((moved.startHeight??moved.z)-clone.position.y)<1e-5,'GLB height '+key);
     check(JSON.stringify(s.snapshot[key].find(row=>row.id===src.id))===oldRow&&owner.position.asArray().join()===oldPos,'GLB source moved '+key);
     c.fieldScene.deleteOwner(cloneTarget);
     check(!s.snapshot[key].find(row=>row.id===copied.id)&&clone.isDisposed()&&!owner.isDisposed()&&(!material||c.scene.materials.includes(material)),'GLB delete or shared material '+key);
     checked.push(key);
   }
   window.oldGlb=c;
   window.oldGlbScene=c.sceneRuntime.scene;
   window.oldGlbEngine=c.sceneRuntime.engine;
   return checked;
 });
 await verifyFieldCardEvent(page, 'app-glbmap');
 await page.evaluate(() => window.oldGlb.router.navigate(['/project/new']));
 console.log('GLB nested copy, coordinate and object isolation:',glbAudit.join(', '));
 await page.waitForSelector('app-new-project');
 await page.evaluate(()=>window.ng.getComponent(document.querySelector('app-new-project')).onEditHistoryTask({taskId:'saved-task',taskName:'GIS Fixture'}));
 await waitScene();
 const restored=await page.evaluate(()=>{
   const c=window.__editScene,s=c.fieldDomainStore,old=window.oldGlb;
   old.resultService.setResultMvp({meta:{projectName:'STALE_GLB'}});
   old.fieldDomainStore.addCandidateBs({x:900,y:900,z:900});
   const row=s.snapshot.obstacles.find(r=>r.id==='legacy_concrete_wall_1000'), owner=c.sceneObjectRegistry.get(row?.id)?.ownerNode;
   return {
     isolated:s!==old.fieldDomainStore&&c.resultService!==old.resultService&&c.resultService.resultMvp()?.meta?.projectName!=='STALE_GLB',
     released:old.sceneRuntime.scene===null&&old.sceneRuntime.engine===null&&
       window.oldGlbScene.isDisposed&&window.oldGlbEngine.activeRenderLoops.length===0,
     pos:row&&{x:row.x,y:row.y,z:row.startHeight},
     mapped:!!owner&&!owner.isDisposed()&&owner.metadata.fieldRowId===row.id,
     obstacles:s.snapshot.obstacles.length,
     bs:s.snapshot.candidateBs.map(r=>[r.pool,r.x,r.y,r.z,r.installation ?? null]),
     ris:s.snapshot.candidateRis.map(r=>[r.x,r.y,r.z,r.risId,r.profileId]),
     existing:s.snapshot.existingBs.map(row=>row.protocol).sort(),
     panels:s.snapshot.intelligentPanels.length,
     terminals:s.snapshot.ueList.length
   };
 });
 assert.ok(restored.isolated&&restored.mapped);
 assert.equal(restored.released,true);
 assert.equal(restored.obstacles,1);
 assert.deepEqual(restored.bs,[['bs',26,38,1.3,'Ceiling'],['ap',26,38,1.3,null],['ap',51,65,2.3,'Hanging']]);
 assert.deepEqual(restored.ris,[[28,39,1.3,37,38]]);
 assert.deepEqual(restored.existing,['5G','Wi-Fi']);
 assert.deepEqual([restored.panels,restored.terminals],[2,1]);
 for(const key of ['x','y','z'])near(restored.pos[key],original[key],.005);
 console.log('GIS historical entity/marker restoration and late GIS → GLB → historical GIS isolation');
 await verifyGisZoneSync(page, sourceRegionId);
 await verifyGisObservationSync(page, sourceSubfieldId);
 console.log('Restored GIS operations:', (await auditInGis(types)).join(', '));
 await page.evaluate(async()=>{
   const c=window.__editScene;
   window.oldHistory=c;
   await c.router.navigate(['/project/new']);
 });
 await page.waitForSelector('app-new-project');
 await page.evaluate(()=>{
   const c=window.ng.getComponent(document.querySelector('app-new-project'));
   c.draft.setProjectMeta({projectName:'Different GIS',fieldMapSource:'gis',networkType:'5G',band:'n78',fieldSize:{length:130,width:65,height:12}});
   c.onCommittedFromPicker({provider:'osm',zoom:17,committedAtISO:new Date().toISOString(),bbox:{south:24.782,west:121.0501,north:24.783,east:121.0518}});
 });
 await waitScene();
 const newProject=await page.evaluate(()=>{
   const c=window.__editScene,old=window.oldHistory;
   return {
     count:['obstacles','existingBs','intelligentPanels','candidateBs','candidateRis','ueList','zones','observes'].reduce((sum,key)=>sum+c.fieldDomainStore.snapshot[key].length,0),
     result:c.resultService.resultMvp(), differentCoordinates:c.coord!==old.coord,
     store:c.fieldDomainStore!==old.fieldDomainStore, actualRows:c.fieldDomainStore.snapshot.obstacles.length+c.fieldDomainStore.snapshot.candidateBs.length
   };
 });
 assert.deepEqual(newProject,{count:0,result:null,differentCoordinates:true,store:true,actualRows:0});
 console.log('History → new GIS reset objects, result, and coordinate anchor for a different map');
 assert.deepEqual(errors,[]);
 } finally {
   await browser.close();
 }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
