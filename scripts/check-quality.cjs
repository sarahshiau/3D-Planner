const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');

function run(args) {
  const { status, error, signal } = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (error || signal) console.error(error ?? `Process stopped by ${signal}`);
  if (status !== 0) process.exit(status ?? 1);
}

function bin(packageName, name) {
  const manifest = require.resolve(`${packageName}/package.json`);
  const { bin } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  return path.resolve(path.dirname(manifest), typeof bin === 'string' ? bin : bin[name]);
}

function regressionFiles(browser) {
  return fs
    .readdirSync(__dirname)
    .filter((file) => /^verify-.*\.cjs$/.test(file) && file.endsWith('-browser.cjs') === browser)
    .sort()
    .map((file) => path.join('scripts', file));
}

function format(flag) {
  run([
    bin('prettier'),
    flag,
    'src/app/features/planner/**/*.ts',
    'scripts/check-quality.cjs',
    'scripts/issue-audit/*.cjs',
    'scripts/verify-result-sidebar.cjs',
    'eslint.config.mjs',
    '.prettierrc.json',
    'package.json',
    'tsconfig*.json',
  ]);
}

const checks = {
  typecheck() {
    run([bin('typescript', 'tsc'), '-p', 'tsconfig.app.json', '--noEmit']);
    run([bin('@angular/compiler-cli', 'ngc'), '-p', 'tsconfig.app.json', '--noEmit']);
  },
  lint() {
    run([bin('eslint', 'eslint'), 'src', 'scripts', 'eslint.config.mjs', '--max-warnings', '0']);
  },
  'format:check'() {
    format('--check');
  },
  format() {
    format('--write');
  },
  build() {
    run([bin('@angular/cli', 'ng'), 'build', '--configuration', 'development', '--progress=false']);
  },
  test() {
    run(['--test', '--test-reporter=tap', ...regressionFiles(false)]);
  },
  'check:issues'() {
    run(['scripts/issue-audit/check.cjs']);
  },
  'test:browser'() {
    const all = regressionFiles(true);
    if (!all.length) throw new Error('No browser suites found');
    // Each matrix job takes one residue class of the same sorted suite list.
    const shard = process.env.BROWSER_SHARD ?? '1/1';
    const [part, count] = shard.split('/').map(Number);
    if (!/^[1-9][0-9]*\/[1-9][0-9]*$/.test(shard) || part > count || count > all.length) {
      throw new Error('Invalid BROWSER_SHARD: ' + shard);
    }
    const suites = all.filter((_, i) => i % count === part - 1);
    console.log('Browser shard ' + shard + ': ' + suites.length + ' of ' + all.length);
    const failed = [];
    for (const file of suites) {
      console.log('Running ' + file);
      const result = spawnSync(process.execPath, [file], {
        cwd: root,
        stdio: 'inherit',
        timeout: 10 * 60 * 1000,
      });
      if (result.status !== 0) {
        failed.push(file);
        console.error(file, result.error ?? result.signal ?? result.status);
      }
    }
    console.log('Browser suites passed: ' + (suites.length - failed.length) + '/' + suites.length);
    if (failed.length) throw new Error('Browser failures: ' + failed.join(', '));
  },
};

const selection = process.argv[2];
const selected = selection
  ? [selection]
  : ['typecheck', 'lint', 'format:check', 'build', 'test', 'check:issues', 'test:browser'];
for (const check of selected) {
  if (!Object.hasOwn(checks, check)) {
    console.error(`Unknown quality check ${check}`);
    process.exit(1);
  }
  console.log(`\n${check}`);
  checks[check]();
}
