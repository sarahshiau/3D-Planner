// Additional cases use the same application bundle and isolated dependencies as probe.cjs.
const assert = require('node:assert/strict');
const { of, Subject, throwError, firstValueFrom } = require('rxjs');
const en = require('../../src/assets/i18n/en.json');
const text = (key, args = {}) => (en[key] ?? key).replace(/{{(\w+)}}/g, (_, k) => String(args[k]));
module.exports = async function remaining({
  f,
  check,
  create,
  restore,
  modal,
  alertService,
  quiet,
  pos,
  requestsFor,
  send,
  confirm,
  tdd,
  apParams,
  fail,
  noop,
  engine,
}) {
  const test = (id, label, exercise) =>
    check(id, label, true, async () => {
      await exercise();
      return true;
    });
  const session = { getSessionInfo: () => 'fixture' };
  const panel = (http) =>
    create(() => new f.IntelligentPanelSettingsModalComponent(new f.FormBuilder(), http, session));
  await test('F07', '協定決定可選天線，名稱誤導時也不得跨協定選取', () => {
    const choices = [
      { antennaID: 14, protocol: '5G', antennaName: 'WiFi Test' },
      { antennaID: 19, protocol: 'Wi-Fi', antennaName: 'Hall' },
    ];
    for (const items of [choices, [...choices].reverse()]) {
      assert.equal(f.selectDefaultAntenna(items, true).antennaID, 19);
      assert.equal(f.selectDefaultAntenna(items, false).antennaID, 14);
      assert.equal(f.selectDefaultAntenna([choices[0]], true), null);
    }
  });
  await test('F24', '切換三個 RIS 型號，反序及延遲的配置回覆不能覆蓋最後選擇', () => {
    const q = [];
    const dialog = panel({
      get: (url) => {
        const r = new Subject();
        q.push({ url, r });
        return r;
      },
    });
    dialog.row = { id: 'panel' };
    for (const id of [31, 42, 53]) dialog.form.patchValue({ risId: id });
    for (const i of [1, 2, 0]) {
      assert.match(q[i].url, new RegExp('/' + [31, 42, 53][i] + '/fixture$'));
      q[i].r.next([{ profileId: 77 + i }]);
      q[i].r.complete();
    }
    const out = [];
    dialog.confirm.subscribe((v) => out.push([v.risId, v.profileId]));
    dialog.onConfirm();
    assert.deepEqual(out, [[53, 79]]);
  });
  await test('F25', '0.5、1、100 的統計值保留百分點及達標判定', () => {
    const snapshot = {
      selectedPlanningMode: 'whole',
      wholeObjectives: { coverage: { enabled: true, ratio: 0.01 } },
    };
    for (const coverage of [0.5, 1, 100]) {
      const output = { fieldStatisticsAnalysis: { avg: { coverage } } };
      const card = f.buildResultPanelVm({ snapshot, output, observations: [], subfields: [] }).groups[0]
        .cards[0];
      assert.equal(card.actualValueText, coverage + '%');
      assert.equal(card.status, coverage >= 1 ? 'passed' : 'failed');
    }
  });
  async function reopenBs(patch) {
    const { field } = await restore({
      bsList: {
        defaultBs: [{ id: 7, position: pos(), params: tdd(), protocol: '5G', antenna: [], ...patch }],
      },
    });
    return [field, field.snapshot.existingBs[0]];
  }
  await test('F36', '0.25 W 還原和再次送出均為 250 mW', async () => {
    const [field, row] = await reopenBs({ txPower: 0.25, powerUnit: 'watt' });
    const v = f.readExistingBsSettingsFromRow(row);
    assert.deepEqual([v.txPower, v.txPowerUnit], [250, 'mW']);
    f.applyExistingBsSettings(field, v);
    const station = f.buildStoreTaskDefaultBsItemFromRow(field.snapshot.existingBs[0], 0);
    assert.deepEqual([station.txPower, station.powerUnit], [250, 'mw']);
  });
  const payloads = (field) =>
    requestsFor({
      risList: f.buildStoreTaskRisListV2(field.snapshot.intelligentPanels, field.snapshot.candidateRis),
    }).map((x) => x.risList);
  const risChange = { risId: 71, profileId: 72, installHorizontalAngle: 90, installVerticalAngle: 15 };
  await test('F43', 'RIS 朝南下傾再逆時針轉 30 度，存檔及運算姿態一致', () => {
    const field = new f.FieldDomainStoreService();
    const row = field.addIntelligentPanel({ x: 3, y: 2, z: 1 });
    f.applySceneRisSettings(field, { ...risChange, rowId: row.id });
    for (const phiDeg of [270, 300]) {
      if (phiDeg === 300) field.updateRadioPose(field.snapshot.intelligentPanels[0], { angle: 60 });
      for (const { defaultRis } of payloads(field))
        assert.deepEqual(defaultRis[0].angle, { phiDeg, thetaDeg: 105 });
    }
  });
  await test('F44', 'RIS 候選點壁掛改吸頂保留型號、配置與角度', () => {
    const field = new f.FieldDomainStoreService();
    const row = field.addCandidateRis({ x: 3, y: 2, z: 1 });
    for (const installation of ['wall', 'ceiling']) {
      f.applySceneRisSettings(field, {
        ...risChange,
        installHorizontalAngle: 0,
        rowId: row.id,
        installation,
      });
      const bodies = payloads(field);
      for (const { candidateRis } of [bodies[0], bodies[2]]) {
        const r = candidateRis[0];
        assert.deepEqual(
          [r.modelId, r.profileId, r.angle],
          [71, 72, { phiDeg: 0, thetaDeg: installation === 'wall' ? 90 : 180 }],
        );
      }
    }
  });
  const ant = (id, candidateId) => ({ id, candidateId, modelId: 77, position: pos(id) });
  const existing = { id: 7, antenna: [ant(1), ant(6, 11)] };
  const added = { id: 2, antenna: [ant(8, 1), ant(9, 5)] };
  const chosen = { plannedBs: [added], defaultBs: [existing] };
  await test('F53', '單一新站多天線和既有站加裝分開呈現', () => {
    assert.deepEqual(
      f.stationInstalls(chosen).map((i) => [f.installTitle(i), i.antennas.map((a) => a.id)]),
      [
        ['建議基站 2', [8, 9]],
        ['基站 7 加裝天線 6', [6]],
      ],
    );
  });
  await test('F60', '僅有加裝及混合規劃時報表標記保留既有站天線和安裝位置', () => {
    for (const plannedBs of [[], [added]]) {
      const points = f.stationInstallPoints({ plannedBs, defaultBs: [existing] });
      const markers = points.map((p, i) => f.readGisResultPoint(p, null, 'BS', i));
      assert.deepEqual(
        markers.filter((t) => t.label.includes('ANT')).map((t) => [t.label, t.x]),
        [['BS7 + ANT6', 6]],
      );
    }
  });
  await test('F66', '新站 2 使用候選點 1、5，兩個位置都標示 BS2', () => {
    const points = f.stationInstallPoints({ plannedBs: [added] });
    assert.deepEqual(
      points.map((p, i) => [p.title, p.candidateId, f.readGisResultPoint(p, null, 'BS', i).label]),
      [
        ['建議基站 2', 1, 'BS2'],
        ['建議基站 2', 5, 'BS2'],
      ],
    );
  });
  await test('F67', '歷史天線 21°、328° 改角度後重開及運算', async () => {
    const [field, row] = await reopenBs({
      antenna: [{ ...ant(4), angle: { thetaDeg: 21, phiDeg: 328, fixed: true } }],
    });
    const editor = new f.SceneAntennaSettings(field);
    const before = editor.read(row, 4).row;
    assert.deepEqual([before.antennaTheta, before.antennaPhi], [21, 328]);
    editor.apply(
      { rowId: row.id, gain: 3, theta: 39, phi: 172, installation: 'ceiling', angleMode: 'custom' },
      4,
    );
    const item = f.buildStoreTaskDefaultBsItemFromRow(field.snapshot.existingBs[0], 0);
    for (const body of requestsFor({ bsList: { defaultBs: [item] } })) {
      const { thetaDeg, phiDeg } = body.bsList.defaultBs[0].antenna[0].angle;
      assert.deepEqual([thetaDeg, phiDeg], [39, 172]);
    }
  });
  await test('F68', '垂直角邊界與超界阻擋，水平角跨整圈正規化', () => {
    const dialog = panel({ get: () => of([{ profileId: 78 }]) });
    const field = new f.FieldDomainStoreService();
    dialog.row = field.addIntelligentPanel({ x: 3, y: 2, z: 1 });
    const angles = [];
    dialog.confirm.subscribe((c) => {
      f.applySceneRisSettings(field, c);
      angles.push(payloads(field)[0].defaultRis[0].angle);
    });
    dialog.form.patchValue({ risId: 77, installHorizontalAngle: -450 });
    for (const theta of [-1, 0, 90, 180, 181]) {
      dialog.form.patchValue({ installVerticalAngle: theta - 90 });
      dialog.onConfirm();
    }
    assert.deepEqual(
      angles,
      [0, 90, 180].map((thetaDeg) => ({ phiDeg: 90, thetaDeg })),
    );
  });
  await test('F77', 'n1 FDD 與 n41 TDD 邊界頻率確認後送出雙向參數', () => {
    for (const [band, isFdd, dl, ul, scs, bandwidth] of [
      ['n1', true, 2110, 1920, 15, 5],
      ['n41', false, 2496, 2496, 30, 100],
    ]) {
      const key = isFdd ? 'fddParam' : 'tddParam';
      const side = (frequency) => ({ frequency, scs, bandwidth, frameRatio: 50, mimo: 1 });
      const saved = confirm({
        band,
        duplex: { isFdd, isTdd: !isFdd, [key]: { dl: side(dl), ul: side(ul) } },
      });
      assert.equal(saved.band, band);
      for (const [direction, hz] of [
        ['dl', dl],
        ['ul', ul],
      ]) {
        const v = saved.duplex[key][direction];
        assert.deepEqual([v.frequency, v.scs, v.bandwidth], [hz, scs, bandwidth]);
      }
    }
  });
  await test('F86', '重開 5 GHz、6 GHz、900 MHz AP，畫面直接確認不改變頻段和通道', () => {
    for (const [band, channel, wifiProtocol, bandwidth] of [
      ['5G', '36', 'Wi-Fi 5', 20],
      ['6G', '5', 'Wi-Fi 6E', 20],
      ['900M', '1', 'HaLow', 1],
    ]) {
      const v = confirm({ ...apParams, band, channel, wifiProtocol, bandwidth }, true);
      assert.deepEqual([v.band, v.channel, v.bandwidth], [band, channel, bandwidth]);
    }
  });
  await test('F87', '複製兩支自訂天線的基站，保存兩組型號與增益', async () => {
    const [field, row] = await reopenBs({
      antenna: [4, 8].map((id) => ({ ...ant(id), modelId: 30 + id, gain: id / 2 })),
    });
    const copy = field.duplicateExistingBs(row, { x: 20, y: 5, z: 1, ownerMeshId: 14 });
    assert.notEqual(row.id, copy.id);
    for (const station of [row, copy])
      assert.deepEqual(
        f.buildStoreTaskDefaultBsItemFromRow(station, 0).antenna.map((a) => [a.modelId, a.gain]),
        [
          [34, 2],
          [38, 4],
        ],
      );
  });

  const file = new File(['abc'], 'sample.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const translate = (key, args = {}) => key.replace(/{{(\w+)}}/g, (_, k) => String(args[k]));
  const httpError = (status, error = {}) => new f.HttpErrorResponse({ status, error });
  function pathloss() {
    const records = [
      { id: 7, name: 'First', distancePowerLoss: 23, floorPenetrationLoss: 9, property: 'customized' },
    ];
    const errors = [],
      success = [],
      requests = [];
    const http = {
      post(url, form) {
        requests.push([url, form.get('id'), form.get('name'), form.get('file').name]);
        const editing = form.has('id');
        if (form.get('name') === 'invalid')
          return throwError(() => httpError(422, { statusCode: editing ? '400_009' : '400_007' }));
        const model = {
          ...records[0],
          id: editing ? 7 : 8,
          name: form.get('name'),
          distancePowerLoss: 30 + requests.length,
        };
        if (editing) records[0] = model;
        else records.push(model);
        return of({ id: model.id });
      },
      get(url) {
        assert.match(url, /getPathLossModel\/fixture$/);
        return of(records);
      },
    };
    const m = modal(f.PathlossModelManageModalComponent, {
      pathlossService: new f.PathLossModelService(http, session),
      auth: session,
      language: { instant: translate },
      alertService: {
        ...alertService,
        success: (s) => success.push(s),
        error: (s) => errors.push(s),
        info: (s) => errors.push(s),
      },
      preset: 'custom',
      customRows: [],
      systemRows: [],
      customPage: 1,
      systemPage: 1,
      pageSizeCustom: 10,
      pageSizeSystem: 10,
    });
    return { m, errors, success, requests };
  }
  await test('F12', '同名及改名換檔以原 ID 更新，400_009 不覆蓋係數', () =>
    quiet(async () => {
      const { m, errors, requests } = pathloss();
      for (const [name, coefficient] of [
        ['First', 31],
        ['New', 32],
        ['invalid', 32],
      ]) {
        await m.onEditConfirm({ id: 7, name, file });
        const [url, ...fields] = requests.at(-1);
        assert.match(url, /calculatePathLossModel\/fixture$/);
        assert.deepEqual(fields, ['7', name, file.name]);
        assert.deepEqual(
          m.customRows.map((v) => [v.id, v.name, v.distancePowerLoss]),
          [[7, name === 'invalid' ? 'New' : name, coefficient]],
        );
      }
      assert.equal(errors.length, 1);
      assert.match(errors[0], /400_009.*距離/);
    }),
  );
  await test('F13', '匯入立即讀回新增 ID 的係數，400_007 清除上傳暫存列', () =>
    quiet(async () => {
      const { m, errors, success, requests } = pathloss();
      const start = performance.now();
      for (const name of ['New', 'invalid'])
        await m.onAddConfirm({ mode: 'import', file, name, sha256sum: 'abc' });
      assert.ok(performance.now() - start < 1800, 'unexpected fixed delay');
      assert.equal(requests[0][1], null);
      assert.deepEqual(
        m.customRows.map((v) => v.id),
        [7, 8],
      );
      assert.match(success[0], /31 log10 d/);
      assert.match(errors[0], /400_007.*20/);
    }),
  );
  await test('F21', '缺少 Web Crypto 時天線換檔及 RIS 新增、編輯仍可取得正確檔案校驗值', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
      const expected = require('node:crypto').createHash('sha256').update('abc').digest('hex');
      assert.equal(
        await modal(f.AntennaEditModalComponent, {}).computeSha256Hex(await file.arrayBuffer()),
        expected,
      );
      assert.equal(await modal(f.RisConfigAddModalComponent, {}).sha256OfFile(file), expected);
      assert.equal(await modal(f.RisConfigEditModalComponent, {}).sha256Hex(file), expected);
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
      else delete globalThis.crypto;
    }
  });
  await test('F31', 'RIS v2 清單、配置查詢、新增及更新沿用整數 id', async () => {
    const calls = [];
    const http = {
      get: (url) => {
        calls.push(url);
        return of(
          url.includes('/getRis/')
            ? [{ id: 73, risName: 'Panel', property: 'customized' }]
            : [{ profileId: 15 }],
        );
      },
      post: (url, data) => {
        calls.push(url);
        return of({ body: JSON.stringify({ id: 73 }) });
      },
      put: (url, data) => {
        calls.push([url, JSON.parse(data).id]);
        return of({ msg: 'OK' });
      },
    };
    const ris = new f.RisService(http, { ...session, state$: of({ sessionId: 'fixture' }) });
    await firstValueFrom(ris.loadRisListFromApi());
    const rows = await firstValueFrom(ris.getRisRows('custom'));
    const created = await firstValueFrom(ris.add({ risName: 'Panel' }));
    await firstValueFrom(ris.addRisProfile(created.risID, { profileName: 'p', file }));
    await firstValueFrom(ris.updateRisOnApi({ id: rows[0].id, risName: 'Updated' }));
    await firstValueFrom(ris.getRisProfilesOnApi(rows[0].id));
    assert.deepEqual(
      calls.map((c) => (Array.isArray(c) ? [c[0].split('/api/')[1], c[1]] : c.split('/api/')[1])),
      [
        'getRis/fixture',
        'addRis/fixture',
        'addRisProfile/73/fixture',
        ['updateRis/fixture', 73],
        'getRisProfiles/73/fixture',
      ],
    );
    const restored = await restore({ risList: { defaultRis: [{ id: 1, position: pos() }] } });
    assert.equal(restored.defaults, 1);
  });
  await test('F32', '非可分離 RIS 格點保留實測值，只有切面時明確辨別近似圖', () => {
    let sample;
    const viewer = modal(f.RisPatternViewer, {
      buildFromGainFn: (fn) => {
        sample = fn;
      },
    });
    const raw = {
      rowElement: 2,
      columnElement: 2,
      patternRaw: { 0: [1, 2], 1: [2, 1] },
      radiationRaw: [
        [0, 2, 3],
        [90, 1, 2],
        [180, 2, 1],
        [270, 3, 2],
      ],
    };
    const grid = {
      azimuthDeg: [0, 90, 180, 270],
      elevationDeg: [0, 45, 90],
      values: [
        [4, 2, 1, 1],
        [3, 9, 4, 1],
        [6, 5, 1, 1],
      ],
    };
    assert.equal(viewer.buildFromRawData({ ...raw, radiationGrid: grid }), 'grid');
    for (const [i, theta] of grid.elevationDeg.entries())
      for (const [j, phi] of grid.azimuthDeg.entries()) assert.equal(sample(theta, phi), grid.values[i][j]);
    assert.equal(viewer.buildFromRawData(raw), 'cuts');
  });
  await test('F35', '本地 Overpass 回傳 504 不轉送場域到外部', async () => {
    const calls = [];
    const map = new f.MapGeneratorService(
      {
        post: (url) => {
          calls.push(url);
          return fail(504);
        },
      },
      {},
    );
    await assert.rejects(map.getOSMData({ south: 24.77, north: 24.78, west: 121.04, east: 121.05 }));
    assert.deepEqual(calls, ['/api/interpreter']);
  });
  await test('F41', '改名保留原 ID，與另存新檔的獨立專案分開', async () => {
    const calls = [];
    const workflow = new f.GisTaskWorkflow(
      {
        postStoreTask: (_, opts) => {
          calls.push(opts);
          return of({ body: JSON.stringify({ taskId: opts.action === 'create' ? 'B' : opts.taskId }) });
        },
      },
      {},
      {},
    );
    workflow.restoreProject('A', 'Before');
    const build = async () => ({ sessionid: 'fixture' });
    const result = await workflow.save('rename', 'After', build);
    assert.equal(result.taskId, 'A');
    assert.equal(workflow.actionFor('After'), 'update');
    const other = await workflow.save('storeAsNew', 'Another', build);
    assert.equal(other.taskId, 'B');
    assert.deepEqual(
      calls.map((c) => [c.action, c.taskId, c.taskName]),
      [
        ['storeAsNew', 'A', 'After'],
        ['create', '', 'Another'],
      ],
    );
  });
  await test('F89', '60 × 20 m 分區與觀測區旋轉 30°，重開及三種請求只套用一次', async () => {
    const vertices = [
      [0, 0],
      [60, 0],
      [60, 20],
      [0, 20],
    ];
    const c = Math.cos(Math.PI / 6),
      s = Math.sin(Math.PI / 6);
    const rotated = vertices.map(([x, y]) => [
      30 + (x - 30) * c - (y - 10) * s,
      10 + (x - 30) * s + (y - 10) * c,
    ]);
    for (const verticesRotated of [false, true]) {
      const shape = {
        id: 0,
        rotateAngle: 30,
        rotateCenter: pos(30, 10),
        verticesRotated,
        vertices: (verticesRotated ? rotated : vertices).map(([x, y]) => pos(x, y)),
      };
      const { field } = await restore({
        field: {
          regionalDivision: [{ regionId: 1, floorId: 1, shape, pathLossModel: { id: -1 } }],
          subfieldList: [{ subfieldId: 2, floorId: 1, shape }],
        },
      });
      const regionalDivision = [
        f.serializeRegionalDivisionForPayload(field.snapshot.regionalDivisions[0], {
          fallbackPathLossModelId: 27,
        }),
      ];
      const subfieldList = [f.serializeSubfieldForPayload(field.snapshot.subfields[0])];
      for (const body of requestsFor({ field: { regionalDivision, subfieldList } })) {
        for (const { shape: out } of [body.field.regionalDivision[0], body.field.subfieldList[0]]) {
          assert.equal(out.verticesRotated, true);
          assert.equal(out.vertices.length, 4);
          out.vertices.forEach(({ xM, yM }, i) =>
            assert.ok(Math.hypot(xM - rotated[i][0], yM - rotated[i][1]) < 0.001),
          );
        }
      }
    }
  });
  await test('F105', '3500 MHz 天線圖名及水平 0°、90° 增益與匯入資料相符', () => {
    const m = modal(f.AntennaPatternModalComponent, {});
    const sheet = m.buildPatternSheetFromApi({
      rawData: [
        {
          frequency: 3500,
          portGain: 7,
          pattern: [
            [0, 0, 0],
            [90, -4, -2],
            [180, -10, -15],
            [270, -8, -5],
          ],
        },
      ],
    });
    const model = new f.AntennaPatternModelService().createModel(sheet);
    assert.deepEqual([sheet.meta.frequencyMHz, model.getGain(0, 0), model.getGain(0, 90)], [3500, 7, 3]);
    assert.match(m.patternTitle, /3D.*天線場型圖/);
    assert.doesNotMatch(m.patternTitle, /留空/);
  });
  await test('F106', 'RIS 應為 2 × 3，匯入 3 × 3 或 2 × 4 指出錯誤維度及預期和實際數字', async () => {
    for (const [rows, cols, reason] of [
      [3, 3, /列.*2.*3/],
      [2, 4, /欄.*3.*4/],
    ]) {
      const errors = [];
      const m = new f.RisAddModalComponent(
        { ...alertService, error: (v) => errors.push(v) },
        { parse: async () => ({ rowElement: rows, columnElement: cols }) },
      );
      Object.assign(m.draft, { elemCountX: 3, elemCountY: 2 });
      await m.onFileSelected({ target: { files: [file] } });
      assert.match(errors[0], reason);
      assert.ok(!m.selectedFile);
    }
  });
  await test('F107', '材質、RIS 配置、天線、衰減模型刪除被引用時皆提示且保留資料', () =>
    quiet(async () => {
      const conflict = () => throwError(() => httpError(409, { statusCode: '409_001' }));
      const row = { name: 'In use', id: 7, profileID: 11 };
      const results = [];
      for (const [Type, dependencies] of [
        [f.MaterialManageModalComponent, { materialService: { deleteMaterial: conflict } }],
        [
          f.RisConfigManageModalComponent,
          { risID: 7, isCustom: true, risService: { deleteRisProfileOnApi: conflict } },
        ],
        [f.AntennaManageModalComponent, { antennaService: { deleteAntenna: conflict } }],
        [
          f.PathlossModelManageModalComponent,
          { pathlossService: new f.PathLossModelService({ delete: conflict }, session) },
        ],
      ]) {
        const errors = [];
        const m = modal(Type, {
          ...dependencies,
          preset: 'custom',
          customRows: [row],
          rows: [row],
          alertService: { ...alertService, error: (v) => errors.push(v) },
        });
        await m.onDelete(row);
        await new Promise(setImmediate);
        results.push(errors.length === 1 && /使用|引用/.test(errors[0]));
        assert.deepEqual(m.customRows, [row]);
        assert.deepEqual(m.rows, [row]);
      }
      assert.deepEqual(results, [true, true, true, true]);
    }),
  );

  await test('F48', '同一 AP 的外殼與天線網格懸停均為 AP，基站和天線仍能區分', () => {
    for (const localize of [translate, text])
      for (const protocol of ['Wi-Fi', '5G']) {
        const station = { id: 'radio', seq: 7, protocol, txPower: 23, x: 1, y: 2, z: 3 };
        const state = { field: { existingBs: [station] }, origin: { x: 0, z: 0 }, input: {}, protocol };
        let tip;
        const hover = new f.GisHeatmapHover(
          {},
          () => state,
          noop,
          (t) => (tip = t),
          localize,
        );
        for (const kind of ['bs', 'antenna']) {
          const owner = { metadata: { fieldRowId: 'radio' }, position: { x: 1, y: 3, z: 2 } };
          hover.buildObjectHeatmapTooltip(state, { owner, pickedMesh: owner, kind }, { x: 10, y: 10 });
          if (protocol === 'Wi-Fi') {
            assert.match(tip.objectName, /AP/);
            assert.equal(tip.radioCoordinates[0].label, localize('AP 位置'));
          } else assert.equal(tip.objectName, localize(kind === 'bs' ? '基站' : '天線'));
        }
      }
  });
  function preview(networkType) {
    const field = new f.FieldDomainStoreService();
    field.addExistingBs({ protocol: '5G', x: 5, y: 4, z: 3 }, 2);
    field.addCandidateBs({ x: 8, y: 9, z: 3 });
    return f.buildGlbPreviewResult(
      field.snapshot,
      { networkType, fieldMapSource: 'glb', length: 20, width: 20, height: 5 },
      1.5,
    );
  }
  await test('F62', 'GLB 保留跳號的基站 2 和候選位置 1', () => {
    const result = preview('5G');
    assert.equal(result.existingComponents.bs[0].name, '基站 2');
    assert.deepEqual(
      result.analysis.bsPerformance.map((b) => b.bsId),
      ['BS-2', 'Candidate-1'],
    );
  });
  await test('F64', '三種 GLB 專案保留原網路、裝置數與預覽狀態，無模擬分析', () => {
    for (const networkType of ['5G', 'WiFi', '5G+WiFi']) {
      const r = preview(networkType);
      assert.deepEqual(
        [r.bsSubmission.networkType, r.bsSubmission.existingCount, r.bsSubmission.installableCount],
        [networkType, 1, 1],
      );
      assert.equal(r.meta.previewOnly, true);
      assert.equal(
        r.analysis.charts.some((c) => c.id === 'modulation_hist'),
        false,
      );
    }
  });
  await test('F71', '英文建議標牌、候選位置不足及缺天線的提示', () => {
    assert.equal(f.installTitle(f.stationInstalls(chosen)[0], text), 'Recommended base station 2');
    const field = { networkType: '5G', existingBs: [], candidateBs: [{}], candidateRis: [] };
    const algorithm = {
      evaluationFunc: { field: { coverage: { activate: true } } },
      bs: { plannedCount: 2 },
      ris: { plannedCount: 0 },
    };
    for (const [n, pattern] of [
      [2, /candidate.*1/i],
      [1, /antenna/i],
    ]) {
      algorithm.bs.plannedCount = n;
      assert.throws(
        () => f.validatePlanning({ tddConfig: { spreadFactor: 1 } }, field, algorithm),
        (e) => pattern.test(f.planningMessage(e.message, text)),
      );
    }
    assert.equal(
      f.planningMessage('規劃候選基站前，請在基站參數中選擇天線型號', translate),
      '規劃候選基站前，請在基站參數中選擇天線型號',
    );
  });
  await test('F75', '中英文 5G、Wi-Fi 和混合報表章節、設備資訊及分布圖圖例', async () => {
    for (const protocols of [['5G'], ['Wi-Fi'], ['5G', 'Wi-Fi']]) {
      const snapshot = {
        isSimulation: true,
        setting: { summary: [], bsApItems: [], pathLossEntries: [] },
        protocols: protocols.map((protocol) => ({
          protocol,
          existingBsCards: [],
          plannedBsCards: [],
          existingRisCards: [],
          plannedRisCards: [],
          fieldCards: [],
          bsCards: [],
          ueCards: [],
          statsFigures: [],
          observeCards: [],
        })),
      };
      const input = {
        snapshot,
        generatedAt: new Date(),
        projectName: '測試 A',
        heatmapSets: [],
        fieldObjects: { ueRows: [], obstacleRows: [] },
      };
      const doc = await f.buildReportDocument(input, {}, undefined, text);
      assert.match(doc.title, /report/i);
      assert.ok(doc.coverRows.some((r) => r.value === '測試 A'));
      const titles = doc.chapters.flatMap((c) => [c.title, ...c.sections.map((s) => s.title)]).join(' ');
      assert.doesNotMatch(titles, /[\u4e00-\u9fff]/);
      if (protocols.includes('Wi-Fi')) assert.match(titles, /AP analysis/i);
      if (protocols.includes('5G')) assert.match(titles, /base station analysis/i);
      assert.match((await f.buildReportDocument(input, {})).title, /報告/);
    }
    const marker = [{ x: 1, y: 1, label: 'BS7' }];
    const layer = {
      z: [[7]],
      colorbarTitle: '覆蓋來源',
      discreteTicks: { values: [0, 7], labels: ['無訊號', '基站 7'] },
    };
    const fig = f.buildHeatmapReportFigure(
      layer,
      { obstacles: [], existingBs: marker, suggestedBs: marker, ue: marker, ris: marker, bsLabel: '基站' },
      2,
      2,
      text,
    );
    assert.doesNotMatch(
      JSON.stringify([fig.data.map((x) => x.name), fig.data[0].colorbar]),
      /[\u4e00-\u9fff]/,
    );
  });
  await test('F76', '既有及建議 RIS 顯示方位角 270°、天頂角 105° 及角度基準', () => {
    for (const kind of ['default', 'candidate']) {
      const row = { id: 5, angle: { phiDeg: 270, thetaDeg: 105 }, insHorizontal: 90, insVertical: 15 };
      const card = f.buildRisObjectRowVm(row, kind, 1, 'site', null);
      assert.ok(card.items.some((v) => /方位.*東/.test(v.label) && v.value === '270°'));
      assert.ok(card.items.some((v) => /天頂.*上/.test(v.label) && v.value === '105°'));
    }
  });
  await test('F110', '終端速率雙向上下限比較及達標率不得標成僅上限', () => {
    const throughput = {
      activate: true,
      ratio: [
        { DLValue: 17.5, countRatio: 0.7, compliance: 'moreThan' },
        { ULValue: 9, countRatio: 0.7, compliance: 'lessThan' },
      ],
    };
    const output = {
      evaluationResult: { ue: { throughput: { ratio: [{ dlThroughput: 0.8, ulThroughput: 0.625 }] } } },
    };
    const group = f.buildResultPanelVm({
      evaluationFunc: { ue: { throughput } },
      output,
      observations: [],
      subfields: [],
    }).groups[0];
    assert.match(group.cards[0].targetText, /DL >= 17.5 Mbps/);
    assert.match(group.cards[1].targetText, /UL <= 9 Mbps/);
    assert.deepEqual(
      group.cards.map((c) => [c.status, c.actualValueText]),
      [
        ['passed', '80%'],
        ['failed', '62.5%'],
      ],
    );
    assert.doesNotMatch(group.title, /上限|下限/);
  });
  await test('F115', '空物件、全空切面及含有效零值的切面分開處理', () => {
    const select = (raw, sliceHeight) => {
      const data = new f.ResultHeatmapData({ protocol: '5G', engine: 'pathLoss', sliceHeight });
      return data.extractBackendHeatmapMatrix(
        raw,
        { input: { zValue: '[1,2]', map: { length: 2, width: 2, resolution: 1 } } },
        false,
      );
    };
    const cells = [
      [
        [null, 0],
        [null, 3],
      ],
      [
        [null, 1],
        [null, null],
      ],
    ];
    assert.equal(select({}, 1), null);
    assert.equal(select(cells, 1), null);
    assert.deepEqual(select(cells, 2).z, [
      [0, 1],
      [3, null],
    ]);
  });
};
