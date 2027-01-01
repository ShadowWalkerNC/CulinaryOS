import assert from 'node:assert/strict';

export async function seatCheck({ pos, station, signal, site, other }) {
  const lines = [];
  pos.on('response', r => {
    if (r.url().endsWith('/items') && r.request().method() === 'POST') {
      lines.push(r.request().postDataJSON().seatNumber);
    }
  });
  const [planResponse, order] = await Promise.all([
    pos.waitForResponse(r => r.url().endsWith('/seat-split')),
    pos.evaluate(() => window.sale([1, 2])),
  ]);
  const planBody = await planResponse.json();
  console.error('Requested seats 1,2. Wire seats', lines, 'plan', planResponse.status(), planBody.error?.message ?? 'ok');
  assert.equal(planResponse.status(), 200);
  assert.deepEqual(lines, [1, 2]);
  const { plan } = planBody.data;
  assert.deepEqual(plan.seats.map(s => [s.seat, s.taxCents, s.totalCents]), [[1, 116, 1516], [2, 115, 1515]]);
  assert.equal(plan.orderId, order);
  assert.equal(planBody.data.remainingCents, 3031);
  const kitchen = await station('kds', '8492');
  const [bump] = await Promise.all([
    kitchen.waitForResponse(r => r.url().endsWith('/bump')),
    kitchen.getByText('Bump Ticket', { exact: true }).click(),
  ]);
  assert.equal(bump.status(), 200);
  await kitchen.close();

  const path = '/v1/orders/' + order + '/seat-split/settle-cash';
  async function post(body, tenant = site) {
    return pos.evaluate(async ({ path, body, tenant }) => {
      const res = await fetch(path, { method: 'POST', headers: window.apiHeaders(tenant), body: JSON.stringify(body) });
      return { status: res.status, data: (await res.json()).data };
    }, { path, body, tenant });
  }
  const probe = { operationId: 'seat-probe', orderRevision: plan.orderRevision, seat: 1, tenderedCents: 1516 };
  await signal('snapshot');
  assert.equal((await post(probe, other)).status, 403);
  assert.equal((await post({ ...probe, tenderedCents: 1515 })).status, 422);
  assert.equal((await post({ ...probe, orderRevision: 'stale' })).status, 409);
  await signal('unchanged');

  const cash = pos.getByPlaceholder('Or input custom cash amount ($)');
  const choose = async seat => {
    await pos.getByText('Split Check Wizard', { exact: true }).click();
    await pos.getByText('Seat ' + seat + ' Check', { exact: true }).click();
    assert.ok(await pos.getByRole('button', { name: /Finalize Payment/ }).isDisabled());
    return pos.getByRole('button', { name: new RegExp('Pay Seat ' + seat + ' Cash') });
  };
  await pos.getByText('Cash Tender', { exact: true }).click();
  const first = await choose(1);
  await cash.fill('15.15');
  assert.ok(await first.isDisabled(), 'short tender must never be promoted to exact cash');
  await cash.fill('20');
  async function settle(button, seat, paid, tender, remaining) {
    const [r] = await Promise.all([pos.waitForResponse(r => r.url().endsWith(path)), button.click()]);
    assert.equal(r.status(), 200);
    const body = r.request().postDataJSON();
    const { receipt, progress, order: saved } = (await r.json()).data;
    assert.equal(saved.shiftId, 'qa-second');
    assert.equal(saved.tenant_id, site);
    assert.equal(saved.totalCents, 3031);
    assert.equal(saved.paidCents, 3031 - remaining);
    assert.equal(progress.remainingCents, remaining);
    assert.deepEqual([receipt.seat, receipt.paidCents, receipt.tenderedCents, receipt.changeCents ?? 0,
      receipt.remainingCents], [seat, paid, tender, tender - paid, remaining]);
    console.error('Seat', seat, 'paid', paid, 'tender', tender, 'change', tender - paid, 'remaining', remaining);
    await signal('snapshot');
    const replay = await post(body);
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.data.receipt, receipt);
    assert.equal((await post({ ...body, tenderedCents: tender + 1 })).status, 409);
    assert.equal((await post({ ...body, operationId: 'duplicate-' + seat })).status, 409);
    await signal('unchanged');
  }
  await settle(first, 1, 1516, 2000, 1515);
  await pos.getByText('Remaining Check Balance').waitFor();
  const second = await choose(2);
  await pos.getByText('Server Seat #2 (DUE)').waitFor();
  assert.ok(await second.isDisabled());
  await pos.getByText('Exact', { exact: true }).click();
  assert.equal(Number(await cash.inputValue()), 15.15);
  await settle(second, 2, 1515, 1515, 0);
  await pos.getByText('Seat 2 Paid', { exact: true }).waitFor();
  assert.equal(await pos.evaluate(async () => (await window.pending()).length), 0);
  await signal('revoke');
  await signal('snapshot');
  assert.equal((await post(probe)).status, 401);
  await signal('unchanged');
}
