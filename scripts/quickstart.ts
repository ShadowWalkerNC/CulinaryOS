// CulinaryOS one-command launcher.
// Starts the API first, waits for /health and /ready, then starts the
// requested GUI surface(s), waits for HTTP 200, and only then opens a browser.
// Ctrl+C kills full process trees on Windows and verifies ports are free.
//
// Usage:
//   pnpm launch                 API + Admin (5174), opens Admin
//   pnpm launch --profile=pos   API + POS (5172)
//   pnpm launch --profile=kds   API + KDS (5173)
//   pnpm launch --profile=web   API + Web (5176)
//   pnpm launch --all           API + Admin + POS + KDS + Web, opens Admin
//   pnpm launch --no-browser    do not open a browser

import * as fs from 'fs';
import * as path from 'path';
import * as net from 'net';
import { spawn, spawnSync, ChildProcess } from 'child_process';

const ROOT_DIR = path.resolve(__dirname, '..');
const LOG_DIR = path.join(ROOT_DIR, '.launcher-logs');
const IS_WINDOWS = process.platform === 'win32';
const PNPM = IS_WINDOWS ? 'pnpm.cmd' : 'pnpm';

interface Service {
  name: string;
  script: string;
  port: number;
  url: string;
  child?: ChildProcess;
  logPath: string;
  exited?: number | null;
}

const API: Service = { name: 'api', script: 'server', port: 3000, url: 'http://localhost:3000', logPath: '' };
const GUIS: Record<string, Service> = {
  admin: { name: 'admin', script: 'admin', port: 5174, url: 'http://localhost:5174', logPath: '' },
  pos: { name: 'pos', script: 'pos', port: 5172, url: 'http://localhost:5172', logPath: '' },
  kds: { name: 'kds', script: 'kds', port: 5173, url: 'http://localhost:5173', logPath: '' },
  web: { name: 'web', script: 'web', port: 5176, url: 'http://localhost:5176', logPath: '' },
};

const started: Service[] = [];
let shuttingDown = false;

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

function ensureEnvFile() {
  const envPath = path.join(ROOT_DIR, '.env');
  const examplePath = path.join(ROOT_DIR, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.copyFileSync(examplePath, envPath);
    console.log('No .env found. Created .env from .env.example for demo mode.');
  }
}

// Preflight: workspace links Admin depends on. Vite fails with
// "Failed to resolve import" when these are missing or stale.
function preflight(): boolean {
  const required = ['@culinaryos/auth', '@culinaryos/ratio-engine', '@culinaryos/pdf-tools'];
  const missing: string[] = [];
  for (const pkg of required) {
    const candidates = [
      path.join(ROOT_DIR, 'node_modules', pkg, 'package.json'),
      path.join(ROOT_DIR, 'apps', 'admin', 'node_modules', pkg, 'package.json'),
      path.join(ROOT_DIR, 'apps', 'server', 'node_modules', pkg, 'package.json'),
    ];
    let ok = false;
    // Real package source must exist (junction traversal can be blocked
    // for non-interactive Windows sessions even when the link is valid).
    const shortName = pkg.replace('@culinaryos/', '');
    const sourceEntry = path.join(ROOT_DIR, 'packages', shortName, 'src', 'index.ts');
    const sourceOk = fs.existsSync(sourceEntry);
    for (const candidate of candidates) {
      try {
        // Link itself exists (lstat does not traverse the junction).
        fs.lstatSync(path.dirname(candidate));
        if (sourceOk) { ok = true; break; }
        if (!fs.existsSync(candidate)) continue;
        const manifest = JSON.parse(fs.readFileSync(candidate, 'utf8'));
        const entry = manifest.exports?.['.']?.import ?? manifest.exports?.['.'] ?? manifest.main;
        const entryPath = typeof entry === 'string'
          ? path.resolve(path.dirname(candidate), entry)
          : path.join(path.dirname(candidate), 'src', 'index.ts');
        if (fs.existsSync(entryPath)) { ok = true; break; }
      } catch { /* keep checking */ }
    }
    if (!ok) missing.push(pkg);
  }
  if (missing.length > 0) {
    console.error('\nCulinaryOS cannot start: workspace packages are not linked correctly.');
    console.error(`Missing or broken: ${missing.join(', ')}`);
    console.error('This is the usual cause of Vite "Failed to resolve import" errors in Admin.');
    console.error('\nFix it with one command from the repo root, then launch again:');
    console.error('  pnpm install\n');
    return false;
  }
  console.log('Preflight OK: workspace packages are linked.');
  return true;
}

function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
    socket.setTimeout(800, () => { socket.destroy(); resolve(false); });
  });
}

async function checkPorts(services: Service[]): Promise<boolean> {
  let ok = true;
  for (const svc of services) {
    if (await portInUse(svc.port)) {
      console.error(`Port ${svc.port} (${svc.name}) is already in use. CulinaryOS may already be running.`);
      console.error(`Stop the process using port ${svc.port}, or open ${svc.url} if it is already up. Not starting a second copy.`);
      ok = false;
    }
  }
  return ok;
}

function startService(svc: Service) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  svc.logPath = path.join(LOG_DIR, `${svc.name}.log`);
  const log = fs.createWriteStream(svc.logPath, { flags: 'w' });
  log.write(`[${new Date().toISOString()}] pnpm run ${svc.script}\n`);
  const child = IS_WINDOWS
    ? spawn('cmd.exe', ['/c', PNPM, 'run', svc.script], { cwd: ROOT_DIR })
    : spawn(PNPM, ['run', svc.script], { cwd: ROOT_DIR });
  svc.child = child;
  started.push(svc);
  child.stdout?.on('data', (d) => log.write(d));
  child.stderr?.on('data', (d) => log.write(d));
  child.on('exit', (code) => { svc.exited = code; log.write(`\n[exited code=${code}]\n`); });
  console.log(`Starting ${svc.name} (pnpm run ${svc.script}, port ${svc.port}, log .launcher-logs/${svc.name}.log)`);
}

