// Run from the project root after a development build. No production API is used.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const sources = require('./sources.json');
const issues = require('./issues.json');
const expected = require('./cases.json');
const review = require('./review.json');
const argv = process.argv.slice(2);
function option(key) {
  if (!argv.includes(key)) return undefined;
  const value = argv[argv.indexOf(key) + 1];
  assert(value && !value.startsWith('--'), 'Missing value for ' + key);
  return value;
}
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const raw = option('--source');
const requiredSuites = require('./browser-suites.json');
const actualSuites = fs
  .readdirSync('scripts')
  .filter((name) => /^verify-.*-browser\.cjs$/.test(name))
  .sort();
assert.deepEqual(actualSuites, requiredSuites, 'Review missing, renamed or new browser suites');
const tapPath = option('--tap');
const workflowTests = expected.filter((c) => c.tool === 'verify-gis-task-workflow.cjs');
assert.equal(workflowTests.length, 5);
function passingTests(tap) {
  assert(/^# todo 0\r?$/m.test(tap), 'Unit test TODO');
  const passed = new Set(
    tap
      .split(/\r?\n/)
      .filter((line) => /^ok \d+ - /.test(line))
      .map((line) => line.replace(/^ok \d+ - /, '')),
  );
  assert(/^# fail 0\r?$/m.test(tap), 'Unit tests failed or incomplete');
  assert(/^# skipped 0\r?$/m.test(tap), 'Unit test skipped');
  assert(/^# cancelled 0\r?$/m.test(tap), 'Unit test cancelled');
  return passed;
}
let passedTests;
if (tapPath) {
  const passed = (passedTests = passingTests(fs.readFileSync(tapPath, 'utf8')));
  for (const issue of issues)
    for (const name of issue.unit ?? [])
      assert(passed.has(name), 'Missing passing test ' + issue.id + ' ' + name);
  console.log('Verified all linked unit tests in TAP output.');
}
const ids = new Set(sources.flatMap((s) => s.ids));
assert.equal(ids.size, 104);
assert.equal(
  sources.reduce((n, s) => n + s.ids.length, 0),
  109,
);
assert.deepEqual(issues.map((i) => i.id).sort(), [...ids].sort());
if (raw)
  assert.deepEqual(
    fs
      .readdirSync(raw)
      .filter((s) => /^frontend-issues.*\.html$/i.test(s))
      .sort(),
    sources.map((s) => s.file).sort(),
  );
for (const source of sources) {
  const keys = issues.flatMap((i) =>
    i.criteria.filter((c) => c.batch === source.batch && c.check.trim()).map(() => i.id),
  );
  assert.deepEqual(keys.sort(), source.ids, 'Incomplete or duplicate acceptance criteria for ' + source.file);
  if (raw)
    assert.equal(hash(path.join(raw, source.file)), source.sha256, 'Review changed report ' + source.file);
}
const key = (c) => [c.id, c.tool, c.label].join('|');
assert.equal(expected.length, 107, 'Review changed case count');
assert.equal(review.ids.length, 14);
assert.equal(new Set(review.ids).size, 14);
for (const id of review.ids)
  assert(
    expected.some((c) => c.id === id),
    'Missing review case ' + id,
  );
const originalReview = option('--review');
if (originalReview) assert.equal(hash(originalReview), review.sha256, 'Review the changed follow-up report');
assert.equal(new Set(expected.map(key)).size, expected.length);
assert(expected.every((c) => ids.has(c.id)));
assert.equal(issues.filter((i) => i.baseline === 'R').length, 39);
for (const i of issues) {
  assert(i.title.trim() && ['R', 'V', 'S', 'E', 'D', 'P'].includes(i.baseline), i.id);
  const covered = expected.some((c) => c.id === i.id);
  assert(covered, 'Missing direct regression ' + i.id);
  if (!['R', 'V'].includes(i.baseline)) assert(i.next?.trim(), 'Missing follow-up ' + i.id);
  for (const script of i.browsers || []) assert(fs.existsSync(path.join('scripts', script)), script);
}
console.log(
  'Inventory OK: 109 entries, 104 unique IDs, 107 directed cases for all 104 IDs required, including the original 39 regressions. ' +
    (raw ? 'Original reports verified.' : 'Using committed snapshot.'),
);
if (argv.includes('--inventory')) process.exit(0);
const folder = path.resolve(option('--out') || 'issue-results');
fs.mkdirSync(folder, { recursive: true });
const dist = path.resolve(process.env.PLANNER_BROWSER_DIST || 'dist/digital-twin-ui');
const main = path.join(dist, 'main.js');
assert(fs.existsSync(main), 'Build the development application first');
const chunks = () =>
  fs
    .readdirSync(dist)
    .filter((name) => name.endsWith('.js'))
    .sort();
function buildHash() {
  const h = createHash('sha256');
  for (const name of chunks()) h.update(name).update(hash(path.join(dist, name)));
  return h.digest('hex');
}
const newestChunk = Math.max(...chunks().map((file) => fs.statSync(path.join(dist, file)).mtimeMs));
const inputs = fs
  .readdirSync('src', { recursive: true })
  .filter((name) => /\.(ts|html|scss|css|json)$/.test(name))
  .map((name) => path.join('src', name));
for (const file of [...inputs, 'angular.json', 'package-lock.json']) {
  assert(fs.statSync(file).mtimeMs <= newestChunk, 'Stale build. Rebuild after changing ' + file);
}
const digest = buildHash();
let failed = false;
function run(file, ...args) {
  const r = spawnSync(
    process.execPath,
    file === 'verify-gis-task-workflow.cjs'
      ? ['--test', '--test-reporter=tap', 'scripts/' + file]
      : [path.join(__dirname, file), ...args],
    {
      env: { ...process.env, PLANNER_BROWSER_DIST: dist },
      encoding: 'utf8',
      timeout: 540000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );
  fs.writeFileSync(path.join(folder, file + '.log'), (r.stdout || '') + (r.stderr || ''));
  if (r.error) throw r.error;
  if (r.status !== 0) {
    failed = true;
    console.error(
      file,
      r.stderr || '',
      r.stdout
        ?.split('\n')
        .filter((l) => /FAIL|ERROR/.test(l))
        .join('\n'),
    );
  } else console.log(file, 'PASS');
  return r.stdout;
}
const load = (name) => JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));
for (const name of ['probes.json', 'extra-browser.json', 'review-browser.json'])
  fs.writeFileSync(path.join(folder, name), '[]');
if (!passedTests) passedTests = passingTests(run('verify-gis-task-workflow.cjs'));
run('probe.cjs', path.join(folder, 'probes.json'));
const ap = JSON.parse(run('check-ap-build.cjs', 'candidate', folder));
assert.equal(ap.status, 'PASS', 'F01 failed on this build');
run('extra-browser.cjs', folder);
run('review-browser.cjs', folder);
const cases = [
  ...workflowTests.map((c) => ({ ...c, status: passedTests.has(c.label) ? 'PASS' : 'FAIL' })),
  ...load('review-browser.json').map((c) => ({ ...c, tool: 'review-browser.cjs' })),
  ...load('probes.json'),
  ...load('extra-browser.json').map((c) => ({ ...c, tool: 'extra-browser.cjs' })),
];
assert.deepEqual(cases.map(key).sort(), expected.map(key).sort(), 'Changed, missing or duplicate cases');
assert.equal(buildHash(), digest, 'Build changed during run');
const rows = issues.map(({ id, title, baseline }) => {
  const checks = cases.filter((c) => c.id === id);
  assert(checks.length, 'No executed checks for ' + id);
  const status = checks.every((c) => c.status === 'PASS') ? 'PASS' : 'FAIL';
  return { id, title, baseline, status, cases: checks.length };
});
const failures = rows.filter((r) => r.status === 'FAIL').map((r) => r.id);
const passed = rows.filter((r) => r.status === 'PASS' && r.baseline === 'R').length;
const report = {
  time: new Date().toISOString(),
  build: digest,
  originalReportsVerified: !!raw,
  linkedUnitTestsVerified: !!tapPath,
  followUp: {
    originalVerified: !!originalReview,
    passed: rows.filter((row) => review.ids.includes(row.id) && row.status === 'PASS').map((row) => row.id),
    ids: review.ids,
  },
  ap,
  passed,
  failures,
  directedPassed: rows.length - failures.length,
  rows,
  checks: cases.map(({ id, label, tool, status }) => ({ id, label, tool, status })),
};
fs.writeFileSync(path.join(folder, 'scan.json'), JSON.stringify(report, null, 2) + '\n');
console.log(
  'F01 browser ' +
    ap.status +
    ', ' +
    cases.length +
    ' checks, ' +
    report.directedPassed +
    '/104 direct, ' +
    report.followUp.passed.length +
    '/14 follow-up issues, ' +
    passed +
    '/39 reproduced issues passed. Failing IDs: ' +
    failures.join(' '),
);
if (failed || failures.length) process.exitCode = 1;
