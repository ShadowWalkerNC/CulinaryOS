import { Command } from 'commander';
import chalk from 'chalk';
import { table } from 'table';
import { readFileSync } from 'node:fs';
import { apiGet, apiPost } from '../lib/api-client';

function readJsonFile(label: string, file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (err: any) {
    throw new Error(`Cannot read ${label} file '${file}': ${err.message}`);
  }
}

function saasBase(required = true): string {
  const url = process.env.CULINARYOS_SAAS_URL ?? process.env.VITE_SAAS_URL ?? '';
  if (!url && required) {
    throw new Error(
      'SaaS URL is not configured. Set CULINARYOS_SAAS_URL (or VITE_SAAS_URL) to the cloud control plane.'
    );
  }
  return url.replace(/\/$/, '');
}

export const cloudCommand = new Command('cloud')
  .description('SaaS Cloud Bridge Enrollment, Cryptographic Entitlement Grants, Outbox Sync & Server Resilience');

// 1. Inspect Cloud Bridge Status
cloudCommand
  .command('status')
  .description('Inspect installed Rust workstation site ID, Cloud Bridge connection, active SaaS grant & pending outbox')
  .option('--tenant <id>', 'Tenant ID')
  .action(async (opts) => {
    try {
      const res: any = await apiGet('/v1/cloud/status', opts.tenant);
      const data = res?.data || res;
      const grant = data.entitlement?.payload || data.entitlement || null;
      const rows = [
        ['Field', 'Workstation Cloud Bridge Value'],
        ['Installed Local Workstation', data.installedApp ? chalk.green('YES (Native Rust)') : 'Node Server'],
        ['Site / Tenant ID', String(data.siteId || '00000000-0000-0000-0000-000000000001')],
        ['SaaS Cloud Connected', data.cloudConnected ? chalk.bold.green('CONNECTED (Active Grant)') : chalk.yellow('OFFLINE / FREE OPEN-SOURCE CORE')],
        ['Active SaaS Plan', grant ? String(grant.planTier || 'pro').toUpperCase() : 'FREE_OPENSOURCE ($0)'],
        ['Subscribed Add-Ons', grant && Array.isArray(grant.addons) ? grant.addons.join(', ') : 'None (Local Core Active)'],
        ['Pending Offline Outbox Events', String(data.pendingOutboxEvents ?? 0)],
      ];
      console.log(chalk.bold.hex('#F97316')('\nCulinaryOS Installed App & SaaS Cloud Bridge Status:'));
      console.log(table(rows));
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Failed to inspect cloud status: ${err.message}\n`));
      process.exitCode = 1;
    }
  });

// 2. Enroll Demo SaaS Cloud Grant
cloudCommand
  .command('enroll-demo')
  .description('Issue and connect an HMAC-SHA256 SignedSaasGrant unlocking Cloud Pro & Enterprise add-ons locally')
  .option('--tenant <id>', 'Tenant ID')
  .action(async (opts) => {
    try {
      const res: any = await apiPost('/v1/cloud/demo-enroll', {}, opts.tenant);
      const data = res?.data || res;
      const payload = data.entitlement?.payload || {};
      console.log(chalk.bold.green('\n✔ Signed SaaS Cloud Bridge Entitlement Enrolled!'));
      console.log(`  Plan Tier:  ${chalk.cyan(String(payload.planTier || 'pro').toUpperCase())}`);
      console.log(`  Add-Ons:    ${chalk.white((payload.addons || []).join(', '))}`);
      console.log(`  Expires At: ${chalk.gray(String(payload.expiresAtEpochSeconds || 'active'))}\n`);
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Cloud demo enrollment failed: ${err.message}\n`));
      process.exitCode = 1;
    }
  });

