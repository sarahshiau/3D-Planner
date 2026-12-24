const assert = require('node:assert/strict');
const test = require('node:test');
const { of, Subject } = require('rxjs');
const { buildSync } = require('esbuild');

// Exercise the planner through the same components and payload builders as the GIS editor.
const code = buildSync({
  stdin: {
    contents: `import '@angular/compiler';
      export { Injector, runInInjectionContext } from '@angular/core';
      export { FormBuilder } from '@angular/forms';
      export { TranslationService } from './src/app/services/translation.service';
      export { FieldDomainStoreService } from './src/app/services/field-domain-store.service';
      export * from './src/app/utils/radio-band-options.util';
      export * from './src/app/utils/resource-catalog.util';
      export * from './src/app/models/existing-bs-defaults.helper';
      export * from './src/app/models/existing-bs-settings.helper';
      export * from './src/app/builders/bs-legacy-serializer';
      export * from './src/app/builders/store-task-v2.serializer';
      export * from './src/app/builders/planning-algorithm';
      export * from './src/app/builders/planning-history';
      export * from './src/app/features/planner/field/device-settings';
      export { AntennaSettingsModalComponent } from './src/app/components/modals/antenna-settings-modal/antenna-settings-modal.component';
      export { ZonePathlossSettingsModalComponent } from './src/app/components/modals/zone-pathloss-settings-modal/zone-pathloss-settings-modal.component';
      export { ExistingBsSettingsModalComponent } from './src/app/components/modals/existing-bs-settings-modal/existing-bs-settings-modal.component';
      export * from './src/app/components/modals/intelligent-panel-settings-modal/intelligent-panel-settings-modal.component';
      export * from './src/app/builders/ris-serializer.builder';
      export * from './src/app/services/gis-task-workflow.service';
      export * from './src/app/features/planner/project/gis-project-history';
      export * from './src/app/features/planner/project/gis-project-open';
      export * from './src/app/features/planner/result/result-panel.builder';
      export * from './src/app/features/planner/result/station-installs';
      export * from './src/app/features/planner/result/gis-result-point';
      export { exportGisProjectReport } from './src/app/features/planner/result/gis-report-data';
      export { buildReportDocument } from './src/app/features/planner/result/report/report-document.builder';
      export * from './src/app/features/planner/result/planning-goal-metrics';
      export * from './src/app/features/planner/result/subfield-result.extractor';
      export * from './src/app/features/planner/result/result-sidebar-cards';
      export * from './src/app/features/planner/result/result-panel-data';
      export * from './src/app/features/planner/result/result-panel-data-source';
      export * from './src/app/features/planner/scene/gis-history-scene';
      export * from './src/app/utils/api-coordinate.util';
      export * from './src/app/features/planner/project/gis-project-settings';
      export * from './src/app/features/planner/panels/edit-task-panel/edit-task-panel.component';
    `,
    resolveDir: process.cwd(),
  },
  tsconfigRaw: { compilerOptions: { experimentalDecorators: true, baseUrl: '.' } },
  external: ['rxjs', 'rxjs/operators'],
  target: 'es2022',
  platform: 'node',
  format: 'cjs',
  bundle: true,
  write: false,
}).outputFiles[0].text;
const bundled = { exports: {} };
new Function('module', 'exports', 'require', code)(bundled, bundled.exports, require);
const f = bundled.exports;
const injector = f.Injector.create({
  providers: [{ provide: f.TranslationService, useValue: { instant: (key) => key } }],
});
const create = (fn) => f.runInInjectionContext(injector, fn);

function confirmRadio(field, row, wifiBand, catalog) {
  const dialog = create(() => new f.ExistingBsSettingsModalComponent(new f.FormBuilder(), { getAntennas: () => of(catalog) }));
  Object.assign(dialog, { visible: true, row, wifiBand });
  dialog.ngOnChanges({ row: {}, visible: {}, wifiBand: {} });
  let confirmed = false;
  dialog.confirm.subscribe(change => { f.applyExistingBsSettings(field, change); confirmed = true; });
  dialog.onConfirm();
  assert.ok(confirmed, 'valid restored device can be confirmed without edits');
  return field.snapshot.existingBs.find(item => item.id === row.id);
}

test('F87 confirming a custom station or copying it preserves all antenna models, gains and relative locations', () => {
  const antennas = [201, 202].map((modelId, i) => ({
    modelId, id: i + 1, gain: 8 + i, position: { coordinate: [5 + i, 6, 4], installation: 'Customized' },
  }));
  const catalog = [{ id: 1, name: 'Default', network: '5G', property: 'default' },
    { id: 201, name: 'Saved', network: '5G', property: 'customized' }];
  const field = new f.FieldDomainStoreService();
  const row = field.addExistingBs({ protocol: '5G', x: 5, y: 6, z: 3, restoredAntennas: antennas,
    ...f.mapBsParamsToExistingBsRow({ band: 'n78' }, { antenna: antennas }) });
  const saved = confirmRadio(field, row, '', catalog);
  assert.deepEqual(saved.restoredAntennas, antennas);
  assert.equal(saved.antennaMode, 'custom');
  const clone = field.duplicateExistingBs(saved, { x: 12, y: 5, z: 5, ownerMeshId: 9 });
  const stored = f.buildStoreTaskDefaultBsItemFromRow(clone, 1);
  assert.deepEqual(stored.antenna.map(a => [a.modelId, a.gain, a.position.coordinate]),
    [[201, 8, [12, 5, 6]], [202, 9, [13, 5, 6]]]);
  assert.deepEqual(saved.restoredAntennas[0].position.coordinate, [5, 6, 4]);
  assert.notEqual(clone.id, saved.id);
});

test('F86 a reopened Wi-Fi AP keeps its own band and channel even in a mixed-band project', () => {
  const gpsBounds = { latitudeMin: 24.77, latitudeMax: 24.78, longitudeMin: 121.04, longitudeMax: 121.05 };
  for (const [band, ui, channel, wifiProtocol, bandwidth] of [
    ['5G', '5GHz', 36, 'Wi-Fi 5', 20], ['6G', '6GHz', 5, 'Wi-Fi 6E', 20],
    ['900M', '900MHz', 1, 'HaLow', 1], ['2.4G', '2.4GHz', 6, 'Wi-Fi 4', 20],
  ]) {
    const ap = { id: 1, params: { band, channel, wifiProtocol, bandwidth } };
    const input = { map: { protocol: 'Wi-Fi', gpsBounds }, apList: { defaultAp: [ap] } };
    const project = new f.GisProjectSettings();
    const { meta, committed } = f.readGisHistoryListLaunch({ input }, { taskId: 'ap', taskName: 'WiFi' });
    project.initialize(meta, committed.bbox);
    assert.equal(project.field.wifiBand, ui);
    const field = new f.FieldDomainStoreService();
    const row = field.addExistingBs({ protocol: 'Wi-Fi', x: 1, y: 2, z: 3, restoredAp: ap,
      ...f.mapApParamsToExistingBsRow(ap.params, ap) });
    const wifiBand = ui === '2.4GHz' ? '5GHz' : '2.4GHz';
    const updated = confirmRadio(field, row, wifiBand, [{ id: 2, name: 'AP', network: 'Wi-Fi', property: 'default' }]);
    const { params } = f.buildStoreTaskDefaultApItemFromRow(updated, 0, { wifiBand });
    assert.deepEqual([params.band, params.channel, params.bandwidth], [band, String(channel), bandwidth]);
  }
});

