// ==============================================================================
// Test Suite: Universal CLI Doctor Security & UI Diagnostics
// Non-Negotiable Rule 8: CLI parity.
// Exit Criteria Stage 1: culinary doctor security command ships and verifies posture.
// ==============================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'bun:test';
import { auditAmberOsDesignTokens, runDoctor } from '../../cli/src/commands/system.ts';

describe('Universal CLI: culinary doctor diagnostics', () => {
  it('1. Executes culinary doctor security and passes all isolation gates', async () => {
    const passed = await runDoctor('security');
    expect(passed).toBe(true);
  });

  it('2. Executes culinary doctor ui and passes all ergonomics gates', async () => {
    const passed = await runDoctor('ui');
    expect(passed).toBe(true);
  });

  it('3. Executes general system doctor and checks port readiness', async () => {
    const passed = await runDoctor();
    expect(passed).toBe(true);
  });

  it('4. Contains zero hardcoded ok: true stubs inside doctor ui checks', () => {
    const systemSrc = fs.readFileSync(path.resolve(process.cwd(), 'cli/src/commands/system.ts'), 'utf-8');
    const uiStart = systemSrc.indexOf("if (subsystem === 'ui')");
    const uiEnd = systemSrc.indexOf('let allPassed = true;', uiStart);
    expect(uiStart).toBeGreaterThan(-1);
    expect(uiEnd).toBeGreaterThan(uiStart);
    const uiSection = systemSrc.slice(uiStart, uiEnd);
    expect(/\bok:\s*true\b/.test(uiSection)).toBe(false);
  });

  it('5. auditAmberOsDesignTokens rejects undersized targets, low contrast, and KDS surfaceElevated border', () => {
    const baseTokensPath = path.resolve(process.cwd(), 'docs/design/amber-os/tokens.json');
    const valid = JSON.parse(fs.readFileSync(baseTokensPath, 'utf-8'));

    const runWithMutated = (mutate: (doc: any) => void) => {
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'amber-tokens-'));
      try {
        const dest = path.join(tmpRoot, 'docs/design/amber-os/tokens.json');
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const copy = structuredClone(valid);
        mutate(copy);
        fs.writeFileSync(dest, JSON.stringify(copy), 'utf-8');
        return auditAmberOsDesignTokens(tmpRoot);
      } finally {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    };

    const badTouch = runWithMutated((d) => { d.ergonomics.minTouchTargetDp = 40; });
    expect(badTouch.ok).toBe(false);

    const badContrast = runWithMutated((d) => { d.themes.light.textPrimary.hex = '#F8F9FA'; });
    expect(badContrast.ok).toBe(false);

    const badKdsBorder = runWithMutated((d) => {
      d.contrastPairs.push({
        theme: 'kds_high_contrast',
        name: 'borderStrong_on_surfaceElevated',
        fg: 'borderStrong',
        bg: 'surfaceElevated',
        minRatio: 7.0,
      });
    });
    expect(badKdsBorder.ok).toBe(false);
  });
});
