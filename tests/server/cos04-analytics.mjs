import assert from 'node:assert/strict';

const path = '/v1/kds/stations/all/analytics';
const isAnalytics = r => new URL(r.url()).pathname === path;

export async function checkAnalytics({ station, signal, site, other }) {
  // These checks use the real server. No order, drawer or ticket writes.
  async function open(pin, expected, wrongSite = false) {
    let response;
    let requests = 0;
    const page = await station('kds', pin, async p => {
      await p.clock.install();
      p.on('request', r => { if (isAnalytics(r)) requests++; });
      if (wrongSite) {
        await p.route('**' + path, route => route.continue({
          headers: { ...route.request().headers(), 'x-tenant-id': other },
        }));
      }
      response = p.waitForResponse(isAnalytics);
    });
    const r = await response;
    assert.equal(r.status(), expected);
    assert.equal(r.request().method(), 'GET');
    if (!wrongSite) assert.equal(r.request().headers()['x-tenant-id'], site);
    const body = await r.json();
    assert.equal(body.ok, false);
    assert.equal(body.data, undefined);
    if (expected === 501) assert.equal(body.error.code, 'STATION_ANALYTICS_UNAVAILABLE');
    await page.getByText(expected === 501 ? 'Station analytics unavailable on this server.'
      : 'Station analytics access denied.', { exact: true }).waitFor();
    assert.equal(await page.getByText('Bumps/hr', { exact: true }).count(), 0);
    await page.clock.fastForward(31_000);
    assert.equal(requests, 1, 'unsupported or denied analytics should stop polling');
    return page;
  }
  await signal('snapshot');
  const kitchen = await open('8492', 501);
  await (await open('5678', 403)).close();
  await (await open('8492', 403, true)).close();
  await signal('unchanged');
  await signal('revoke');
  await signal('snapshot');
  const revoked = await kitchen.evaluate(async path => {
    const r = await fetch(path, { headers: window.apiHeaders(), cache: 'no-store' });
    return [r.status, (await r.json()).data === undefined];
  }, path);
  assert.deepEqual(revoked, [401, true]);
  await kitchen.close();
  await signal('unchanged');

  // Controlled UI responses only. They are not measurements from standalone.
  await signal('snapshot');
  const sample = { stationId: 'all', periodMinutes: 60, queueDepth: 0, heldCount: 0,
    avgTicketSeconds: 0, bumpRate: 0 };
  const cases = [
    [204, undefined, 'No station analytics for this period.'],
    [500, null, 'Could not load station analytics.'],
    [200, { ...sample, stationId: 'elsewhere' }, 'Could not load station analytics.'],
    [200, { ...sample, bumpRate: 'invalid' }, 'Could not load station analytics.'],
    [200, sample, 'Bumps/hr'],
    [401, null, 'Station analytics access denied.'],
  ];
  let next = 0;
  const page = await station('kds', '8492', async p => {
    await p.clock.install();
    await p.route('**' + path, route => {
      const [status, data] = cases[next++];
      return route.fulfill(status === 204 ? { status } : { status, json: { data } });
    });
  });
  for (const [index, [status, , text]] of cases.entries()) {
    if (index) {
      const response = page.waitForResponse(isAnalytics);
      await page.clock.fastForward(31_000);
      await response;
    }
    await page.getByText(text, { exact: true }).waitFor();
    assert.equal(next, index + 1);
    assert.equal(await page.getByText('Bumps/hr', { exact: true }).count(), text === 'Bumps/hr' ? 1 : 0);
    console.error('UI control', status, text);
  }
  await page.close();
  await signal('unchanged');
}