function logTail(svc: Service, lines = 25): string {
  try {
    const text = fs.readFileSync(svc.logPath, 'utf8').trimEnd();
    return text.split(/\r?\n/).slice(-lines).join('\n');
  } catch { return '(no log output)'; }
}

async function waitForHttp(svc: Service, url: string, label: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (svc.exited !== undefined && svc.exited !== null) {
      console.error(`\n${svc.name} exited early (code ${svc.exited}) while waiting for ${label}.`);
      console.error(`Last log lines (.launcher-logs/${svc.name}.log):\n${logTail(svc)}`);
      return false;
    }
    // Surface Vite import failures immediately instead of timing out.
    try {
      const log = fs.readFileSync(svc.logPath, 'utf8');
      const match = log.match(/Failed to resolve import[^\n]*/);
      if (match) {
        console.error(`\n${svc.name} failed: ${match[0]}`);
        console.error('Workspace links are stale. Run this from the repo root, then launch again:');
        console.error('  pnpm install');
        console.error(`Last log lines (.launcher-logs/${svc.name}.log):\n${logTail(svc)}`);
        return false;
      }
    } catch { /* log not ready yet */ }
    try {
      const res = await fetch(url);
      if (res.status === 200) { console.log(`${label} OK: ${url}`); return true; }
    } catch { /* not up yet */ }
    await sleep(1000);
  }
  console.error(`\nTimed out after ${Math.round(timeoutMs / 1000)}s waiting for ${label} at ${url}.`);
  console.error(`Last log lines (.launcher-logs/${svc.name}.log):\n${logTail(svc)}`);
  return false;
}

function killTree(svc: Service) {
  const pid = svc.child?.pid;
  if (!pid || svc.exited !== undefined && svc.exited !== null) return;
  if (IS_WINDOWS) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try { process.kill(-pid, 'SIGTERM'); } catch { try { svc.child?.kill('SIGTERM'); } catch { /* gone */ } }
  }
}

async function shutdown(code: number): Promise<never> {
  if (shuttingDown) process.exit(code);
  shuttingDown = true;
  console.log('\nShutting down CulinaryOS services...');
  for (const svc of [...started].reverse()) killTree(svc);
  // Verify ports are actually free, no orphans.
  const deadline = Date.now() + 15000;
  let busy: Service[] = [];
  while (Date.now() < deadline) {
    busy = [];
    for (const svc of started) if (await portInUse(svc.port)) busy.push(svc);
    if (busy.length === 0) break;
    await sleep(500);
  }
  if (busy.length > 0) {
    console.error(`Warning: still listening after shutdown: ${busy.map((s) => `${s.name}:${s.port}`).join(', ')}`);
  } else if (started.length > 0) {
    console.log(`All ports free: ${started.map((s) => s.port).join(', ')}. No orphan processes.`);
  }
  process.exit(code);
}

function parseArgs() {
  const args = process.argv.slice(2);
  let profile = 'admin';
  let all = false;
  let browser = true;
  for (const arg of args) {
    if (arg.startsWith('--profile=')) profile = arg.split('=')[1].toLowerCase();
    else if (arg === '--all') all = true;
    else if (arg === '--no-browser') browser = false;
    else if (arg === '--clean' || arg === '--demo') profile = 'admin';
    else if (arg === '--marketing') profile = 'web';
    else if (['admin', 'pos', 'kds', 'web'].includes(arg.replace(/^--/, ''))) profile = arg.replace(/^--/, '');
  }
  if (!GUIS[profile]) profile = 'admin';
  return { profile, all, browser };
}

async function main() {
  const { profile, all, browser } = parseArgs();
  console.log('CulinaryOS launcher: API first, then GUI, browser only after HTTP 200.');
  ensureEnvFile();
  if (!preflight()) process.exit(1);

  const guis = all ? Object.values(GUIS) : [GUIS[profile]];
  if (!await checkPorts([API, ...guis])) process.exit(1);

  process.on('SIGINT', () => { void shutdown(0); });
  process.on('SIGTERM', () => { void shutdown(0); });

  startService(API);
  if (!await waitForHttp(API, 'http://localhost:3000/health', 'API /health', 60000)) await shutdown(1);
  if (!await waitForHttp(API, 'http://localhost:3000/ready', 'API /ready', 60000)) await shutdown(1);

  for (const gui of guis) {
    startService(gui);
    if (!await waitForHttp(gui, gui.url, `${gui.name} GUI`, 90000)) await shutdown(1);
  }

  const target = GUIS[profile].url;
  console.log(`\nCulinaryOS is up. API http://localhost:3000  GUI ${target}`);
  console.log('Press Ctrl+C to stop everything.');
  if (browser) {
    if (IS_WINDOWS) spawn('cmd', ['/c', 'start', target], { detached: true, stdio: 'ignore' });
    else if (process.platform === 'darwin') spawn('open', [target], { detached: true, stdio: 'ignore' });
    else spawn('xdg-open', [target], { detached: true, stdio: 'ignore' });
  }

  // Stay alive until Ctrl+C or a service dies.
  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const dead = started.find((s) => s.exited !== undefined && s.exited !== null);
      if (dead && !shuttingDown) {
        console.error(`\n${dead.name} exited (code ${dead.exited}). Last log lines:\n${logTail(dead)}`);
        clearInterval(timer);
        resolve();
      }
    }, 1000);
  });
  await shutdown(1);
}

main().catch(async (err) => {
  console.error('Launcher failed:', err);
  await shutdown(1);
});
