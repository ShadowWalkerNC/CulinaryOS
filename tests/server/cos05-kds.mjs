// Rust creates a temporary site with a cook, a counter server, and one sent order.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const { build } = require('esbuild');
const [origin, site] = process.argv.slice(2);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const root = fileURLToPath(new URL('../../', import.meta.url));
const lines = createInterface({ input: process.stdin });
const replies = lines[Symbol.asyncIterator]();
async function signal(command) {
  console.log(command);
  assert.equal((await replies.next()).value, 'ok');
}
const other = '00000000-0000-0000-0000-000000000009';
const paths = ['tickets', '86-items', '86', 'pacing'];
async function login(pin) {
  const r = await fetch(origin + '/v1/auth/pin-login', { method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
  assert.equal(r.status, 200);
  return (await r.json()).data;
}
const cook = await login('8282');
const counter = await login('7373');
const failures = [];
async function checkReads(label, staff, tenant, expected) {
  for (const name of paths) {
    const r = await fetch(origin + '/v1/kds/' + name, { redirect: 'error', headers: {
      ...(staff && { Authorization: 'Bearer ' + staff.token }),
      ...(tenant && { 'X-Tenant-Id': tenant }),
    } });
    const { data, summary } = await r.json();
    const row = Array.isArray(data) ? data[0] : data;
    console.error(label, name, r.status, row ? Object.keys(row).sort().join(',') : 'no data');
    if (r.status !== expected || (expected !== 200 && data !== undefined)) failures.push(label + '/' + name);
    if (expected !== 200) continue;
    if (name === 'tickets') {
      assert.equal(data.length, 1);
      assert.equal(row.tenant_id, site);
    } else if (name === 'pacing') {
      assert.equal(data.length, 1);
      assert.equal(row.orderId, 'test-check');
      assert.equal(summary.activeTickets, 1);
      assert.equal(row.c1ElapsedSeconds, summary.longestWaitSeconds);
    } else {
      assert.equal(data.length, 1);
      assert.equal(row.id, 'item-margherita');
      assert.equal(row.available, false);
    }
  }
}
await signal('snapshot');
await checkReads('cook', cook, site, 200);
await checkReads('counter', counter, site, 403);
await checkReads('wrong-site', cook, other, 403);
await checkReads('missing-site', cook, null, 403);
await checkReads('anonymous', null, site, 401);
await signal('unchanged');

const bundle = await build({
  absWorkingDir: root, entryPoints: ['apps/kds/src/main.tsx'], bundle: true,
  write: false, jsx: 'automatic', loader: { '.css': 'empty' },
  alias: Object.fromEntries(['auth','shared','ui'].map(p => ['@culinaryos/'+p, root+'packages/'+p+'/src/index.ts'])),
  define: { 'import.meta.env': JSON.stringify({ VITE_API_URL: '/', VITE_TENANT_ID: other }),
    'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({ executablePath: process.env.COS02_CHROME, headless: true });
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  const errors = [], calls = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => console.error('KDS', new URL(r.url()).pathname, r.status()));
  page.on('request', r => {
    if (new URL(r.url()).pathname.startsWith('/v1/kds/')) calls.push(r);
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/kds/')) return route.fulfill({
      contentType: 'text/html', body: '<div id="root"></div>',
    });
    return url.pathname.startsWith('/v1/') ? route.continue() : route.abort();
  });
  // Simulate a POS session on the same origin. It must never become the KDS identity.
  const pos = JSON.stringify({ userId: counter.userId, role: 'owner', tenantId: site, accessToken: counter.token });
  await page.goto(origin + '/kds/station/all');
  await page.evaluate(value => localStorage.setItem('culinaryos_session', value), pos);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const pin = page.getByLabel('Kitchen PIN');
  await pin.waitFor({ timeout: 2000 }).catch(() => failures.push('missing kitchen sign-in'));
  if (calls.length) failures.push('station requests before sign-in');
  assert.deepEqual(failures, []);
  async function signIn(value) {
    await pin.fill(value);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  }
  await signal('snapshot');
  // No POS or prior credentials. BrowserRouter must preserve the KDS base.
  const fresh = await browser.newPage({ serviceWorkers: 'block' });
  fresh.setDefaultTimeout(6000);
  fresh.on('pageerror', e => errors.push(e.message));
  await fresh.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/kds/') return route.fulfill({
      contentType: 'text/html', body: '<div id="root"></div>',
    });
    return url.pathname.startsWith('/v1/') ? route.continue() : route.abort();
  });
  await fresh.goto(origin + '/kds/');
  await fresh.addScriptTag({ content: bundle.outputFiles[0].text });
  await fresh.waitForURL(origin + '/kds/station/expo');
  const freshPin = fresh.getByLabel('Kitchen PIN');
  await freshPin.fill('8282');
  await fresh.getByRole('button', { name: 'Sign in', exact: true }).click();
  await fresh.getByText('Bump Ticket', { exact: true }).waitFor();
  assert.ok(await fresh.evaluate(() => !localStorage.getItem('culinaryos_session')));
  console.error('Cold /kds/ → /kds/station/expo, cook ticket visible without POS');
  await fresh.close();
  await signIn('7373');
  await page.getByText('Kitchen access denied.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Bump Ticket').count(), 0);
  await page.route('**/v1/kds/tickets', route => route.continue({
    headers: { ...route.request().headers(), 'x-tenant-id': other },
  }), { times: 1 });
  const denied = page.waitForResponse(r => r.url().endsWith('/v1/kds/tickets'));
  await signIn('8282');
  assert.equal((await denied).status(), 403);
  await page.getByText('Kitchen access denied.', { exact: true }).waitFor();
  assert.equal(await page.getByText('Bump Ticket').count(), 0);
  calls.length = 0;
  await signIn('8282');
  const bump = page.getByText('Bump Ticket', { exact: true });
  await bump.waitFor();
  assert.equal(new URL(page.url()).pathname, '/kds/station/all');
  await page.getByTitle('86 Item Manager').click();
  await page.getByText(/Margherita/i).first().waitFor();
  await page.getByLabel('Close 86 board').click();
  assert.ok(calls.length >= 4 && calls.every(r => {
    const h = r.headers();
    return h['x-tenant-id'] === site && h.authorization && h.authorization !== 'Bearer ' + counter.token;
  }));
  await page.getByRole('button', { name: 'Lock kitchen' }).click();
  await pin.waitFor();
  assert.equal(await bump.count(), 0);
  await signIn('8282');
  await bump.waitFor();
  await signal('unchanged');
  await signal('revoke');
  await signal('snapshot');
  await checkReads('revoked', cook, site, 401);
  await pin.waitFor();
  assert.equal(await bump.count(), 0);
  assert.deepEqual(failures, []);
  await signal('unchanged');
  await signIn('8282');
  await bump.waitFor();
  const [r] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/bump')), bump.click()]);
  assert.equal(r.status(), 200);
  await bump.waitFor({ state: 'detached' });
  assert.ok(await page.evaluate(value => localStorage.getItem('culinaryos_session') === value, pos));
  assert.deepEqual(errors, []);
} finally {
  lines.close();
  process.stdin.unref();
  await browser.close();
}