test('F01 the AP dialog clears invalid channels, retains valid ones and requires a choice', () => {
  const dialog = create(() => new f.ExistingBsSettingsModalComponent(new f.FormBuilder(), {
    getAntennas: () => of([{ id: 2, name: 'AP', network: 'Wi-Fi', property: 'default' }]),
  }));
  const row = { id: '1', ...f.getWifiExistingBsFieldDefaults(null, '2.4GHz') };
  Object.assign(dialog, { visible: true, row, wifiBand: '5GHz' });
  dialog.ngOnChanges({ visible: {}, row: {} });
  const selected = [];
  dialog.confirm.subscribe(payload => selected.push(payload.wifiChannel));
  const { wifiProtocol, wifiBandwidth, wifiChannel } = dialog.form.controls;
  assert.equal(wifiChannel.value, '6');
  wifiBandwidth.setValue(40);
  assert.equal(wifiChannel.value, '');
  assert.ok(wifiChannel.invalid);
  const keys = dialog.wifiChannelOptions.map(o => o.value);
  assert.deepEqual(keys.slice(0, 2), ['1+5', '5+1']);
  assert.ok(!keys.includes('1+4') && !keys.includes('6'));
  dialog.onConfirm();
  wifiChannel.setValue('1+4');
  dialog.onConfirm();
  wifiChannel.setValue('5+1');
  wifiProtocol.setValue('Wi-Fi 7');
  dialog.onConfirm();
  wifiChannel.setValue('Auto-channel');
  wifiBandwidth.setValue(20);
  dialog.onConfirm();
  assert.deepEqual(selected, ['5+1', 'Auto-channel']);
});

test('F01 every supported Wi-Fi band, width and channel round-trips as a string', () => {
  const matrix = [
    ['2.4G', ['Wi-Fi 4', 'Wi-Fi 6', 'Wi-Fi 6E', 'Wi-Fi 7'], [[20, 14], [40, 19]]],
    ['5G', ['Wi-Fi 4', 'Wi-Fi 5', 'Wi-Fi 6', 'Wi-Fi 6E', 'Wi-Fi 7'], [[20, 32], [40, 15], [80, 8], [160, 4]]],
    ['6G', ['Wi-Fi 6E', 'Wi-Fi 7'], [[20, 61], [40, 30], [80, 15], [160, 8], [320, 7]]],
    ['900M', ['HaLow'], [[1, 27], [2, 14], [4, 7]]],
  ];
  for (const [band, protocols, widths] of matrix) {
    assert.deepEqual(f.getWifiProtocolsForBand(band).map(o => o.value), protocols);
    const defaults = f.resolveWifiRadioDefaults(band);
    assert.ok(protocols.includes(defaults.wifiProtocol));
    for (const wifiProtocol of protocols) for (const [bandwidth, count] of widths) {
      const opts = f.getWifiBandFormOptions(band, wifiProtocol, bandwidth);
      assert.deepEqual(opts.bandwidths.map(o => o.value), widths.map(([width]) => width));
      assert.equal(opts.channels.length, count);
      assert.ok(opts.channels.some(o => o.value === 'Auto-channel'));
      for (const { value: channel } of opts.channels) {
        assert.equal(typeof channel, 'string');
        const params = { band, wifiProtocol, bandwidth, channel };
        const row = { protocol: 'Wi-Fi', ...f.mapApParamsToExistingBsRow(params) };
        const settings = f.readExistingBsSettingsFromRow(row);
        const patched = f.buildExistingBsSettingsPatch(settings, row);
        const saved = f.buildStoreTaskDefaultApItemFromRow({ ...row, ...patched }, 0, { wifiBand: '5GHz' }).params;
        assert.deepEqual([saved.band, saved.wifiProtocol, saved.bandwidth, saved.channel],
          [band, wifiProtocol, bandwidth, channel]);
        assert.ok(!('frequency' in saved));
        assert.equal(patched.antennaRuntime.selectedFrequency, row.centerFrequency);
      }
    }
  }
  for (const channel of ['1+5', '5+1']) {
    const restored = f.mapApParamsToExistingBsRow({ band: '2.4G', bandwidth: 40, channel, frequency: 5180 });
    assert.equal(restored.centerFrequency, 2422);
    assert.equal(restored.wifiChannel, channel);
  }
});

test('F01 auto selection survives result storage without changing the measured channel or other APs', () => {
  const params = { band: '2.4G', wifiProtocol: 'Wi-Fi 6', bandwidth: 40, channel: '1+5' };
  const ap = (id, overrides) => ({ id, params: { ...params, ...overrides } });
  const input = { apList: { defaultAp: [
    ap(7), ap(8), ap(9), ap(10), ap(11), ap(12), ap(13), ap(14, { channel: 'Auto-channel' }),
  ] } };
  const output = [
    ap(8, { isAutoChannel: false }), ap(7, { isAutoChannel: true }),
    ap(9, { isAutoChannel: true, bandwidth: 20 }), ap(10, { isAutoChannel: true, channel: '5+1' }),
    ap(11, { isAutoChannel: true, band: '5G' }), ap(12, { isAutoChannel: 'true' }),
  ];
  const read = f.readGisHistoryEntities(input, output).defaultAp;
  assert.deepEqual(read.map(a => a.params.channel), ['Auto-channel', ...Array(6).fill('1+5'), 'Auto-channel']);
  assert.equal(input.apList.defaultAp[0].params.channel, '1+5');
  assert.equal(output[1].params.channel, '1+5');
  assert.equal(f.readGisHistoryEntities(input).defaultAp[0].params.channel, '1+5');
  const legacy = f.buildStoreTaskV2Payload({ apList: { defaultAp: [
    ap(1, { bandwidth: 20, channel: 6 }), ap(2, { frequency: 2422, isAutoChannel: true }),
  ] } }).apList.defaultAp;
  assert.equal(legacy[0].params.channel, '6');
  assert.deepEqual(legacy[1].params, { ...params, channel: 'Auto-channel' });
  const fromFrequency = f.mapApParamsToExistingBsRow({ frequency: 5210, band: '5G', bandwidth: 80 });
  assert.equal(fromFrequency.wifiChannel, '42');
  const ambiguous = f.mapApParamsToExistingBsRow({ frequency: 2422, band: '2.4G', bandwidth: 40 });
  assert.equal(ambiguous.wifiChannel, '');
  assert.equal(f.mapApParamsToExistingBsRow({ ...params, isAutoChannel: true }).wifiChannel, 'Auto-channel');
});

test('F01 invalid historical Wi-Fi combinations are caught before compute', () => {
  for (const [band, wifiProtocol, bandwidth, channel] of [
    ['900M', 'HaLow', 2, '36'], ['2.4G', 'Wi-Fi 6', 40, '1+4'], ['5G', 'Wi-Fi 5', 80, '36'],
    ['6G', 'Wi-Fi 5', 20, '5'], ['2.4G', 'Wi-Fi 7', 80, '6'],
  ]) {
    const apList = { defaultAp: [{ id: 17, params: { band, wifiProtocol, bandwidth, channel } }] };
    for (const planning of [true, false]) {
      assert.throws(() => f.validateTaskComputeInput({ mapProtocol: 'Wi-Fi', apList }, planning), /AP 17/);
    }
  }
});

test('F02/F77 existing NR bands offer valid bandwidths for the selected spacing and valid defaults', () => {
  const bands = {
    n1: [25, 2110, 2170],
    n41: [38, 2496, 2690],
    n78: [31, 3300, 3800],
    n79: [25, 4400, 5000],
    n257: [7, 26500, 29500],
    n258: [7, 24250, 27500],
  };
  for (const [band, [count, min, max]] of Object.entries(bands)) {
    assert.equal(f.normalizeFiveGFieldBand(band), band);
    const radio = f.resolveFiveGRadioDefaults(band);
    assert.ok(radio.frequency >= min && radio.frequency <= max, band);
    const scs = f.getNrBandFormOptions(band).subcarrierSpacings;
    assert.equal(
      scs.reduce((n, x) => n + f.getNrBandFormOptions(band, x.value).bandwidths.length, 0),
      count,
    );
  }
  assert.deepEqual(
    f.getNrBandFormOptions('n79', 15).bandwidths.map((o) => o.value),
    [10, 20, 30, 40, 50],
  );
});

