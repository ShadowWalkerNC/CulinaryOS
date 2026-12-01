// T0/T1/T2 whitelist gate (COS master plan, Phase 0 exit).
// Fails CI when proven-native ground regresses: missing native routes,
// Supabase creeping back into native clients, AI deps in the native crate,
// or cloud wiring leaking into site.rs. Plain node, no dependencies.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

let ROOT = new URL('.', import.meta.url).pathname;
if (/^\/[A-Za-z]:\//.test(ROOT)) ROOT = ROOT.slice(1);
ROOT = resolve(ROOT, '..');
const failures = [];
const ok = (cond, msg) => { if (!cond) failures.push(msg); else console.log(`ok - ${msg}`); };
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'dist' || e === '.turbo') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts|cts)$/.test(e)) out.push(p);
  }
  return out;
}

// --- T0: native server routes must exist ---
const standalone = read('packages/native/src/standalone.rs');
for (const route of [
  '/v1/orders', '/v1/orders/{id}/send', '/v1/kds/tickets',
  '/v1/kds/86', '/v1/payments/cash', '/v1/payments/cash-comp',
  '/v1/reports/z-report', '/v1/reports/z-report/close',
  '/v1/drawers/close', '/v1/menu/items', '/v1/hardware/print',
  '/v1/hardware/kick-drawer', '/v1/cloud/status', '/v1/cloud/sync',
  '/v1/cloud/inbound-orders', '/v1/menu/snapshot/apply',
]) {
  ok(standalone.includes(`"${route}"`), `native route ${route} registered`);
}

// --- T0: no Supabase in native clients ---
for (const dir of ['apps/pos/src', 'apps/kds/src', 'apps/admin/src', 'apps/display/src', 'mobile/lib']) {
  const full = join(ROOT, dir);
  if (!existsSync(full)) { ok(false, `${dir} exists`); continue; }
  const hits = walk(full).filter((f) => {
    const src = readFileSync(f, 'utf8');
    return src.includes('@supabase/supabase-js') || src.includes('VITE_SUPABASE') || src.includes('EXPO_PUBLIC_SUPABASE');
  });
  ok(hits.length === 0, `no Supabase in ${dir}${hits.length ? ` (${hits.join(', ')})` : ''}`);
}

// --- T1: bridge contract files present ---
for (const f of [
  'packages/native/src/cloud_bridge.rs',
  'packages/cloud-bridge-server/src/index.mjs',
  'packages/cloud-bridge-server/src/server.mjs',
  'cli/src/commands/cloud.ts',
]) {
  ok(existsSync(join(ROOT, f)), `bridge file ${f} present`);
}

// --- T0: no AI runtime in the native crate ---
const cargoToml = read('packages/native/Cargo.toml');
ok(!/openai|anthropic|llm|candle|ort-|llama|tch\b/i.test(cargoToml), 'no AI/model deps in native Cargo.toml');
const nativeSrc = walk(join(ROOT, 'packages/native/src'))
  .filter((f) => readFileSync(f, 'utf8').includes('ai_prompt_log'));
ok(nativeSrc.length === 0, 'no ai_prompt_log in native src');

// --- Explicit non-whitelist: site.rs must not wire cloud_bridge ---
const site = read('packages/native/src/site.rs');
ok(!site.includes('cloud_bridge'), 'site.rs has zero cloud_bridge wiring');

if (failures.length) {
  console.error(`\nWHITELIST FAIL (${failures.length}):`);
  for (const f of failures) console.error(`  x ${f}`);
  process.exit(1);
}
console.log('\nWHITELIST PASS');
