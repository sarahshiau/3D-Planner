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
    run(['--test', ...regressionFiles(false)]);
  },
  'test:browser'() {
    for (const file of regressionFiles(true)) run([file]);
  },
};

const selection = process.argv[2];
const selected = selection
  ? [selection]
  : ['typecheck', 'lint', 'format:check', 'build', 'test', 'test:browser'];
for (const check of selected) {
  if (!Object.hasOwn(checks, check)) {
    console.error(`Unknown quality check ${check}`);
    process.exit(1);
  }
  console.log(`\n${check}`);
  checks[check]();
}