test('F03/F36 FDD downlink and uplink edits survive confirmation with equivalent watt power', () => {
  const field = new f.FieldDomainStoreService();
  const params = {
    band: 'n1',
    duplex: {
      isFdd: true,
      isTdd: false,
      fddParam: {
        dl: { frequency: 2110, scs: 15, bandwidth: 5 },
        ul: { frequency: 1980, scs: 30, bandwidth: 10 },
      },
    },
  };
  const row = field.addExistingBs({
    objectName: 'bs',
    protocol: '5G',
    x: 3,
    y: 2,
    z: 1,
    ...f.mapBsParamsToExistingBsRow(params, { txPower: 0.25, powerUnit: 'watt' }),
  });
  const v = f.readExistingBsSettingsFromRow(row);
  assert.deepEqual(
    [v.centerFrequency, v.ulFrequency, v.ulBandwidth, v.txPower, v.txPowerUnit],
    [2110, 1980, 10, 250, 'mW'],
  );
  f.applyExistingBsSettings(field, { ...v, centerFrequency: 2145, ulFrequency: 1955, ulBandwidth: 20 });
  const out = f.buildStoreTaskDefaultBsItemFromRow(field.snapshot.existingBs[0], 0);
  const { dl, ul } = out.params.duplex.fddParam;
  assert.deepEqual([dl.frequency, dl.scs, ul.frequency, ul.bandwidth, ul.scs], [2145, 15, 1955, 20, 30]);
  assert.deepEqual([out.txPower, out.powerUnit], [250, 'mw']);
  const ap = f.mapApParamsToExistingBsRow({ channel: '36' }, { txPower: 1, powerUnit: 'W' });
  assert.deepEqual([ap.txPower, ap.radioConfig.powerUnit], [1000, 'mw']);
});

test('F07 antenna protocol takes precedence over the name and never falls back to an incompatible antenna', () => {
  const ap = { antennaID: 1, protocol: 'Wi-Fi', antennaName: 'OfficeAP' };
  const bs = { antennaID: 2, protocol: '5G', antennaName: 'WifiLab' };
  assert.equal(f.selectDefaultAntenna([ap, bs], false), bs);
  assert.equal(f.selectDefaultAntenna([ap, bs], true), ap);
  assert.equal(f.selectDefaultAntenna([ap], false), null);
  assert.equal(f.matchesAntennaNetworkKind('Wi-Fi legacy', true), true);
});

test('F02 radio validation checks both FDD directions and uses frequency range for planning', () => {
  const panel = create(
    () => new f.EditTaskPanelComponent({}, {}, new f.FieldDomainStoreService(), { onDestroy() {} }),
  );
  panel.fddConfig.ulCenterFreqMHz = 28000;
  panel.fddConfig.dlCenterFreqMHz = 3600;
  panel.onDuplexModeChange('FDD');
  assert.deepEqual(panel.ulScsKHzOptions, [60, 120, 480, 960]);
  assert.deepEqual(panel.dlScsKHzOptions, [15, 30, 60]);
  assert.equal(panel.fddConfig.ulScsKHz, 60);
  panel.fddConfig.ulScsKHz = 960;
  panel.refreshCarrier('ul');
  assert.deepEqual(panel.ulBandwidthMHzOptionsFiltered, [400, 800, 1600, 2000]);
  assert.equal(panel.fddConfig.ulBandwidthMHz, 400);
  const dl = { frequency: 2140, scs: 15, bandwidth: 5 };
  const ul = { frequency: 1950, scs: 30, bandwidth: 10 };
  const params = { band: 'n1', duplex: { isFdd: true, isTdd: false, fddParam: { dl, ul } } };
  const setting = {
    duplex: {
      isFdd: true,
      isTdd: false,
      fddParam: { dl, ul: { frequency: 28000, scs: 30, bandwidth: 100 } },
    },
  };
  const payload = { bsList: { defaultBs: [{ id: 1, params }] }, algorithm: { bs: { setting } } };
  assert.throws(() => f.validateNrCarriers(payload, true), /上行/);
  setting.duplex.fddParam.ul.scs = 120;
  assert.doesNotThrow(() => f.validateNrCarriers(payload, true));
  ul.frequency = 2140;
  assert.throws(() => f.validateNrCarriers(payload, false), /1920/);
});

test('F42/F67 GIS antenna edits survive save and reopen without changing the other antennas', () => {
  const field = new f.FieldDomainStoreService();
  const original = [4, 8].map((id) => ({
    id,
    modelId: 100 + id,
    position: { coordinate: [id, 2, 3] },
    angle: { thetaDeg: 9, phiDeg: -20, fixed: true },
    gain: 1,
    installation: 'Hanging',
  }));
  const row = field.addExistingBs({
    objectName: 'bs',
    protocol: '5G',
    x: 1,
    y: 2,
    z: 3,
    restoredAntennas: original,
  });
  const editor = new f.SceneAntennaSettings(field);
  assert.equal(editor.reserveNumber(row.id), 9);
  assert.equal(editor.read(row, 8).row.antennaPhi, -20);
  const change = {
    rowId: row.id,
    gain: 12,
    theta: 21,
    phi: 328,
    installation: 'ceiling',
    angleMode: 'custom',
  };
  editor.apply(change, 9);
  editor.apply({ ...change, gain: 15, phi: 90 }, 8);
  const item = f.buildStoreTaskDefaultBsItemFromRow(field.snapshot.existingBs[0], 0);
  const out = f.buildStoreTaskV2Payload({ bsList: { defaultBs: [item] } }).bsList.defaultBs[0].antenna;
  assert.deepEqual(
    out.map((a) => [a.id, a.modelId, a.gain, a.angle.phiDeg]),
    [
      [4, 104, 1, -20],
      [8, 108, 15, 90],
      [9, 104, 12, 328],
    ],
  );
  assert.equal(out[2].angle.fixed, true);
  assert.equal(out[2].installation, 'Ceiling');
  assert.equal(new f.SceneAntennaSettings(field).read(field.snapshot.existingBs[0], 9).row.antennaTheta, 21);
});

test('F24/F68 only the latest RIS profile and an in-range vertical angle can be confirmed', () => {
  const q = [];
  const http = {
    get() {
      const response = new Subject();
      q.push(response);
      return response;
    },
  };
  const m = create(
    () =>
      new f.IntelligentPanelSettingsModalComponent(new f.FormBuilder(), http, {
        getSessionInfo: () => 'mock',
      }),
  );
  m.row = { id: 'ris' };
  const changes = [];
  m.confirm.subscribe((value) => changes.push(value));
  m.form.patchValue({ risId: 1 });
  m.form.patchValue({ risId: 2 });
  q[1].next([{ profileId: 202 }]);
  q[0].next([{ profileId: 101 }]);
  assert.deepEqual(
    m.profileOptions.map((o) => o.value),
    [202],
  );
  for (const vertical of [-91, 91, -90, 90]) {
    m.form.patchValue({ installVerticalAngle: vertical });
    m.onConfirm();
  }
  assert.deepEqual(
    changes.map((v) => [v.profileId, v.installVerticalAngle]),
    [
      [202, -90],
      [202, 90],
    ],
  );
  m.form.patchValue({ profileId: 101 });
  m.onConfirm();
  assert.equal(changes.length, 2);

  m.form.patchValue({ risId: 1 });
  m.form.patchValue({ risId: 2 });
  q[2].next([{ profileId: 101 }]);
  m.onConfirm();
  assert.equal(changes.length, 2);
  assert.deepEqual(m.profileOptions, []);
  q[3].next([{ profileId: 202 }]);
  m.onConfirm();
  assert.deepEqual([changes[2].risId, changes[2].profileId], [2, 202]);
});

