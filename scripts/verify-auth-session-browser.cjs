const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { startEditorServer, stopEditorServer } = require('./verify-gis-task-workflow-browser.cjs');

let browser, origin;
before(async () => {
  origin = await startEditorServer();
  browser = await chromium.launch({ executablePath: process.env.CHROME_EXECUTABLE });
});
after(async () => {
  await browser?.close();
  stopEditorServer();
});

async function fixture(t) {
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  const api = { calls: [], login: 200, history: 200, other: 200, sessionId: 'fresh' };
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith('/api/')) return url.origin === origin ? route.continue() : route.abort();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    api.calls.push(url.pathname);
    const endpoint = url.pathname.split('/')[2];
    if (endpoint === 'login') return route.fulfill({ status: api.login, headers, json: api.login === 200
      ? { sessionId: api.sessionId, license: { enable_add_delete: 1, enable_cellular: 1 } } : {} });
    if (endpoint === 'history') {
      await api.holdHistory;
      return route.fulfill({ status: api.history, headers, json: { history: [{ taskName: 'My project', taskId: 'sample' }] } });
    }
    return route.fulfill({ status: api.other, headers, json: {} });
  });
  await page.goto(origin + '/login');
  await page.locator('app-login').waitFor({ state: 'attached' });
  return { page, api };
}

async function remember(page) {
  await page.evaluate(() => {
    localStorage.setItem('son_auth_state', JSON.stringify({ userId: 'planner', sessionId: 'old' }));
    localStorage.setItem('son_session', 'old');
    localStorage.setItem('sessionId', 'old');
  });
}

async function signIn(page) {
  await page.locator('input[name=userId]').fill('planner');
  await page.locator('input[name=key]').fill('fixture');
  await page.locator('button[type=submit]').click();
}

async function expectExpired(page) {
  await page.waitForURL(origin + '/login', { timeout: 5000 });
  await page.locator('.login-panel .error').waitFor({ timeout: 5000 });
  assert.match(await page.locator('.login-panel .error').innerText(), /登入已逾時|登入已失效/);
  assert.equal(await page.locator('app-top-bar, app-new-project').count(), 0);
  assert.equal(await page.evaluate(() => !window.__sonSession &&
    ['son_auth_state', 'son_session', 'sessionId', 'session', '__sonSession'].every(k => !localStorage.getItem(k))), true);
}

test('the root always opens login without sending a saved session or auto-submitting credentials', async t => {
  const { page, api } = await fixture(t);
  await remember(page);
  await page.goto(origin + '/');
  await page.locator('app-login, app-new-project').first().waitFor({ state: 'attached' });
  assert.equal(new URL(page.url()).pathname, '/login');
  assert.deepEqual(api.calls, []);
});

test('a restored session must pass the history request before the project page is displayed', async t => {
  const { page, api } = await fixture(t);
  await remember(page);
  api.history = 401;
  let release;
  api.holdHistory = new Promise(resolve => { release = resolve; });
  const request = page.waitForRequest('**/api/history/planner/old');
  await page.goto(origin + '/project/new', { waitUntil: 'domcontentloaded' });
  await request;
  try {
    assert.equal(await page.locator('app-new-project, app-top-bar').count(), 0);
  } finally {
    release();
  }
  await expectExpired(page);
  api.history = 200;
  await signIn(page);
  await page.getByText('My project').waitFor();
  await page.reload();
  await page.getByText('My project').waitFor();
  assert.deepEqual(api.calls, ['/api/history/planner/old', '/api/login', '/api/history/planner/fresh', '/api/history/planner/fresh']);
});

test('a bookmarked protected page cannot open with an expired session', async t => {
  const { page, api } = await fixture(t);
  await remember(page);
  api.history = api.other = 401;
  await page.goto(origin + '/result');
  await expectExpired(page);
});

test('login failures stay on the form, and a protected 401 after idle asks for login again', async t => {
  const { page, api } = await fixture(t);
  for (const [status, message] of [[401, '帳號或密碼錯誤'], [500, '登入失敗，請稍後再試']]) {
    api.login = status;
    await signIn(page);
    await page.getByText(message, { exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
  }
  api.login = 200;
  await signIn(page);
  await page.getByText('My project').waitFor();
  api.other = 401;
  await page.getByRole('button', { name: '新增專案' }).click();
  await expectExpired(page);
  await page.reload();
  assert.equal(await page.locator('.login-panel .error').count(), 0);
  await page.goto(origin + '/project/new');
  await page.waitForURL(origin + '/login');
  assert.equal(api.calls.filter(url => url.startsWith('/api/history/')).length, 1);
});

test('permission and server errors are not reported as expired sessions or empty lists', async t => {
  const { page, api } = await fixture(t);
  await remember(page);
  for (const status of [403, 500]) {
    api.history = status;
    await page.goto(origin + '/project/new');
    await page.getByText('無法載入專案清單，請稍後重試。').waitFor({ timeout: 5000 });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.son_auth_state).sessionId), 'old');
  }
});

test('returning to an idle tab checks the session before the next edit', async t => {
  const { page, api } = await fixture(t);
  await signIn(page);
  await page.getByText('My project').waitFor();
  api.other = 401;
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expectExpired(page);
  assert.deepEqual(api.calls, ['/api/login', '/api/history/planner/fresh', '/api/taskList/planner/fresh']);
});

test('an expired edit request leaves the login form usable and preserves a newer session in another tab', async t => {
  const { page, api } = await fixture(t);
  await signIn(page);
  await page.getByText('My project').waitFor();
  const other = await page.context().newPage();
  await other.goto(origin + '/login');
  api.sessionId = 'newer';
  await signIn(other);
  await other.getByText('My project').waitFor();
  api.other = 401;
  await page.getByTitle('編輯', { exact: true }).click();
  await page.locator('.login-panel .error').waitFor({ timeout: 5000 });
  await page.locator('input[name=userId]').click({ timeout: 3000 });
  assert.equal(await page.evaluate(() => window.__sonSession), undefined);
  assert.equal(await other.evaluate(() => JSON.parse(localStorage.son_auth_state).sessionId), 'newer');
});
