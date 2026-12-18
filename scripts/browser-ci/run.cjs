const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { createInterface } = require('node:readline');
const { suite, validateSuite } = require('./suites.cjs');
const { redact, writeReport } = require('./report.cjs');

const root = path.resolve(__dirname, '../..');
const now = () => new Date().toISOString();

function stopTree(child) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } else {
      // Each script is the leader of its own process group, including Chromium.
      process.kill(-child.pid, 'SIGKILL');
    }
  } catch (error) {
    if (error.code !== 'ESRCH' && child.exitCode === null) child.kill('SIGKILL');
  }
}

async function execute(dir, task, timeoutMs = 300000) {
  const { key, file, args } = task;
  const log = 'logs/' + key + '.log';
  const logPath = path.join(dir, log);
  const startedAt = now();
  const started = Date.now();
  const browser = key !== 'build';
  const env = { ...process.env, NG_CLI_ANALYTICS: 'false' };
  delete env.NODE_TEST_CONTEXT;
  if (browser) env.PLANNER_CI_SCREENSHOT = path.join(dir, 'screenshots', key + '-failure');
  const label = [key, file, ...args].join(' ');
  console.log('Starting ' + label);
  fs.writeFileSync(logPath, startedAt + ' ' + redact(label) + '\n');
  const child = spawn(process.execPath, [file, ...args], {
    cwd: root,
    env,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: browser ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
  });
  let timedOut = false;
  let killTimer;
  let lastError = '';
  let cause = '';
  const append = (text) => fs.appendFileSync(logPath, text + '\n');
  for (const [tag, stream] of [
    ['stdout', child.stdout],
    ['stderr', child.stderr],
  ]) {
    createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => {
      const clean = redact(line);
      append('[' + tag + '] ' + clean);
      if (tag === 'stderr' && clean.trim()) lastError = clean.trim();
      if (!cause && /error\b|^not ok|^✖|timed out|timeout exceeded/i.test(clean)) cause = clean.trim();
    });
  }
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      timedOut = true;
      append('Timed out after ' + timeoutMs + ' ms.');
      if (!child.connected) return stopTree(child);
      killTimer = setTimeout(() => stopTree(child), 5000);
      child.on('message', (message) => {
        if (message === 'captured') stopTree(child);
      });
      child.send('timeout', (error) => {
        if (error) stopTree(child);
      });
    }, timeoutMs);
    child.on('error', (error) => {
      cause = redact(error.message);
      append(cause);
    });
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      resolve({ exitCode, signal });
    });
  });
  const durationMs = Date.now() - started;
  const status = timedOut ? 'timeout' : outcome.exitCode === 0 ? 'passed' : 'failed';
  const reason = timedOut
    ? '超過 ' + timeoutMs / 1000 + ' 秒執行限制'
    : (cause || lastError || 'Process stopped: ' + (outcome.signal || outcome.exitCode)).slice(0, 500);
  const screenshots = fs
    .readdirSync(path.join(dir, 'screenshots'))
    .filter((file) => file.startsWith(key + '-failure-') && file.endsWith('.png'))
    .sort()
    .map((file) => 'screenshots/' + file);
  const result = { ...task, status, startedAt, durationMs, ...outcome, log, screenshots };
  if (status !== 'passed') {
    result.reason = reason;
    if (browser && !screenshots.length)
      result.evidenceNote = '沒有可擷取的頁面或截圖未完成，請查閱執行紀錄。';
  }
  const end = now() + ' ' + key + ' ' + status + ' (' + durationMs + ' ms, exit ' + outcome.exitCode + ')';
  append(end);
  console.log(end);
  return result;
}

function metadata() {
  let commit = process.env.GITHUB_SHA;
  if (!commit) {
    try {
      commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    } catch {
      commit = 'unknown';
    }
  }
  return {
    commit,
    startedFrom: process.env.GITHUB_REF || 'local',
    event: process.env.GITHUB_EVENT_NAME || 'local',
    runId: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    platform: os.platform(),
    arch: os.arch(),
    node: process.version,
    playwright: require('../../package-lock.json').packages['node_modules/playwright'].version,
    api: 'mock',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

async function run(mode, dir, tasks = suite(mode), timeoutMs) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir); // Never mix files from different attempts.
  for (const sub of ['logs', 'screenshots']) fs.mkdirSync(path.join(dir, sub));
  console.log('Report: ' + dir);
  const report = {
    mode,
    startedAt: now(),
    environment: metadata(),
    results: tasks.map((task) => ({ ...task, status: 'not_run', screenshots: [] })),
  };
  let ok = false;
  try {
    validateSuite();
    if (process.env.PLANNER_SETUP_LOG && fs.existsSync(process.env.PLANNER_SETUP_LOG)) {
      report.setupLog = 'logs/setup.log';
      fs.writeFileSync(
        path.join(dir, report.setupLog),
        redact(fs.readFileSync(process.env.PLANNER_SETUP_LOG, 'utf8')),
      );
    }
    if (process.env.PLANNER_SETUP_STATUS && process.env.PLANNER_SETUP_STATUS !== 'success') {
      throw new Error('CI 環境安裝失敗，請檢查安裝紀錄。');
    }
    report.build = await execute(
      dir,
      { key: 'build', file: 'scripts/check-quality.cjs', args: ['build'] },
      900000,
    );
    if (report.build.status !== 'passed') throw new Error('Angular 建置失敗，請檢查建置紀錄。');
    const browser = await require('playwright').chromium.launch({
      executablePath: process.env.CHROME_EXECUTABLE,
    });
    try {
      report.environment.chromium = browser.version();
    } finally {
      await browser.close();
    }
    for (const [index, task] of tasks.entries()) {
      report.results[index] = await execute(dir, task, timeoutMs);
    }
    ok = tasks.length > 0 && report.results.every((test) => test.status === 'passed');
  } catch (error) {
    report.error = redact(error.message);
    console.error(report.error);
  } finally {
    report.finishedAt = now();
    console.log(writeReport(dir, report));
  }
  return ok;
}

if (require.main === module) {
  const mode = process.argv[2];
  const dir =
    process.env.PLANNER_CI_OUTPUT || path.join(root, 'browser-regression-results', mode + '-' + Date.now());
  run(mode, path.resolve(dir))
    .then((ok) => {
      if (!ok) process.exitCode = 1;
    })
    .catch((error) => {
      console.error(redact(error.message));
      process.exitCode = 1;
    });
}

module.exports = { execute, run };