test('F43/F44 RIS rotation, mounting and custom angles round-trip into the compute payload', () => {
  const field = new f.FieldDomainStoreService();
  const pos = { x: 2, y: 1, z: 3 };
  const candidate = field.addCandidateRis(pos);
  const panel = field.addIntelligentPanel(pos);
  const read = () =>
    f.buildStoreTaskV2Payload({
      risList: f.buildStoreTaskRisListV2(field.snapshot.intelligentPanels, field.snapshot.candidateRis),
    }).risList;
  const change = { risId: 3, profileId: 4, installHorizontalAngle: 90, installVerticalAngle: 15 };
  f.applySceneRisSettings(field, { ...change, rowId: panel.id });
  assert.equal(field.snapshot.intelligentPanels[0].angle, 90);
  field.updateRadioPose(field.snapshot.intelligentPanels[0], { angle: 65 });
  for (const [installation, theta] of [
    ['wall', 90],
    ['ceiling', 180],
    ['custom', 105],
  ]) {
    f.applySceneRisSettings(field, { ...change, rowId: candidate.id, installation });
    const out = read();
    assert.deepEqual(out.defaultRis[0].angle, { phiDeg: 295, thetaDeg: 105 });
    assert.equal(out.candidateRis[0].angle.thetaDeg, theta);
    assert.equal(f.readRisInstallationAngles(out.candidateRis[0]).insVertical, theta - 90);
  }
  field.updateIntelligentPanel(panel.id, { insVertical: -91 });
  assert.throws(read, /垂直角/);
});

test('F41 Save As creates a separate task and can reopen both A and B', async () => {
  const tasks = new Map([['A', { name: 'Original', result: true }]]);
  const api = {
    postStoreTask(_, options) {
      const { action, taskId, taskName } = options;
      assert.equal(action, 'create');
      assert.equal(taskId, '');
      tasks.set('B', { name: taskName, result: false });
      return of({ body: JSON.stringify({ taskId: 'B' }) });
    },
  };
  const workflow = new f.GisTaskWorkflow(api, {}, {});
  workflow.restoreProject('A', 'Original');
  const save = (name) => workflow.save(workflow.actionFor(name), name, async () => ({ sessionid: 's' }));
  await save('Renamed');
  assert.equal(workflow.projectTaskId, 'B');
  assert.equal(workflow.actionFor('Renamed'), 'update');
  assert.deepEqual(
    [...tasks.values()],
    [
      { name: 'Original', result: true },
      { name: 'Renamed', result: false },
    ],
  );
  for (const [id, entry] of tasks) {
    const reopened = new f.GisTaskWorkflow(api, {}, {});
    reopened.restoreProject(id, entry.name);
    assert.equal(reopened.projectTaskId, id);
    assert.equal(reopened.actionFor(entry.name), 'update');
  }
  api.postStoreTask = () => of({ body: JSON.stringify({ taskId: 'B' }) });
  await assert.rejects(save('Another'), /ID/);
  assert.equal(workflow.projectTaskId, 'B');
});

test('F45 opening a GIS snapshot with an empty or rotated footprint list never queries fresh buildings', async () => {
  const footprintPoints = [
    { xM: 7, yM: 3 },
    { xM: 13, yM: 12 },
    { xM: 7, yM: 10 },
  ];
  const obstacle = {
    name: 'building_006',
    shape: 4,
    angle: 30,
    obstHeight: 15,
    materialId: 17,
    position: { xM: 10, yM: 7.5, heightM: 2 },
    footprintPoints,
  };
  for (const obstacleList of [undefined, [], [obstacle]]) {
    const field = new f.FieldDomainStoreService();
    const seen = [];
    const saved = [];
    let ready = false;
    const ground = { computeWorldMatrix() {}, getChildMeshes: () => [], getBoundingInfo: () => null };
    const obstacles = {
      floorRowToSceneWorld: (x, y, z) => ({ x, y: z, z: y }),
      sceneWorldToFloorLocalRow: (x, z) => ({ x, y: z }),
      restorePolygonBuilding: (vertices, patch, name) => saved.push({ vertices, patch, name }),
    };
    const controller = new f.GisProjectOpen();
    const launch = { committed: { bbox: {} }, history: { input: { obstacleList } }, taskId: 'A' };
    const services = {
      runtime: { scene: {}, afterFrame() {} },
      map: {
        generateCommitted: async (_, __, options) => {
          seen.push(options.includeBuildings);
          return { ground };
        },
        disposeAssets() {},
      },
      field,
      settings: {
        initialize() {},
        field: { fieldMapSource: 'gis' },
        coordinateDimensions: { width: 100, height: 100 },
      },
      coordinates: { commitAnchor() {} },
      history: { obstacles },
      workflow: { restoreProject() {}, restoreStoredResult() {} },
      tasks: {},
      sync: { setPaused() {}, registerMapBuildings() {}, projectCurrent() {} },
    };
    await controller.openEditor(launch, services, {
      resetEditor() {},
      configure() {},
      loading() {},
      async mountEditor() {},
      ready() {
        ready = true;
      },
      failed(error) {
        throw error;
      },
    });
    assert.equal(ready, true);
    assert.deepEqual(seen, [obstacleList === undefined]);
    assert.equal(saved.length, obstacleList?.length ?? 0);
    if (saved.length) {
      assert.deepEqual(saved[0].vertices, [
        { x: 7, z: 3 },
        { x: 13, z: 12 },
        { x: 7, z: 10 },
      ]);
      const { materialId, height, startHeight, angle } = saved[0].patch;
      assert.deepEqual(
        [saved[0].name, materialId, height, startHeight, angle],
        ['building_006', 17, 15, 2, 330],
      );
    }
  }
});

test('F25 statistics are percentages even at or below 1%. Evaluation ratios keep their own unit', () => {
  const snapshot = {
    selectedPlanningMode: 'whole',
    wholeObjectives: { coverage: { enabled: true, ratio: 0.95 } },
  };
  for (const coverage of [0, 0.5, 1, 1.01, 95]) {
    const output = { fieldStatisticsAnalysis: { avg: { coverage } } };
    const card = () =>
      f.buildResultPanelVm({ snapshot, output, observations: [], subfields: [] }).groups[0].cards[0];
    assert.equal(card().status, coverage === 95 ? 'passed' : 'failed');
    assert.equal(parseFloat(card().actualValueText), coverage);
    assert.equal(f.extractSubfieldMetricsFromStat({ coverage }).coverage, coverage);
    assert.equal(f.areaActual({ metric: 'coverage' }, { avg: { coverage } }), coverage / 100);
    output.evaluationResult = { field: { coverage: { ratio: 1 } } };
    assert.equal(card().actualValueText, '100%');
  }
  assert.equal(f.areaActual({ metric: 'coverage' }, { coverage: { ratio: 0.5 } }), 0.5);
});

test('F53/F60/F61/F66 keep station, antenna and candidate IDs separate for planned and DAS cards', () => {
  const antenna = (id, candidateId) => ({
    id,
    candidateId,
    modelId: 77,
    position: { xM: 1, yM: 2, heightM: 3 },
  });
  const existing = { id: 7, antenna: [antenna(4), antenna(9, 202), antenna(11, 303)] };
  const planned = { id: 21, antenna: [antenna(8, 101)] };
  for (const [plannedBs, defaultBs, expected] of [
    [[planned], [existing], ['基站 7 加裝天線 9', '基站 7 加裝天線 11', '建議基站 21']],
    [[], [existing], ['基站 7 加裝天線 9', '基站 7 加裝天線 11']],
    [[planned], [], ['建議基站 21']],
  ]) {
    const chosenBsList = { plannedBs, defaultBs };
    const fieldDomainState = () => ({
      candidateBs: [101, 202, 303].map((id) => ({ id: 'p' + id, candidateId: id })),
    });
    const data = new f.ResultPanelData(
      { fieldDomainState },
      () => ({
        executionMode: 'planning',
        protocol: '5G',
        network: '5G',
        suggestedInstalls: [],
      }),
      () => ({ input: {}, '5GOutput': { chosenBsList } }),
    );
    const cards = data.suggestBsObjectRows().map(f.buildResultBsCard);
    assert.deepEqual(
      cards.map((c) => c.title),
      expected,
    );
    assert.equal(new Set(cards.map((c) => c.cardKey)).size, cards.length);
    for (const card of cards) {
      const antennaId = card.title.endsWith('21') ? 8 : card.title.endsWith('11') ? 11 : 9;
      assert.ok(card.items.some((item) => item.label === '天線 ' + antennaId + ' 位置'));
      assert.equal(card.selectPayload.rowId, 'p' + { 8: 101, 9: 202, 11: 303 }[antennaId]);
    }
  }
});

