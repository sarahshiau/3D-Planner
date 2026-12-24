// Run the six browser acceptance cases against a running, isolated development backend.
const assert = require('node:assert/strict');
const path = require('node:path');
const { verifyBackend } = require('./check-gis-backend-browser.cjs');
const { checkHealth } = require('./check-site-services.cjs');

async function main() {
  const {
    GIS_ACCEPTANCE_API_ORIGIN: apiOrigin,
    PLANNER_BACKEND_ROOT: root,
    TEST_RUN_ID: marker,
    GIS_TEST_USER: user,
    GIS_TEST_KEY: key,
  } = process.env;
  assert(
    user && key && marker && process.env.TEST_MODE === '1' && root && path.isAbsolute(root),
    'Use the backend test environment and dedicated GIS_TEST_USER and GIS_TEST_KEY',
  );
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(apiOrigin), 'Isolated loopback backend required');
  const args = process.argv.slice(2);
  assert(
    args.length === 0 ||
      (args.length === 1 && ['--wifi', '--uploads', '--history', '--sessions'].includes(args[0])),
    'Unknown test selection',
  );
  await checkHealth(apiOrigin, marker);
  const database = require(path.join(root, 'src/db/connection'));
  try {
    assert(
      database.TEST_DB_HOST === '127.0.0.1' && database.TEST_DB_NAME === 'test_sp_db_2',
      'Backend must use its disposable database',
    );
    await database.verifyTestIdentity();
    const signIn = async (page, account = user, secret = key) => {
      await page.locator('.login-panel input[name=userId]').fill(account);
      await page.locator('.login-panel input[name=key]').fill(secret);
      await page.locator('.login-panel button[type=submit]').click();
    };
    if (args.includes('--sessions')) {
      const { GIS_TEST_SECOND_USER: secondUser, GIS_TEST_SECOND_KEY: secondKey } = process.env;
      assert(secondUser && secondKey && secondUser !== user, 'Provide a second test account');
      return await require('./check-history-integration.cjs').checkSessions({
        apiOrigin,
        signIn,
        secondUser,
        secondKey,
      });
    }
    if (args.includes('--history'))
      return await require('./check-history-integration.cjs').checkHistory({ apiOrigin, signIn });
    if (args.includes('--uploads')) {
      const result = await require('./check-pathloss-uploads.cjs').checkUploads({
        apiOrigin,
        database,
        signIn,
        user,
      });
      console.log(JSON.stringify({ check: 'F12/F13', ...result }));
      return;
    }
    const cases = args.includes('--wifi')
      ? [
          ['WiFi', null, { band: '2.4GHz', apiBand: '2.4G', width: 40, channel: '1+5' }],
          ['WiFi', null, { band: '900MHz', apiBand: '900M', width: 2, channel: 'Auto-channel' }],
        ]
      : [['5G'], ['WiFi'], ['5G+WiFi'], ['5G', 'field'], ['5G', 'ue'], ['5G', 'subfield']];
    for (const [network, goal, wifiCase] of cases) {
      try {
        const result = await verifyBackend({
          apiOrigin,
          network,
          goal,
          wifiCase,
          database,
          signIn,
          headless: true,
        });
        console.log(
          JSON.stringify({
            network,
            goal,
            wifiCase,
            progress: result.progress,
            heatmaps: result.heatmaps,
            ...result.readback,
          }),
        );
      } catch (error) {
        process.exitCode = 1;
        console.error(network, wifiCase?.band ?? goal ?? 'simulation', safeReason(error));
      }
    }
  } finally {
    await database.end();
  }
}

function safeReason(error) {
  const code = error.code ?? error.name;
  // Never emit SQL, login requests, browser traces, API paths or connection strings.
  if (error.name !== 'AssertionError') return code;
  return error.message
    .split('\n')[0]
    .replaceAll(process.env.GIS_TEST_KEY || '\0', '[redacted]')
    .replaceAll(process.env.GIS_TEST_SECOND_KEY || '\0', '[redacted]')
    .slice(0, 180);
}

if (require.main === module)
  main().catch((error) => {
    console.error('Isolated integration failed:', safeReason(error));
    process.exitCode = 1;
  });