// 3. Flush Offline Outbox to Cloud Storage Bridge
cloudCommand
  .command('sync')
  .description('Flush pending local offline outbox events to the encrypted Cloud Storage Bridge')
  .option('--tenant <id>', 'Tenant ID')
  .action(async (opts) => {
    try {
      const res: any = await apiPost('/v1/cloud/sync', {}, opts.tenant);
      const data = res?.data || res;
      console.log(chalk.bold.green(`\n✔ Cloud Storage Sync Completed — Flushed Events: ${data.flushedEvents ?? 0}`));
      console.log(chalk.gray(`  State SHA-256 Digest: ${data.stateSha256 || 'verified'}\n`));
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Cloud sync failed: ${err.message}\n`));
      process.exitCode = 1;
    }
  });

// 4. Apply a signed SaaS grant to the local workstation
cloudCommand
  .command('connect')
  .description('Verify and connect a SignedSaasGrant JSON file to the local workstation (POST /v1/cloud/connect)')
  .argument('<grant-file>', 'Path to a SignedSaasGrant JSON envelope')
  .option('--tenant <id>', 'Tenant ID')
  .action(async (grantFile, opts) => {
    try {
      const grant = readJsonFile('grant', grantFile);
      const res: any = await apiPost('/v1/cloud/connect', grant, opts.tenant);
      const data = res?.data || res;
      const payload = data.entitlement || {};
      console.log(chalk.bold.green('\n✔ SaaS grant connected.'));
      console.log(`  Grant ID:   ${chalk.white(String(payload.grant_id || payload.grantId || 'active'))}`);
      console.log(`  Plan Tier:  ${chalk.cyan(String(payload.plan_tier || payload.planTier || 'unknown').toUpperCase())}`);
      console.log(`  Customer:   ${chalk.gray(String(payload.customer_id || payload.customerId || 'unknown'))}\n`);
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Cloud connect failed: ${err.message}\n`));
      process.exitCode = 1;
    }
  });

// 5. List SaaS control-plane Ed25519 public keys
cloudCommand
  .command('public-keys')
  .description('List Ed25519 verification keys from the SaaS control plane (GET /v1/cloud/public-keys)')
  .option('--saas-url <url>', 'SaaS control-plane base URL (or CULINARYOS_SAAS_URL)')
  .action(async (opts) => {
    try {
      if (opts.saasUrl) process.env.CULINARYOS_SAAS_URL = opts.saasUrl;
      const res = await fetch(`${saasBase()}/v1/cloud/public-keys`);
      if (!res.ok) throw new Error(`GET /v1/cloud/public-keys failed: ${res.status} ${res.statusText}`);
      const body: any = await res.json();
      const keys: Array<{ keyId?: string; publicKeyHex?: string }> = body?.keys ?? body?.data ?? [];
      if (!Array.isArray(keys) || keys.length === 0) {
        console.log(chalk.yellow('\nNo verification keys published by the control plane.\n'));
        return;
      }
      const rows: string[][] = [['Key ID', 'Ed25519 Public Key (hex)']];
      for (const k of keys) rows.push([String(k.keyId ?? '?'), String(k.publicKeyHex ?? '?')]);
      console.log(chalk.bold.hex('#F97316')('\nSaaS Control-Plane Verification Keys:'));
      console.log(table(rows));
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Failed to list SaaS public keys: ${err.message}\n`));
      process.exitCode = 1;
    }
  });

// 6. Apply a SaaS menu snapshot to the local workstation
cloudCommand
  .command('snapshot-apply')
  .description('Apply a SaaS menu snapshot JSON file locally (POST /v1/menu/snapshot/apply; needs manager session via CULINARY_API_KEY)')
  .argument('<snapshot-file>', 'Path to a MenuSnapshotPayload JSON file')
  .option('--tenant <id>', 'Tenant ID')
  .action(async (snapshotFile, opts) => {
    try {
      const snapshot = readJsonFile('snapshot', snapshotFile);
      const res: any = await apiPost('/v1/menu/snapshot/apply', snapshot, opts.tenant);
      const data = res?.data || res;
      console.log(chalk.bold.green('\n✔ Menu snapshot applied.'));
      console.log(`  Snapshot ID: ${chalk.white(String(data.snapshotId || data.snapshot_id || 'unknown'))}`);
      console.log(`  Deduplicated: ${chalk.gray(String(data.deduplicated ?? false))}\n`);
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Snapshot apply failed: ${err.message}\n`));
      process.exitCode = 1;
    }
  });

// 7. Relay an online order into the local workstation
cloudCommand
  .command('relay-order')
  .description('Relay an online order JSON file into local tickets (POST /v1/cloud/inbound-orders; needs relay token via CULINARY_API_KEY)')
  .argument('<order-file>', 'Path to a RelayedOnlineOrder JSON file')
  .option('--tenant <id>', 'Tenant ID')
  .action(async (orderFile, opts) => {
    try {
      const order = readJsonFile('order', orderFile);
      const res: any = await apiPost('/v1/cloud/inbound-orders', order, opts.tenant);
      const data = res?.data || res;
      console.log(chalk.bold.green('\n✔ Online order relayed.'));
      console.log(`  Order ID:     ${chalk.white(String(data.order?.id || data.id || 'unknown'))}`);
      console.log(`  Deduplicated: ${chalk.gray(String(data.deduplicated ?? false))}\n`);
    } catch (err: any) {
      console.error(chalk.red(`\n✖ Order relay failed: ${err.message}\n`));
      process.exitCode = 1;
    }
  });