test('F60/F66 report overlay uses the station number for new sites and separates DAS additions', () => {
  const pos = (xM) => ({ xM, yM: 1, heightM: 2 });
  const points = f.stationInstallPoints({
    plannedBs: [{ id: 21, antenna: [{ id: 7, candidateId: 3, position: pos(10) }] }],
    defaultBs: [
      {
        id: 4,
        antenna: [
          { id: 1, position: pos(5) },
          { id: 9, candidateId: 17, position: pos(12) },
        ],
      },
    ],
  });
  const markers = points.map((row, i) => f.readGisResultPoint(row, null, 'BS', i));
  assert.deepEqual(
    markers.map((p) => [p.label, p.x]),
    [
      ['BS21', 10],
      ['BS4 + ANT9', 12],
    ],
  );
});

test('F53/F60/F66 GIS report export keeps station labels and ray chart formatters', async () => {
  const rayTracing = {
    channel: {
      cir: { x: [0, 20], y: [-22, -45] },
      cfr: { x: [3000, 3001], y: [-28, -27] },
    },
  };
  const chosenBsList = {
    defaultBs: [{ id: 1, antenna: [{ id: 4 }, { id: 5, candidateId: 202 }] }],
    plannedBs: [{ id: 2, antenna: [{ id: 1, candidateId: 303 }] }],
  };
  const result = {
    input: {},
    output: { pathLoss: { '5G': { chosenBsList } }, rayTracing },
    '5GOutput': { chosenBsList },
  };
  const panelDataSource = {
    preview: () => null,
    pathLossModelList: () => [],
    fieldDomainState: () => ({ candidateBs: [] }),
    forSelection: (selection, current) => new f.ResultPanelData(panelDataSource, selection, current),
  };
  for (const rayTracingAllowed of [true, false]) {
    let snapshot;
    await f.exportGisProjectReport(
      {
        run: (work) => work(new AbortController().signal),
        export: async (report) => {
          snapshot = report.snapshot;
          const doc = await f.buildReportDocument(
            { ...report, heatmapSets: [], snapshot: { ...snapshot, ray: null } },
            {},
          );
          const blocks = doc.chapters.find((c) => c.title === '場域物件').sections[0].blocks;
          const headings = blocks.filter((b) => b.kind === 'keyValue').map((b) => b.title);
          assert.ok(headings.includes('基站 1 加裝天線 5'), JSON.stringify(headings));
          assert.ok(blocks.some((b) => b.cards?.some((c) => c.title === '建議基站 2')));
        },
      },
      undefined,
      {
        projectName: 'report-test',
        result,
        protocols: ['5G'],
        dimensions: { length: 100, width: 100, sliceHeight: 1.05 },
        obstacles: [],
        gpsAnchor: null,
        panelDataSource,
        rayTracingAllowed,
        selection: {
          executionMode: 'planning',
          protocol: '5G',
          network: '5G',
          suggestedInstalls: [],
          rayTracingOutput: rayTracing,
        },
      },
      () => {},
    );
    const titles = snapshot.protocols[0].plannedBsCards.map((card) => card.title);
    assert.deepEqual(titles.sort(), ['基站 1 加裝天線 5', '建議基站 2'].sort());
    if (rayTracingAllowed) {
      for (const option of [snapshot.ray.cirOption, snapshot.ray.cfrOption]) {
        assert.equal(typeof option.tooltip.formatter, 'function');
        assert.match(option.tooltip.formatter({ value: [10, -25] }), /-25/);
      }
    } else {
      assert.equal(snapshot.ray, null);
    }
  }
});

test('F53 marker-only recommendations preserve station and DAS antenna labels and positions', () => {
  const candidateBs = [303, 202, 101].map((id, i) => ({
    id: 'p' + id,
    candidateId: id,
    seq: i + 1,
    x: i + 10,
    y: 35,
    z: 2,
  }));
  const picks = [
    { kind: 'bs', seq: 2, fieldRowId: 'p303', candidateId: 303, antennaId: 1 },
    { kind: 'das', seq: 1, fieldRowId: 'p202', candidateId: 202, antennaId: 5 },
    { kind: 'das', seq: 1, fieldRowId: 'p101', candidateId: 101, antennaId: 6 },
  ];
  const data = new f.ResultPanelData(
    { fieldDomainState: () => ({ candidateBs }) },
    () => ({
      executionMode: 'planning',
      protocol: '5G',
      network: '5G',
      suggestedInstalls: picks,
      gpsOriginLat: 24.7735,
      gpsOriginLon: 121.0438,
      gpsOriginAlt: 0,
    }),
    () => ({ input: {}, '5GOutput': {} }),
  );
  const cards = data.suggestBsObjectRows().map(f.buildResultBsCard);
  assert.deepEqual(
    cards.map((c) => [c.title, c.selectPayload.rowId]),
    [
      ['基站 1 加裝天線 5', 'p202'],
      ['基站 1 加裝天線 6', 'p101'],
      ['建議基站 2', 'p303'],
    ],
  );
  assert.ok(cards[0].items.some((i) => i.label === '天線 5 位置' && i.value !== '—'));
  assert.ok(cards[1].items.some((i) => i.label === '天線 6 位置'));
});

test('planned radio cards read flat output before matching input and retain TDD and FDD values', () => {
  const flat = {
    dlFrequency: 3600,
    ulFrequency: 3600,
    scs: 30,
    bandwidth: 100,
    dlMimo: 2,
    ulMimo: 1,
    dlMcsTable: '256QAM-table',
    ulMcsTable: '64QAM-table',
  };
  const card = (params, inputRows = []) =>
    f
      .buildBsObjectRowVm({ id: 2, params }, 'candidate', {
        protocol: '5G',
        input: {},
        inputRows,
        location: () => '',
      })
      .items.slice(-7)
      .map((item) => item.value);
  const expected = ['3600 MHz', '30 KHz', '100 MHz', '64QAM-table', '256QAM-table', '1', '2'];
  const rows = [{ id: 2, params: { duplex: { tddParam: { dl: { frequency: 3800, bandwidth: 100 } } } } }];
  assert.deepEqual(card(flat, rows), expected);
  assert.deepEqual(card({ ...flat, bandwidth: null }, rows), expected);
  assert.deepEqual(card({}, [{ id: 2, params: flat }]), expected);
  assert.equal(card({}, rows)[0], '3800 MHz');
  assert.equal(
    card({ duplex: { fddParam: { dl: { frequency: 2130 }, ul: { frequency: 1940 } } } })[0],
    '2130 MHz',
  );
  assert.ok(card({}).every((v) => v === '—'));
});

