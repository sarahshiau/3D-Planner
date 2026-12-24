// Run in a new Node process for each application build. The fixture intercepts all API and tile requests.
const path = require('node:path'),
  fs = require('node:fs');
const req = require('node:module').createRequire(path.resolve('package.json'));
const { chromium } = req('playwright');
const { browserFixture, startEditorServer, stopEditorServer } = req(
  './scripts/verify-gis-task-workflow-browser.cjs',
);
const { gisHistory, openGis } = req('./scripts/planner-style-browser.cjs');
(async () => {
  const origin = await startEditorServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const label = process.argv[2] || 'test',
    folder = process.argv[3] || '.';
  try {
    const { page, settings, requests } = await browserFixture(browser, origin);
    page.setDefaultTimeout(30000);
    const sample = {
      band: '2.4G',
      wifiProtocol: 'Wi-Fi 6',
      bandwidth: 20,
      channel: '6',
    };
    const position = { xM: 6, yM: 6, heightM: 3 };
    settings.deviceCatalog = true;
    settings.antennas = [
      {
        antennaID: 301,
        protocol: 'Wi-Fi',
        property: 'default',
        antennaName: 'AP 301',
        antennaType: 'omnidirectional',
      },
    ];
    gisHistory(settings, {
      apList: {
        defaultAp: [
          {
            id: 7,
            position,
            txPower: 17,
            params: sample,
            antenna: [{ id: 1, modelId: 301, gain: 4, position }],
          },
        ],
      },
    });
    settings.storedResult.input.map.protocol = 'Wi-Fi';
    await page.goto(origin + '/project/new');
    await openGis(page);
    await page.evaluate(() => {
      const e = window.__editScene;
      e.openExistingBsSettings(e.fieldDomainStore.snapshot.existingBs[0]);
    });
    const dialog = page.locator('app-existing-bs-settings-modal .modal-overlay:visible');
    const sel = (k) => dialog.locator('select[formcontrolname="' + k + '"]');
    await dialog.waitFor();
    await sel('antennaId')
      .locator('option:checked')
      .filter({ hasText: 'AP 301' })
      .waitFor({ state: 'attached' });
    const selected = async (k) => (await sel(k).locator('option:checked').innerText()).trim();
    const before = await selected('wifiChannel');
    await sel('wifiBandwidth').selectOption({ label: '40' });
    const choices = (await sel('wifiChannel').locator('option:enabled').allTextContents()).map((v) =>
      v.trim(),
    );
    const confirm = dialog.getByRole('button', { name: '確定', exact: true });
    const observation = {
      label,
      before,
      width: await selected('wifiBandwidth'),
      after: await selected('wifiChannel'),
      disabled: await confirm.isDisabled(),
      pair: choices.includes('1+5'),
      reverse: choices.includes('5+1'),
      retainsSix: choices.includes('6'),
      saved: null,
    };
    await dialog.locator('.modal-card').screenshot({
      path: path.join(folder, label + '.png'),
      animations: 'disabled',
    });
    if (observation.pair) {
      await sel('wifiChannel').selectOption({ label: '1+5' });
      await confirm.click();
      await dialog.waitFor({ state: 'hidden' });
      await page.evaluate(() => window.__editScene.executeStoreTask('update'));
      observation.saved = requests.findLast(
        (r) => r.endpoint === '/api/storeTask',
      )?.body?.apList?.defaultAp[0].params.channel;
    }
    const pass =
      before === '6' &&
      observation.width === '40' &&
      observation.disabled &&
      observation.pair &&
      observation.reverse &&
      !observation.retainsSix &&
      observation.saved === '1+5';
    console.log(JSON.stringify({ ...observation, status: pass ? 'PASS' : 'FAIL' }));
    process.exitCode = pass ? 0 : 1;
  } finally {
    await browser.close();
    stopEditorServer();
  }
})().catch((e) => {
  console.error(String(e.message).slice(0, 650));
  stopEditorServer();
  process.exitCode = 2;
});
