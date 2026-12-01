import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  TERMINAL_ORDER_STATUSES,
  activeFloorOrders,
  isTerminalOrderStatus,
} from '../../apps/pos/src/lib/orderStatus.ts';

// F-D3: a voided (or otherwise terminal) check releases its table and
// carries no open revenue, while every live floor status stays active.
test('terminal statuses release the table', () => {
  for (const status of TERMINAL_ORDER_STATUSES) {
    assert.equal(isTerminalOrderStatus(status), true, status);
  }
  assert.equal(isTerminalOrderStatus('paid'), true);
  assert.equal(isTerminalOrderStatus('voided'), true);
});

test('live floor statuses stay active', () => {
  for (const status of ['open', 'sent', 'paying', 'tender', 'in-progress', 'ready', 'served']) {
    assert.equal(isTerminalOrderStatus(status), false, status);
  }
});

test('unknown statuses stay on the floor (exclusion, not allow-list)', () => {
  assert.equal(isTerminalOrderStatus('fired'), false);
  assert.equal(isTerminalOrderStatus(''), false);
  assert.equal(isTerminalOrderStatus(undefined), false);
  assert.equal(isTerminalOrderStatus(null), false);
});

test('activeFloorOrders drops terminal checks and keeps table matchers honest', () => {
  const orders = [
    { id: 'a', table_number: 'T2', status: 'voided', total: 3464 },
    { id: 'b', table_number: 'T2', status: 'open', total: 1000 },
    { id: 'c', table_number: 'T5', status: 'paid', total: 2000 },
    { id: 'd', table_number: 'T6', status: 'sent', total: 3000 },
  ];
  const active = activeFloorOrders(orders);
  assert.deepEqual(active.map((o) => o.id), ['b', 'd']);
  // T5 has no live check: the table reads available.
  assert.equal(active.find((o) => o.table_number === 'T5'), undefined);
  // Open revenue excludes the voided and paid checks.
  assert.equal(active.reduce((sum, o) => sum + (o.total ?? 0), 0), 4000);
});
