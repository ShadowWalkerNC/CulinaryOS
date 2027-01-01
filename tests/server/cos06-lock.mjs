// Only called by the opt-in Rust fixture, using two disposable site routers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = require('esbuild');
const [origin, site] = process.argv.slice(2);
const second = process.env.COS06_SECOND_ORIGIN;
for (const url of [origin, second]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.notEqual(origin, second);
const root = fileURLToPath(new URL('../../', import.meta.url));
const lines = createInterface({ input: process.stdin });
const replies = lines[Symbol.asyncIterator]();
async function signal(command) {
  console.log(command);
  assert.equal((await replies.next()).value, 'ok');
}

const revoke = '/v1/kds/session/revoke';
const tickets = '/v1/kds/tickets';
const order = '/v1/orders/test-check';
async function login(base, pin) {
  const res = await fetch(base + '/v1/auth/pin-login', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }),
  });
  assert.equal(res.status, 200);
  return (await res.json()).data;
}
async function check(label, user, path, expected, method = 'GET', base = origin, tenant = user?.tenantId) {
  const res = await fetch(base + path, {
    method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000),
    headers: {
      ...(user && { Authorization: 'Bearer ' + user.token }),
      ...(tenant && { 'X-Tenant-Id': tenant }),
    },
  });
  console.error(label, method, path, res.status);
  assert.equal(res.status, expected);
  const { data } = await res.json();
  if (expected !== 200) assert.ok(data === undefined);
  return data;
}
const pos = await login(origin, '7373');
const peer = await login(origin, '8282');
const remote = await login(second, '8282');
assert.equal(peer.tenantId, site);
assert.notEqual(remote.tenantId, site);
const posSession = JSON.stringify({ userId: pos.userId, tenantId: site, accessToken: pos.token });
const bundle = await build({
  absWorkingDir: root, entryPoints: ['apps/kds/src/main.tsx'], bundle: true,
  write: false, jsx: 'automatic', loader: { '.css': 'empty' },
  alias: Object.fromEntries(['auth','shared','ui'].map(p => ['@culinaryos/'+p, root+'packages/'+p+'/src/index.ts'])),
  define: { 'import.meta.env': JSON.stringify({ VITE_API_URL: '/', VITE_TENANT_ID: remote.tenantId }),
    'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({ executablePath: process.env.COS02_CHROME, headless: true });
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/kds/station/all') return route.fulfill({
      contentType: 'text/html', body: '<div id="root"></div>',
    });
    return url.pathname.startsWith('/v1/') ? route.continue() : route.abort();
  });
  await page.goto(origin + '/kds/station/all');
  await page.evaluate(s => localStorage.setItem('culinaryos_session', s), posSession);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const pin = page.getByLabel('Kitchen PIN');
  const bump = page.getByText('Bump Ticket', { exact: true });
  const lock = page.getByRole('button', { name: 'Lock kitchen' });
  async function signIn() {
    await pin.fill('8282');
    const [res] = await Promise.all([
      page.waitForResponse(r => r.url().endsWith('/v1/auth/pin-login')),
      page.getByRole('button', { name: 'Sign in', exact: true }).click(),
    ]);
    assert.equal(res.status(), 200);
    const user = (await res.json()).data;
    assert.ok(user.token && user.token !== peer.token && user.userId === peer.userId);
    await bump.waitFor();
    return user;
  }

  await signal('snapshot');
  const first = await signIn();
  const [ticket] = await check('before lock', first, tickets, 200);
  const action = tickets + '/' + encodeURIComponent(ticket.id) + '/bump';
  await check('no bearer', null, revoke, 401, 'POST', origin, site);
  await check('POS cannot revoke', pos, revoke, 403, 'POST');
  await check('wrong site', first, revoke, 403, 'POST', origin, remote.tenantId);
  await check('missing site', first, revoke, 403, 'POST', origin, null);
  await check('other router', first, revoke, 401, 'POST', second, remote.tenantId);
  await check('still active', first, tickets, 200);
  const [revoked] = await Promise.all([
    page.waitForResponse(r => r.url() === origin + revoke), lock.click(),
  ]);
  assert.equal(revoked.status(), 200);
  assert.equal(revoked.request().method(), 'POST');
  assert.ok(revoked.request().headers().authorization === 'Bearer ' + first.token);
  assert.equal((await revoked.json()).data.revoked, true);
  await page.getByText('Kitchen locked. Server sign-out confirmed.', { exact: true }).waitFor();
  assert.equal(await bump.count(), 0);
  await check('locked read', first, tickets, 401);
  await check('locked write', first, action, 401, 'PATCH');
  await check('locked identity', first, '/v1/auth/me', 401);
  await check('repeat lock', first, revoke, 401, 'POST');
  assert.equal((await check('same cook, different session', peer, tickets, 200))[0].id, ticket.id);
  assert.equal((await check('other site', remote, tickets, 200, 'GET', second))[0].tenant_id, remote.tenantId);
  const saved = await check('POS still active', pos, order, 200);
  assert.deepEqual([saved.totalCents, saved.paidCents], [1516, 0]);
  assert.ok(await page.evaluate(s => localStorage.getItem('culinaryos_session') === s, posSession));
  await signal('unchanged');

  await signal('snapshot');
  const offline = await signIn();
  let attempts = 0;
  await page.route(origin + revoke, route => { attempts++; return route.abort('internetdisconnected'); });
  await lock.click();
  await page.getByText('Kitchen locked locally. Server sign-out unconfirmed.', { exact: true }).waitFor();
  assert.equal(await bump.count(), 0);
  assert.equal(attempts, 1);
  await check('blocked request left bearer active', offline, tickets, 200);
  // Explicit fixture cleanup. The client never guesses success or queues a retry.
  await check('fixture revoke', offline, revoke, 200, 'POST');
  await check('fixture revoke confirmed', offline, tickets, 401);
  await signal('unchanged');

  await check('other session bump', peer, action, 200, 'PATCH');
  assert.equal((await check('POS after bump', pos, order, 200)).paidCents, 0);
  assert.equal((await check('other site unaffected', remote, tickets, 200, 'GET', second)).length, 1);
  assert.equal(attempts, 1);
  assert.deepEqual(errors, []);
} finally {
  lines.close();
  process.stdin.unref();
  await browser.close();
}
