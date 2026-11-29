const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.SCN_PLAYWRIGHT || 'playwright');

const posUrl = process.env.SCN_POS_URL || 'http://127.0.0.1:38302';
const kdsUrl = process.env.SCN_KDS_URL || 'http://127.0.0.1:38303';
const apiUrl = process.env.SCN_API_URL || 'http://127.0.0.1:38301';
const output = process.env.SCN_ARTIFACTS;
assert(output, 'Set SCN_ARTIFACTS to a fresh output directory');
for (const url of [posUrl, kdsUrl, apiUrl]) {
  assert.equal(new URL(url).hostname, '127.0.0.1', 'Use an isolated loopback stack');
}

async function run() {
  await fs.mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.SCN_CHROMIUM });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 840 },
    recordVideo: { dir: output },
    serviceWorkers: 'block',
  });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1(?::|\/|$))/i, route => route.abort());
  await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const pos = await context.newPage();
  const kds = await context.newPage();
  const log = [];
  for (const page of [pos, kds]) {
    page.setDefaultTimeout(60000);
    page.on('pageerror', error => log.push({ error: error.message }));
    page.on('response', response => {
      if (new URL(response.url()).pathname.startsWith('/v1/')) {
        log.push({ method: response.request().method(), path: new URL(response.url()).pathname, status: response.status() });
      }
    });
  }

  const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  const capture = (page, name) => page.screenshot({ timeout: 15000, path: path.join(output, name + '.png') });
  const request = (page, method, pathname, action) => Promise.all([
    page.waitForResponse(response => response.request().method() === method
      && [apiUrl, posUrl, kdsUrl].includes(new URL(response.url()).origin)
      && pathname.test(new URL(response.url()).pathname)),
    action(),
  ]).then(async ([response]) => {
    if (!response.ok()) {
      assert.fail(`${method} ${response.url()} returned ${response.status()} ${await response.text()}`);
    }
    return response.json();
  });

  try {
    await Promise.all([
      pos.goto(posUrl, { waitUntil: 'domcontentloaded' }),
      kds.goto(kdsUrl, { waitUntil: 'domcontentloaded' }),
    ]);
    await request(pos, 'POST', /\/v1\/auth\/pin-login$/, () => button(pos, /Server \(1234\)/).click());
    await request(pos, 'POST', /\/v1\/orders$/, () => button(pos, /Quick Order/).click());
    await request(pos, 'POST', /\/v1\/orders\/[^/]+\/items$/, () => button(pos, /Charred Brussels & Pancetta/).click());
    await capture(pos, '01-pos-order');
    await request(pos, 'PATCH', /\/v1\/orders\/[^/]+\/send$/, () => button(pos, /Send to Kitchen/i).click());
    await kds.getByRole('listitem').getByText('Charred Brussels & Pancetta', { exact: true }).waitFor();
    await capture(kds, '02-kitchen-ticket');
    await request(kds, 'PATCH', /\/v1\/kds\/tickets\/[^/]+\/bump$/, () => button(kds, 'Bump ticket').click());
    await capture(kds, '03-kitchen-bumped');
    await button(pos, /^(payments )?Pay$/i).click();
    await button(pos, /Cash Tender/).click();
    await pos.getByPlaceholder('Or input custom cash amount ($)').fill('20');
    await capture(pos, '04-cash-tender');
    await request(pos, 'POST', /\/v1\/pos\/sync-deltas$/, () => button(pos, /Finalize Payment/).click());
    await capture(pos, '05-paid');
    await button(pos, /done|back to floor/i).click();
    await button(pos, 'More').click();
    await button(pos, /Reports/).click();
    await button(pos, 'Close Shift (Z-Report)').click();
    await pos.getByPlaceholder('Manager PIN').fill('1234');
    await request(pos, 'POST', /\/v1\/reports\/z-report\/close$/, () => button(pos, 'Seal & Close').click());
    await pos.getByText(/SEALED:/).waitFor();
    await capture(pos, '06-z-report-sealed');
    assert(!log.some(entry => entry.error), 'Application reported an uncaught error');
    console.log('SCN-001 passed');
  } catch (error) {
    console.error(error);
    for (const [name, page] of [['pos', pos], ['kds', kds]]) {
      console.error(name, (await page.locator('body').innerText()).slice(-4500));
      await capture(page, name + '-failure').catch(console.error);
    }
    throw error;
  } finally {
    await fs.writeFile(path.join(output, 'http-events.json'), JSON.stringify(log, null, 2));
    await context.tracing.stop({ path: path.join(output, 'trace.zip') });
    await context.close();
    await Promise.all([pos.video().saveAs(path.join(output, 'pos.webm')), kds.video().saveAs(path.join(output, 'kds.webm'))]);
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