test('draft history restores whole and UE settings including radio and disabled objectives', () => {
  const panel = () =>
    create(() => new f.EditTaskPanelComponent({}, {}, new f.FieldDomainStoreService(), { onDestroy() {} }));
  for (const mode of ['whole', 'ue']) {
    const settings = panel().getPlanningPayloadSnapshot();
    Object.assign(settings, {
      selectedPlanningMode: mode,
      maxUePerTx: 24,
      txCountManual: 2,
      risCountMode: 'auto',
      duplexMode: mode === 'ue' ? 'FDD' : 'TDD',
    });
    Object.assign(settings.tddConfig, {
      bsTypeDistributed: false,
      antenna: '77',
      txPowerUnit: 'mW',
      txPowerMin: 25,
      txPowerMax: 150,
      dlLayers: 2,
      spreadFactor: 0.75,
      centerFreqMHz: 3650,
      ulDlRatio: 'D:U=6:4',
    });
    Object.assign(settings.fddConfig, {
      ulCenterFreqMHz: 1930,
      dlCenterFreqMHz: 2120,
      dlBandwidthMHz: 10,
      ulBandwidthMHz: 20,
    });
    settings.wholeObjectives.coverage.enabled = false;
    settings.wholeObjectives.rsrp = {
      enabled: true,
      rows: [
        { areaPct: 95, op: '>=', strengthDbm: -90 },
        { areaPct: 25, op: '<=', strengthDbm: -100 },
      ],
    };
    settings.wholeObjectives.throughput.enabled = true;
    settings.ueObjectives.delay = { enabled: true, ratio: 0.82, threshold: 13 };
    settings.ueObjectives.throughput = {
      enabled: true,
      rows: [{ areaPct: 80, op: '>=', ulDl: 'UL', mbps: 15 }],
    };
    const algorithm = f.buildPlanningAlgorithm(settings, {});
    const saved = {
      algorithm,
      bsList: { candidateBs: { antenna: { modelId: 77 } } },
      field: { ueScalingFactor: 0.75 },
    };
    const snapshot = f.restorePlanningSettings(saved, {});
    assert.equal(snapshot.selectedPlanningMode, mode);
    assert.equal(snapshot.tddConfig.antenna, '77');
    assert.equal(snapshot.tddConfig.spreadFactor, 0.75);
    assert.deepEqual(f.buildPlanningAlgorithm(snapshot, {}), algorithm);
    const reopened = panel();
    reopened.initialPlanningSnapshot = snapshot;
    reopened.ngOnChanges({ initialPlanningSnapshot: {} });
    assert.deepEqual(f.buildPlanningAlgorithm(reopened.getPlanningPayloadSnapshot(), {}), algorithm);
  }
});
test('F83 incomplete planning drafts keep candidates, manual counts and scaling without inventing a coverage goal', () => {
  const input = { algorithm: { bs: { plannedCount: 1 }, ris: { plannedCount: 1 } },
    field: { ueScalingFactor: 0.75 }, bsList: { candidateBs: { antenna: { modelId: 77 } } } };
  const plan = f.restorePlanningSettings(input, { candidateBs: [{}, {}], candidateRis: [{}] });
  assert.ok(plan);
  assert.equal(plan.txCountManual, 1);
  assert.equal(plan.risCountManual, 1);
  assert.equal(plan.tddConfig.spreadFactor, 0.75);
  assert.equal(plan.tddConfig.antenna, '77');
  assert.equal(plan.wholeObjectives.coverage.enabled, false);
  assert.ok(f.restorePlanningSettings({}, { candidateBs: [{}] }));
  assert.equal(f.restorePlanningSettings({ algorithm: { bs: { plannedCount: 0 } } }, {}), null);
});

test('draft history maps subfield goals to the restored observation and leaves simulation alone', () => {
  for (const input of [
    null,
    {},
    { algorithm: { enabled: { das: false } } },
    { algorithm: { evaluationFunc: {} } },
  ]) {
    assert.equal(f.restorePlanningSettings(input, {}), null);
  }
  const field = {
    observes: [{ id: 'new-row', meshId: 37 }],
    subfields: [{ subfieldID: 17, sceneObjectId: '37' }],
  };
  const subfield = [
    {
      id: 17,
      func: [
        { type: 'coverage', areaRatio: 0.91, compliance: 'moreThan' },
        { type: 'signalStrength', areaRatio: 1, compliance: 'lessThan', value: -78 },
      ],
    },
  ];
  const saved = { algorithm: { evaluationFunc: { subfield } } };
  const result = f.restorePlanningSettings(saved, field);
  assert.equal(result.selectedPlanningMode, 'area');
  assert.deepEqual(result.observeAreaPlans['new-row'], [
    { goal: 'coverage', op: '>=', value: 91 },
    { goal: 'strength', op: '<=', value: -78 },
  ]);
  assert.deepEqual(f.buildPlanningAlgorithm(result, { ...field, observe: field.observes }).evaluationFunc, {
    subfield,
  });
  assert.deepEqual(f.restorePlanningSettings(saved, {}).observeAreaPlans, {});
  assert.equal(
    f.restorePlanningSettings({ algorithm: { evaluationFunc: { field: {} } } }, {}).wholeObjectives.coverage
      .enabled,
    false,
  );
});

test('F25 goal verdict survives rounding for field, UE and subfield with legacy fallback', () => {
  const coverage = { activate: true, ratio: 0.95 };
  const group = (evaluationFunc, evaluationResult) =>
    f.buildResultPanelVm({
      evaluationFunc,
      output: { evaluationResult },
      observations: [],
      subfields: [],
    }).groups[0];
  for (const scope of ['field', 'ue']) {
    const check = (goal, ratio = 0.95) =>
      group({ [scope]: { coverage } }, { [scope]: { coverage: { ratio, goal } } });
    assert.equal(check('unachieved').cards[0].statusText, '未達標');
    assert.equal(check('unachieved').cards[0].actualValueText, '95%');
    assert.equal(check('achieved', 0.9499).status, 'passed');
    assert.equal(check(undefined).status, 'passed');
    assert.equal(check('unknown', 0.94).status, 'failed');
    assert.equal(check('achieved').title.includes('取樣格點'), scope === 'field');
  }
  const area = group(
    { subfield: [{ id: 17, func: [{ type: 'coverage', areaRatio: 0.95 }] }] },
    { subfield: [{ id: 17, coverage: { ratio: 0.95, goal: 'unachieved' } }] },
  );
  assert.equal(area.cards[0].status, 'failed');
  const sinr = {
    activate: true,
    ratio: [
      { value: 15, areaRatio: 0.95 },
      { value: 20, areaRatio: 0.95 },
    ],
  };
  const multiple = group({ field: { sinr } }, { field: { sinr: { ratio: [1, 0.7], goal: 'unachieved' } } });
  assert.deepEqual(
    multiple.cards.map((card) => card.status),
    ['passed', 'failed'],
  );
});

test('NR store uses the active station carriers for new and restored antennas, preserving antenna metadata', () => {
  for (const [band, frequency] of [
    ['n41', 2600],
    ['n78', 3600],
  ]) {
    const row = f.mapBsParamsToExistingBsRow({}, {}, band);
    row.antennaRuntime = { selectedFrequency: 3800, selectedPortGain: 3 };
    row.centerFrequency = frequency;
    const original = [4, 8].map((id) => ({
      id,
      modelId: 10 + id,
      gain: 3,
      dlFrequency: 3800,
      ulFrequency: 3800,
      position: { coordinate: [id, 1, 2] },
      angle: { thetaDeg: 10, phiDeg: 12, fixed: true },
    }));
    for (const restoredAntennas of [undefined, original]) {
      const bs = f.buildStoreTaskDefaultBsItemFromRow({ ...row, restoredAntennas }, 0);
      const saved = f.buildStoreTaskV2Payload({ bsList: { defaultBs: [bs] } }).bsList.defaultBs[0];
      assert.equal(saved.params.duplex.tddParam.dl.frequency, frequency);
      for (const antenna of saved.antenna) {
        assert.deepEqual([antenna.dlFrequency, antenna.ulFrequency, antenna.gain], [frequency, frequency, 3]);
      }
      if (restoredAntennas) {
        assert.deepEqual(
          saved.antenna.map((a) => [a.id, a.modelId, a.angle.phiDeg]),
          [
            [4, 14, 12],
            [8, 18, 12],
          ],
        );
        assert.equal(original[0].dlFrequency, 3800);
      }
    }
  }
});

