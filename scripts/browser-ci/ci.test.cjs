const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { suite, validateSuite } = require('./suites.cjs');
const { redact, writeReport } = require('./report.cjs');

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-ci-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('full matches every browser script once, PR keeps the four early-return flags separate', () => {
  validateSuite();
  const full = suite('full');
  assert.deepEqual(
    full.map((t) => t.id),
    Array.from({ length: 22 }, (_, i) => 'B' + String(i + 1).padStart(2, '0')),
  );
  assert.ok(full.every((t) => t.args.length === 0));
  const pr = suite('pr');
  assert.deepEqual(
    pr.map((t) => [t.id, ...t.args].join(' ')),
    [
      'B04',
      'B06',
      'B07',
      'B08 --request-snapshots',
      'B08 --network-placement',
      'B09 --glb-save',
      'B09 --glb-preview',
      'B11',
      'B17',
      'B18',
    ],
  );
  for (const t of pr.filter((t) => t.args.length)) {
    assert.ok(fs.readFileSync(path.join(__dirname, '../..', t.file), 'utf8').includes(t.args[0]));
  }
  assert.throws(() => suite('typo'));
});

test('public logs redact credentials, session URLs, tokens and control characters', () => {
  const log = redact(
    [
      'sessionId=private-id&ok=1',
      'Authorization: Bearer private-bearer',
      '{"password":"private words","userId":"private-user","ok":true}',
      'https://test:private@host/path',
      '/api/data/fixture',
      'fixture-user fixture-password',
      'token=private-token',
      'Cookie: private-cookie',
      '\x1b[31mvisible\x1b[0m',
    ].join('\n'),
  );
  assert.doesNotMatch(log, /private|fixture|\x1b/);
  assert.match(log, /visible/);
  assert.match(log, /ok=1/);
});

test('report keeps timeout distinct and escapes failure messages in both HTML and JUnit', (t) => {
  const dir = scratch(t);
  const results = ['passed', 'timeout', 'failed', 'not_run'].map((status, i) => ({
    ...suite('full')[i],
    status,
    screenshots: [],
    reason: '<error> & "problem"',
  }));
  const previous = process.env.GITHUB_STEP_SUMMARY;
  process.env.GITHUB_STEP_SUMMARY = path.join(dir, 'summary.md');
  try {
    writeReport(dir, {
      mode: 'full',
      startedAt: '2026-01-01T01:00:00Z',
      finishedAt: '2026-01-01T01:01:00Z',
      environment: { commit: 'local' },
      results,
    });
    const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');
    assert.deepEqual(JSON.parse(read('results.json')).summary, {
      passed: 1,
      timeout: 1,
      failed: 1,
      not_run: 1,
    });
    assert.match(read('junit.xml'), /tests="4" failures="2" skipped="1"/);
    for (const name of ['index.html', 'junit.xml'])
      assert.match(read(name), /&lt;error&gt; &amp; &quot;problem&quot;/);
    assert.match(read('summary.md'), /逾時 1/);
  } finally {
    if (previous === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = previous;
  }
});

test('a failed install reports all planned invocations as not run and fails the command', (t) => {
  const parent = scratch(t);
  const dir = path.join(parent, 'results');
  const log = path.join(parent, 'setup.log');
  fs.writeFileSync(log, 'setup failed, token=private');
  const result = spawnSync(process.execPath, [path.join(__dirname, 'run.cjs'), 'pr'], {
    env: {
      ...process.env,
      PLANNER_CI_OUTPUT: dir,
      PLANNER_SETUP_LOG: log,
      PLANNER_SETUP_STATUS: 'failure',
      GITHUB_STEP_SUMMARY: path.join(parent, 'summary.md'),
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 1);
  const report = JSON.parse(fs.readFileSync(path.join(dir, 'results.json'), 'utf8'));
  assert.equal(report.summary.not_run, 10);
  assert.equal(report.summary.passed, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, report.setupLog), 'utf8'), /private/);
  assert.equal(fs.readdirSync(path.join(dir, 'screenshots')).length, 0);
});
