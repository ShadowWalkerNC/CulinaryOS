// Driven by the ignored Rust test against a temporary loopback-only store.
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
async function setup(path, body, token) {
  const res = await fetch(origin + '/v1/' + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json', ...(token && {
      Authorization: 'Bearer ' + token, 'X-Tenant-Id': site,
    }) }, body: JSON.stringify(body),
  });
  assert.ok(res.ok, path + ' ' + res.status);
  return (await res.json()).data;
}
await setup('setup/complete', { restaurantName: 'Synthetic', ownerPin: '8492',
  loadSampleData: false, connectSaasDemo: false });
const analyticsOnly = process.argv[4] === 'analytics';
if (!analyticsOnly) {
  const { token } = await setup('auth/pin-login', { pin: '8492' });
  await setup('reports/z-report/close', { managerPin: '8492', actualCashCountedCents: 20000 }, token);
  await setup('drawers/shifts', { shiftId: 'qa-second', openingCents: 1500 }, token);
}

const bundle = await build({
  stdin: { resolveDir: root, loader: 'tsx', contents: `
    import { createRoot } from 'react-dom/client';
    import { MemoryRouter, Routes, Route } from 'react-router-dom';
    import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
    import { StaffView } from './apps/pos/src/views/StaffView';
    import { CheckoutView } from './apps/pos/src/views/CheckoutView';
    import { Station } from './apps/kds/src/pages/Station';
    import { usePOSStore } from './apps/pos/src/lib/store';
    import { useCreateOrder, useAddLineItem, useFireOrder } from './apps/pos/src/lib/queries';
    import { apiHeaders, getPendingDurableQueue, getPosDeviceId } from '@culinaryos/shared';
    window.apiHeaders = apiHeaders;
    const client = new QueryClient();
    window.pending = () => getPendingDurableQueue({ tenantId: window.operatorSite, deviceId: getPosDeviceId() });
    window.setShift = (id, shiftId) => {
      const key = ['order', id];
      const previous = client.getQueryData(key).shiftId;
      client.setQueryData(key, order => ({ ...order, shiftId }));
      return previous;
    };
    function App() {
      const { employee, activeOrderId, setActiveOrder, tenantId } = usePOSStore();
      const create = useCreateOrder(), add = useAddLineItem(), fire = useFireOrder();
      if (!employee) return <StaffView/>;
      window.operatorSite = tenantId;
      if (location.search === '?kds') return <MemoryRouter initialEntries={['/all']}>
        <Routes><Route path="/:stationId" element={<Station/>}/></Routes>
      </MemoryRouter>;
      window.sale = async (seats = [1]) => {
        const { id } = await create.mutateAsync({});
        for (const seat of seats) {
          await add.mutateAsync({ order_id:id, menu_item_id:'item-caesar', name:'Caesar Salad',
            quantity:1, unit_price:1400, station:'cold', seat_number:seat });
        }
        await fire.mutateAsync(id);
        setActiveOrder(id);
        return id;
      };
      return activeOrderId ? <CheckoutView/> : null;
    }
    createRoot(document.querySelector('main')).render(
      <QueryClientProvider client={client}><App/></QueryClientProvider>);
  ` },
  bundle: true, write: false, jsx: 'automatic', loader: { '.css': 'empty' },
  alias: Object.fromEntries(['auth','shared','ui'].map(p => ['@culinaryos/'+p, root+'packages/'+p+'/src/index.ts'])),
  define: { 'import.meta.env': JSON.stringify({
    VITE_API_URL: '/', VITE_TENANT_ID: '00000000-0000-0000-0000-000000000001',
  }), 'process.env.NODE_ENV': '"production"' },
});
const browser = await chromium.launch({ executablePath: process.env.COS02_CHROME, headless: true });
const errors = [];
async function station(kind, pin, prepare) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || /hardware|drawer/.test(url.pathname)) return route.abort();
    if (url.pathname === '/cos02') return route.fulfill({ contentType: 'text/html', body: '<main></main>' });
    return route.continue();
  });
  page.on('response', r => console.error(kind, r.request().method(), new URL(r.url()).pathname, r.status()));
  await prepare?.(page);
  await page.goto(origin + '/cos02?' + kind);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.waitForSelector('button');
  await page.keyboard.type(pin, { delay: 50 });
  await page.waitForFunction(() => window.operatorSite);
  assert.ok(await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('culinaryos_session'));
    const h = window.apiHeaders();
    return s.userId && s.accessToken && h.Authorization === 'Bearer ' + s.accessToken &&
      s.tenantId === window.operatorSite && h['X-Tenant-Id'] === s.tenantId;
  }));
  return page;
}
const other = '00000000-0000-0000-0000-000000000009';
async function send(page, delta, tenant) {
  return page.evaluate(async ({ delta, tenant }) => {
    const r = await fetch('/v1/pos/sync-deltas', { method: 'POST', headers: window.apiHeaders(tenant),
      body: JSON.stringify({ deltas: [delta] }) });
    return { status: r.status, data: (await r.json()).data };
  }, { delta, tenant });
}
async function wholeCheck(pos) {
  const splitRequests = [];
  pos.on('request', r => { if (r.url().endsWith('/seat-split')) splitRequests.push(r.url()); });
  const order = await pos.evaluate(() => window.sale());
  assert.equal(await pos.evaluate(() => window.operatorSite), site);
  const kitchen = await station('kds', '8492');
  await kitchen.getByText('Bump Ticket', { exact: true }).first().waitFor();
  assert.equal(await kitchen.getByText('Bump Ticket', { exact: true }).count(), 1);
  await signal('snapshot');
  await kitchen.route('**/bump', route => route.continue({
    headers: { ...route.request().headers(), 'x-tenant-id': other },
  }), { times: 1 });
  const denied = kitchen.waitForResponse(r => r.url().endsWith('/bump'));
  await kitchen.getByText('Bump Ticket', { exact: true }).click();
  const rejected = await denied;
  assert.equal(rejected.status(), 403);
  assert.ok(rejected.url().includes(order));
  assert.equal(await pos.evaluate(async url => {
    const r = await fetch(url, { method: 'PATCH', headers: { ...window.apiHeaders(), 'X-Role': 'owner' } });
    return r.status;
  }, rejected.url()), 403);
  await signal('unchanged');
  await kitchen.getByText(/Bump failed/).waitFor({ timeout: 1500 });
  assert.equal(await kitchen.getByText('Bump Ticket', { exact: true }).count(), 1);
  const bump = kitchen.waitForResponse(r => r.url().endsWith('/bump'));
  await kitchen.getByText('Bump Ticket', { exact: true }).click();
  assert.equal((await bump).status(), 200);
  await pos.getByText('Cash Tender', { exact: true }).click();
  const input = pos.getByPlaceholder('Or input custom cash amount ($)');
  await pos.getByText('Exact', { exact: true }).click();
  assert.equal(Number(await input.inputValue()), 15.16);
  await input.fill('20');
  pos.on('requestfailed', r => console.error('Failed', new URL(r.url()).pathname));
  const button = pos.getByRole('button', { name: /Finalize Payment/i });
  assert.match(await button.innerText(), /\$15\.16/);
  await signal('snapshot');
  const original = await pos.evaluate(id => window.setShift(id, undefined), order);
  assert.equal(original, 'qa-second');
  await button.click();
  await pos.getByText(/Missing cash shift/).waitFor();
  assert.equal(await pos.evaluate(async () => (await window.pending()).length), 0);
  await pos.evaluate(([id, shift]) => window.setShift(id, shift), [order, original]);
  const probe = { id: 'probe', action: 'finalize_payment', tenant_id: site, order_id: order,
    payload: { method: 'cash', amount: 2000, shiftId: 'qa-second' } };
  assert.equal((await send(pos, probe, other)).status, 403);
  for (const [bad, message] of [
    [{ ...probe, tenant_id: other }, 'Payment site mismatch'],
    [{ ...probe, tenant_id: undefined }, 'Payment site mismatch'],
    [{ ...probe, payload: { ...probe.payload, shiftId: undefined } }, 'shiftId is required'],
    [{ ...probe, payload: { ...probe.payload, shiftId: 'drawer-default' } }, 'Cash shift changed'],
  ]) {
    const { data } = await send(pos, bad);
    assert.deepEqual(data.confirmedIds, []);
    assert.equal(data.failures[0].error, message);
  }
  await signal('unchanged');
  const [response] = await Promise.all([
    pos.waitForResponse(r => r.url().endsWith('/v1/pos/sync-deltas')).catch(async err => {
      console.error((await pos.locator('body').innerText()).slice(-500));
      throw err;
    }),
    button.click(),
  ]);
  const [delta] = response.request().postDataJSON().deltas;
  assert.equal(delta.order_id, order);
  assert.equal(delta.tenant_id, site);
  assert.deepEqual((await response.json()).data.confirmedIds, [delta.id]);
  console.error('Confirmed tender', delta.payload.amount, 'total', delta.payload.total, 'shift', delta.payload.shiftId);
  assert.equal(delta.payload.shiftId, 'qa-second');
  assert.equal(delta.payload.amount, 2000);
  assert.equal(delta.payload.total, 1516);
  await pos.getByText(/Paid \$15\.16 via CASH/i).waitFor();
  assert.equal(await pos.evaluate(async () => (await window.pending()).length), 0);
  await signal('snapshot');
  assert.deepEqual((await send(pos, delta)).data.confirmedIds, [delta.id]);
  const conflict = await send(pos, { ...delta, payload: { ...delta.payload, amount: 2001 } });
  assert.deepEqual(conflict.data.confirmedIds, []);
  assert.match(conflict.data.failures[0].error, /tender differs/);
  await signal('unchanged');
  await signal('revoke');
  await signal('snapshot');
  assert.equal((await send(pos, delta)).status, 401);
  const poll = await kitchen.waitForResponse(r => r.url().includes('/v1/kds/tickets?') && r.status() === 401);
  assert.equal(poll.status(), 401);
  await kitchen.getByText(/Kitchen access denied/).waitFor();
  assert.equal(await kitchen.getByText('Bump Ticket', { exact: true }).count(), 0);
  await signal('unchanged');
  assert.equal(splitRequests.length, 0, 'one seat has no split plan');
}
try {
  if (analyticsOnly) {
    const { checkAnalytics } = await import('./cos04-analytics.mjs');
    await checkAnalytics({ station, signal, site, other });
  } else if (process.argv[4] === 'seats') {
    const pos = await station('pos', '5678');
    const { seatCheck } = await import('./cos03-seats.mjs');
    await seatCheck({ pos, station, signal, site, other });
  } else {
    await wholeCheck(await station('pos', '5678'));
  }
  assert.deepEqual(errors, []);
} finally {
  lines.close();
  process.stdin.unref();
  await browser.close();
}