test('F02 missing historical NR parameters use valid field defaults without replacing explicit values', () => {
  for (const band of ['n1', 'n41', 'n78', 'n79', 'n257', 'n258']) {
    const row = f.mapBsParamsToExistingBsRow({}, {}, band);
    const bs = f.buildStoreTaskDefaultBsItemFromRow(row, 0);
    assert.equal(bs.params.band, band);
    assert.doesNotThrow(() => f.validateNrCarriers({ bsList: { defaultBs: [bs] } }, false));
  }
  const original = f.mapBsParamsToExistingBsRow(
    { band: 'n79', duplex: { isTdd: true, tddParam: { dl: { frequency: 3600 } } } },
    {},
    'n78',
  );
  assert.equal(original.radioConfig.band, 'n79');
  assert.equal(original.centerFrequency, 3600);
});

test('F03/F42 changing FDD carriers keeps saved antenna models, IDs and gain', () => {
  const field = new f.FieldDomainStoreService();
  const antennas = [4, 8].map((id) => ({
    id,
    modelId: 100 + id,
    gain: id + 1,
    dlFrequency: 2110,
    ulFrequency: 1980,
  }));
  const row = field.addExistingBs({
    objectName: 'bs',
    protocol: '5G',
    x: 2,
    y: 3,
    z: 1,
    restoredAntennas: antennas,
    ...f.mapBsParamsToExistingBsRow(
      {
        band: 'n1',
        duplex: {
          isFdd: true,
          isTdd: false,
          fddParam: {
            dl: { frequency: 2110, scs: 15, bandwidth: 5 },
            ul: { frequency: 1980, scs: 30, bandwidth: 10 },
          },
        },
      },
      { antenna: antennas },
    ),
  });
  f.applyExistingBsSettings(field, {
    ...f.readExistingBsSettingsFromRow(row),
    centerFrequency: 2145,
    ulFrequency: 1955,
  });
  assert.deepEqual(
    field.snapshot.existingBs[0].restoredAntennas,
    antennas.map((a) => ({ ...a, dlFrequency: 2145, ulFrequency: 1955 })),
  );
});

test('F80 F112 independent DL and UL targets and a coverage floor survive the full round trip', () => {
  const field = {observes:[{id:'area',meshId:37}],subfields:[{subfieldID:17,sceneObjectId:'37'}]};
  const saved = {subfield:[{id:17,func:[
    {type:'coverage',areaRatio:.8,compliance:'lessThan'},
    {type:'dlThroughput',areaRatio:1,compliance:'moreThan',value:60},
    {type:'ulThroughput',areaRatio:1,compliance:'moreThan',value:12},
  ]}]};
  const plan = f.restorePlanningSettings({algorithm:{evaluationFunc:saved}},field);
  assert.deepEqual(plan.observeAreaPlans.area.map(r=>[r.goal,r.value,r.op]),[
    ['coverage',80,'>='],['throughput',60,'>='],['ulThroughput',12,'>=']
  ]);
  const evaluationFunc = f.buildPlanningAlgorithm(plan,{...field,observe:field.observes}).evaluationFunc;
  saved.subfield[0].func[0].compliance='moreThan';
  assert.deepEqual(evaluationFunc,saved);
  for(const actual of [.8,.79]){
    const evaluationResult={subfield:[{id:17,coverage:{ratio:actual},throughput:{ratio:[{dlThroughput:1,ulThroughput:.4}]}}]};
    const groups=f.buildResultPanelVm({evaluationFunc,output:{evaluationResult},observations:[],subfields:field.subfields}).groups;
    const cards=groups.map(g=>g.cards[0]);
    assert.deepEqual(cards.map(c=>c.status),[actual===.8?'passed':'failed','passed','failed']);
    assert.match(cards[1].targetText,/DL >= 60 Mbps/);
    assert.match(cards[2].targetText,/UL >= 12 Mbps/);
  }
});

function openRadioForReview(params) {
  const field = new f.FieldDomainStoreService();
  const row = field.addExistingBs({ protocol:'5G', x:1, y:2, z:3, ...f.mapBsParamsToExistingBsRow(params) });
  const dialog = create(() => new f.ExistingBsSettingsModalComponent(new f.FormBuilder(), {
    getAntennas: () => of([{ id: 22, name: 'NR', network: '5G', property: 'default' }]),
  }));
  Object.assign(dialog, { visible:true, row });
  dialog.ngOnChanges({ visible:{}, row:{} });
  let confirmations = 0;
  dialog.confirm.subscribe(change => { f.applyExistingBsSettings(field, change); confirmations++; });
  return { dialog, controls:dialog.form.controls, save() {
    const count = confirmations;
    dialog.onConfirm();
    if (count === confirmations) return null;
    const item = f.buildStoreTaskDefaultBsItemFromRow(field.snapshot.existingBs[0],0);
    return f.buildStoreTaskV2Payload({bsList:{defaultBs:[item]}}).bsList.defaultBs[0];
  }};
}

test('F02 F91 F92 a spacing edit clears only invalid widths and keeps the saved uplink and layers', () => {
  for (const bandwidth of [100,50]) {
    const {dialog,controls,save} = openRadioForReview({band:'n78',duplex:{isTdd:true,isFdd:false,tddParam:{
      dl:{frequency:3600,bandwidth,scs:30,frameRatio:60,mimo:2},
      ul:{frequency:3500,bandwidth:20,scs:15,frameRatio:40,mimo:3},
    }}});
    controls.subcarrierSpacing.setValue(15);
    assert.equal(controls.bandwidth.value,bandwidth === 100 ? null : 50);
    if(bandwidth===100) {
      assert.match(dialog.carrierError,/頻寬/);
      assert.equal(save(),null);
      controls.bandwidth.setValue(50);
    }
    assert.ok(dialog.layerOptions.some(o=>o.value===3));
    const {dl,ul}=save().params.duplex.tddParam;
    assert.deepEqual([dl.frequency,dl.bandwidth,dl.scs,dl.frameRatio],[3600,50,15,60]);
    assert.deepEqual([ul.frequency,ul.bandwidth,ul.scs,ul.frameRatio,ul.mimo],[3500,20,15,40,3]);
    controls.subcarrierSpacing.setValue(60);
    controls.bandwidth.setValue(40);
    assert.deepEqual(save().params.duplex.tddParam.ul,ul);
  }
});

test('F03 FDD validates and persists the same rounded MHz values in both directions', () => {
  const {dialog,controls,save}=openRadioForReview({band:'n1',duplex:{isFdd:true,isTdd:false,fddParam:{
    dl:{frequency:2140,scs:15,bandwidth:5}, ul:{frequency:1950,scs:30,bandwidth:10},
  }}});
  controls.centerFrequency.setValue(2110.1236);
  controls.ulFrequency.setValue(1980.001);
  assert.match(dialog.carrierError,/上行.*1920.*1980/);
  assert.equal(save(),null);
  controls.ulFrequency.setValue(1980.0004);
  assert.equal(dialog.carrierError,'');
  const station=save();
  const next=openRadioForReview(station.params).save().params.duplex.fddParam;
  assert.deepEqual([next.dl.frequency,next.dl.scs,next.dl.bandwidth],[2110.124,15,5]);
  assert.deepEqual([next.ul.frequency,next.ul.scs,next.ul.bandwidth],[1980,30,10]);
});

