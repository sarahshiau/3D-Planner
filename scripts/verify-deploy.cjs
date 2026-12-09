const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const gitBash = process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe');
const bash = process.env.BASH_EXECUTABLE || (process.platform === 'win32' && gitBash && fs.existsSync(gitBash) ? gitBash : 'bash');
const build = 'build -t 3d-planner-ui .';
const list = 'container ls -aq --filter name=^/3d-planner-ui$';
const stop = 'stop 3d-planner-ui';
const remove = 'rm 3d-planner-ui';
const run = 'run -d --name 3d-planner-ui --restart unless-stopped -p 4123:80 3d-planner-ui';

function deploy({ failure = '', container = 'old:running' } = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'planner-deploy-'));
  const files = Object.fromEntries(['sudo', 'docker', 'commands', 'container'].map(name => [name, path.join(folder, name)]));
  const shellPath = location => location.replace(/\\/g, '/');
  try {
    fs.writeFileSync(files.sudo, '#!/bin/bash\nexec "$@"\n', { mode: 0o755 });
    fs.writeFileSync(files.docker, `#!/bin/bash
printf '%s\\n' "$*" >> "$DEPLOY_TEST_CALLS"
if [ "$DEPLOY_TEST_FAILURE" = "$1" ]; then exit 17; fi
case "$1" in
  build|ps) exit 0 ;;
  container) if [ -f "$DEPLOY_TEST_STATE" ]; then echo old-id; fi ;;
  stop) test -f "$DEPLOY_TEST_STATE" && printf '%s' old:stopped > "$DEPLOY_TEST_STATE" ;;
  rm) rm "$DEPLOY_TEST_STATE" ;;
  run) test ! -f "$DEPLOY_TEST_STATE" && printf '%s' new:running > "$DEPLOY_TEST_STATE" ;;
  *) exit 99 ;;
esac
`, { mode: 0o755 });
    if (container) fs.writeFileSync(files.container, container);

    const result = spawnSync(bash, [
      '-c', 'fixture=$(cd "$1" && pwd) && PATH="$fixture:$PATH" bash ./deploy.sh', 'deploy-test', shellPath(folder),
    ], {
      cwd: root,
      env: {
        ...process.env,
        DEPLOY_TEST_FAILURE: failure,
        DEPLOY_TEST_CALLS: shellPath(files.commands),
        DEPLOY_TEST_STATE: shellPath(files.container),
      },
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.ifError(result.error);
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      calls: fs.readFileSync(files.commands, 'utf8').trim().split(/\r?\n/),
      container: fs.existsSync(files.container) ? fs.readFileSync(files.container, 'utf8') : '',
    };
  } finally {
    for (const file of Object.values(files)) fs.rmSync(file, { force: true });
    fs.rmdirSync(folder);
  }
}

test('a failed image build leaves the running container in place', () => {
  const result = deploy({ failure: 'build' });
  assert.notEqual(result.status, 0);
  assert.deepEqual(result.calls, [build]);
  assert.equal(result.container, 'old:running');
  assert.match(result.stderr, /Docker build failed/);
  assert.doesNotMatch(result.stdout, /Deploy finished/);
});

test('a successful build replaces the container, and first deployments skip removal', () => {
  for (const container of ['old:running', '']) {
    const result = deploy({ container });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, [build, list, ...(container ? [stop, remove] : []), run, 'ps']);
    assert.equal(result.container, 'new:running');
    assert.match(result.stdout, /Deploy finished/);
  }
});

test('a failed container command stops the deploy and reports which step failed', () => {
  const cases = [
    ['container', [build, list], 'old:running', /Docker container lookup failed/],
    ['stop', [build, list, stop], 'old:running', /Docker stop failed/],
    ['rm', [build, list, stop, remove], 'old:stopped', /Docker remove failed/],
    ['run', [build, list, stop, remove, run], '', /Docker run failed/],
    ['ps', [build, list, stop, remove, run, 'ps'], 'new:running', /Docker status check failed/],
  ];
  for (const [failure, calls, container, message] of cases) {
    const result = deploy({ failure });
    assert.notEqual(result.status, 0, failure);
    assert.deepEqual(result.calls, calls, failure);
    assert.equal(result.container, container, failure);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stdout, /Deploy finished/);
  }
});