test('F04 F92 moving an AP then changing noise keeps its original parameters and two antennas', () => {
  const field=new f.FieldDomainStoreService();
  const params={band:'5G',channel:'36',wifiProtocol:'Wi-Fi 6',bandwidth:20,guardInterval:0,noiseFigure:3,wifiMimo:2};
  const antenna=[3,8].map((id,i)=>({id,modelId:id+10,position:{coordinate:[i+4,2,3]},angle:{thetaDeg:4,phiDeg:8,fixed:true},gain:1}));
  const ap={id:7,params,position:[4,2,3],floorId:2,antenna};
  const row=field.addExistingBs({protocol:'Wi-Fi',x:4,y:2,z:3,restoredAp:ap,restoredAntennas:antenna,...f.mapApParamsToExistingBsRow(params,ap)},7);
  field.updateExistingBs(row.id,{x:5});
  const saved=()=>f.buildStoreTaskDefaultApItemFromRow(field.snapshot.existingBs[0],0);
  assert.deepEqual(saved().params,params);
  assert.equal(saved().floorId,2);
  assert.deepEqual(saved().position,[5,2,3]);
  const current=field.snapshot.existingBs[0];
  f.applyExistingBsSettings(field,{...f.readExistingBsSettingsFromRow(current),noiseFigure:4});
  assert.deepEqual(saved().params,{...params,noiseFigure:4});
  assert.deepEqual(saved().antenna,antenna.map((a,i)=>({...a,position:{coordinate:[i+5,2,3]}})));
  assert.deepEqual(ap.antenna[0].position.coordinate,[4,2,3]);
});

test('F42 assigning the first antenna to an empty station and replacing only the second model round trips', () => {
  const field=new f.FieldDomainStoreService();
  const row=field.addExistingBs({protocol:'5G',x:1,y:2,z:3,...f.mapBsParamsToExistingBsRow({band:'n78'}),restoredAntennas:[]});
  f.applyExistingBsSettings(field,{...f.readExistingBsSettingsFromRow(row),antennaId:77});
  const read=()=>{const bs=f.buildStoreTaskDefaultBsItemFromRow(field.snapshot.existingBs[0],0);return f.buildStoreTaskV2Payload({bsList:{defaultBs:[bs]}}).bsList.defaultBs[0].antenna;};
  const first=read();
  assert.deepEqual(first.map(a=>[a.id,a.modelId]),[[1,77]]);
  const editor=new f.SceneAntennaSettings(field);
  const change={rowId:row.id,installation:'ceiling',theta:5,phi:40,gain:7,angleMode:'custom'};
  editor.apply({...change,modelId:88},2);
  editor.apply({...change,modelId:99},2);
  const saved=read();
  assert.deepEqual(saved[0],first[0]);
  assert.deepEqual(saved.map(a=>[a.id,a.modelId]),[[1,77],[2,99]]);
  const reopened=editor.read({...row,restoredAntennas:saved},2).row;
  assert.deepEqual([reopened.modelId,reopened.antennaGain,reopened.antennaTheta,reopened.antennaPhi,reopened.installation],[99,7,5,40,'Ceiling']);
  editor.apply({...change,modelId:55},1);
  assert.equal(field.snapshot.existingBs[0].antennaId,55);
  assert.deepEqual(read().map(a=>a.modelId),[55,99]);
});

test('F83 Wi-Fi AP candidates alone stay in simulation and asymmetric planning carriers survive the panel', () => {
  assert.equal(f.restorePlanningSettings({}, {candidateBs:[{pool:'ap'}]}),null);
  const scene={candidateBs:[{pool:'bs'},{pool:'bs'}],observes:[{id:'area'}],subfields:[{id:'area',subfieldID:1}]};
  const input={field:{ueScalingFactor:0.75},algorithm:{
    bs:{plannedCount:1,setting:{duplex:{isTdd:true,isFdd:false,tddParam:{
      dl:{frequency:3700,scs:30,bandwidth:100,frameRatio:60},ul:{frequency:3550,scs:60,bandwidth:40,frameRatio:40},
    }}}},evaluationFunc:{subfield:[{id:1,func:[{type:'ulThroughput',value:12},{type:'dlThroughput',value:30}]}]},
  }};
  const restored=f.restorePlanningSettings(input,scene);
  const panel=create(()=>new f.EditTaskPanelComponent({}, {}, new f.FieldDomainStoreService(), {onDestroy(){}}));
  panel.initialPlanningSnapshot=restored;
  panel.ngOnChanges({initialPlanningSnapshot:{}});
  const snapshot=panel.getPlanningPayloadSnapshot();
  const a=f.buildPlanningAlgorithm(snapshot,{...scene,observe:scene.observes});
  assert.equal(snapshot.tddConfig.spreadFactor,0.75);
  assert.equal(a.bs.plannedCount,1);
  const {dl,ul}=a.bs.setting.duplex.tddParam;
  assert.deepEqual([dl.frequency,dl.scs,dl.bandwidth,dl.frameRatio],[3700,30,100,60]);
  assert.deepEqual([ul.frequency,ul.scs,ul.bandwidth,ul.frameRatio],[3550,60,40,40]);
  assert.deepEqual(a.evaluationFunc.subfield[0].func.map(t=>[t.type,t.value]),[['ulThroughput',12],['dlThroughput',30]]);
});

test('F42 antenna dialogs identify the device, antenna and operation in both locales', () => {
  for (const language of ['zh','en']) {
    const messages = require('../src/assets/i18n/'+language+'.json');
    const injector = f.Injector.create({providers:[{provide:f.TranslationService,useValue:{
      instant(key,params={}) {
        const template=messages[key] ?? key;
        if (Object.keys(params).length) assert.ok(messages[key], 'missing title translation '+key);
        return template.replace(/\{\{(\w+)\}\}/g,(_,k)=>params[k]);
      }
    }}]});
    for (const [protocol,objectName,zh,en] of [
      ['5G','bs','基站','Base station'],['Wi-Fi','ap','AP','AP'],['5G','das_antenna','基站','Base station']
    ]) {
      for (const addingAntenna of [false,true]) {
        const modal=f.runInInjectionContext(injector,()=>new f.AntennaSettingsModalComponent(new f.FormBuilder(),{getAntennas:()=>of([])}));
        Object.assign(modal,{row:{protocol,objectName,seq:7,addingAntenna},selectedNumber:3});
        const title=modal.title;
        assert.ok(title.includes((language==='zh'?zh:en)+' 7'),title);
        assert.ok(title.includes((language==='zh'?'天線':'antenna')+' 3') || title.includes('Antenna 3'),title);
        assert.equal(title.includes('DAS'),objectName==='das_antenna');
        assert.ok(title.includes(language==='zh'?(addingAntenna?'新增':'編輯'):(addingAntenna?'Add':'Edit')));
      }
    }
  }
});

test('F93 a zone dialog preserves inherited, explicit and temporarily unavailable models', () => {
  const modal=new f.ZonePathlossSettingsModalComponent({getPathLossModels:()=>of([{id:27,name:'Field'},{id:17,name:'Hall'}])});
  modal.visible=true;
  modal.defaultPathLossModelId=27;
  modal.rows=[-1,17,99].map((pathLossModelId,i)=>({pathLossModelId,id:'z'+i}));
  modal.ngOnChanges({visible:{}});
  assert.equal(modal.formRows[0].model.name,'沿用場域模型');
  let result;
  modal.confirm.subscribe(p=>result=p);
  modal.onConfirm();
  assert.deepEqual(result.map(r=>r.pathLossModelId),[-1,17,99]);
});

test('F91 defaults split 70/30 and explicit 60/40 shares survive repeated serialization', () => {
  for (const [dlRatio,ulRatio,expected] of [[70,70,30],[70,30,30],[60,40,40],[55,45,45]]) {
    const p=f.normalizeStoreTaskBsParams({band:'n78',duplex:{isTdd:true,isFdd:false,tddParam:{
      dl:{frameRatio:dlRatio,frequency:3500,bandwidth:50,scs:30}, ul:{frameRatio:ulRatio,frequency:3550,bandwidth:40,scs:60}
    }}});
    const {dl,ul}=f.normalizeStoreTaskBsParams(p).duplex.tddParam;
    assert.deepEqual([dl.frameRatio,ul.frameRatio],[dlRatio,expected]);
  }
});
