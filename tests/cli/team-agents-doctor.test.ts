// ==============================================================================
// Test Suite: Universal CLI Agent Orchestration & Team Roster Verification
// Verifies .agents/team-roster.yaml, 8 role specs, skills, workflows,
// fail-closed cross-harness checks, and @culinaryos/agent-center reading.
// ==============================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'bun:test';
import {
  parseTeamRosterYaml,
  readAgentCenterMissions,
  resolveRepoRoot,
  validateAgentOrchestration,
} from '../../cli/src/commands/team.ts';
import { runDoctor } from '../../cli/src/commands/system.ts';

function copyTreeFiltered(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyTreeFiltered(from, to);
    } else if (entry.isFile()) {
      fs.copyFileSync(from, to);
    }
  }
}

function createTempOrchestrationRepo(mutate?: (tmpRoot: string) => void): string {
  const realRoot = resolveRepoRoot();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cos-agents-test-'));

  copyTreeFiltered(path.join(realRoot, '.agents', 'agents'), path.join(tmpRoot, '.agents', 'agents'));
  copyTreeFiltered(path.join(realRoot, '.agents', 'skills'), path.join(tmpRoot, '.agents', 'skills'));
  copyTreeFiltered(path.join(realRoot, '.agents', 'workflows'), path.join(tmpRoot, '.agents', 'workflows'));
  fs.copyFileSync(
    path.join(realRoot, '.agents', 'team-roster.yaml'),
    path.join(tmpRoot, '.agents', 'team-roster.yaml'),
  );
  fs.mkdirSync(path.join(tmpRoot, '.agent', 'rules'), { recursive: true });
  fs.copyFileSync(
    path.join(realRoot, '.agent', 'rules', 'agents.md'),
    path.join(tmpRoot, '.agent', 'rules', 'agents.md'),
  );
  fs.copyFileSync(path.join(realRoot, 'opencode.json'), path.join(tmpRoot, 'opencode.json'));
  fs.copyFileSync(path.join(realRoot, '.gitignore'), path.join(tmpRoot, '.gitignore'));
  fs.mkdirSync(path.join(tmpRoot, 'docs'), { recursive: true });
  fs.copyFileSync(
    path.join(realRoot, 'docs', 'AI_SHARED_LEDGER.md'),
    path.join(tmpRoot, 'docs', 'AI_SHARED_LEDGER.md'),
  );

  mutate?.(tmpRoot);
  return tmpRoot;
}

describe('Universal CLI: team orchestration & doctor agents', () => {
  it('1. Validates repository .agents orchestration manifest cleanly', () => {
    const res = validateAgentOrchestration();
    expect(res.ok).toBe(true);
    expect(res.schemaVersion).toBe(1);
    expect(res.roleCount).toBeGreaterThanOrEqual(8);
    expect(res.skillCount).toBeGreaterThanOrEqual(11);
    expect(res.workflowCount).toBeGreaterThanOrEqual(4);
    expect(res.errors.length).toBe(0);
  });

  it('2. Executes culinary system doctor agents and returns true', async () => {
    const passed = await runDoctor('agents');
    expect(passed).toBe(true);
  });

  it('3. Parses all 8 canonical roles and budget gates from .agents/team-roster.yaml', () => {
    const root = resolveRepoRoot();
    const roster = parseTeamRosterYaml(
      fs.readFileSync(path.join(root, '.agents', 'team-roster.yaml'), 'utf-8'),
    );
    const ids = roster.roles.map((r) => r.id);
    for (const req of [
      'orchestrator',
      'researcher',
      'planner',
      'rust-backend-dev',
      'ui-amber-dev',
      'saas-cloud-dev',
      'qa-verifier',
      'security-auditor',
    ]) {
      expect(ids.includes(req)).toBe(true);
    }
    expect(roster.budget_gates.alert_pct).toBe(60);
    expect(roster.budget_gates.throttle_pct).toBe(80);
    expect(roster.budget_gates.hard_stop_pct).toBe(100);
  });

  it('4. Fails closed on missing role, missing skill, missing spec, stale model, or unknown handoff target', () => {
    const scenarios: Array<(root: string) => void> = [
      (root) => {
        const p = path.join(root, '.agents', 'team-roster.yaml');
        const stripped = fs.readFileSync(p, 'utf-8').replace(/id:\s*planner/, 'id: removed_planner');
        fs.writeFileSync(p, stripped, 'utf-8');
      },
      (root) => {
        fs.rmSync(path.join(root, '.agents', 'skills', 'culinaryos-plan'), {
          recursive: true,
          force: true,
        });
      },
      (root) => {
        fs.rmSync(path.join(root, '.agents', 'agents', 'researcher.md'));
      },
      (root) => {
        fs.writeFileSync(
          path.join(root, 'opencode.json'),
          JSON.stringify({ model: 'google/gemini-1.5-pro' }),
          'utf-8',
        );
      },
      (root) => {
        const p = path.join(root, '.agents', 'team-roster.yaml');
        const broken = fs
          .readFileSync(p, 'utf-8')
          .replace('- security-auditor', '- nonexistent-reviewer');
        fs.writeFileSync(p, broken, 'utf-8');
      },
    ];

    for (const mutate of scenarios) {
      const tmp = createTempOrchestrationRepo(mutate);
      try {
        const prevExit = process.exitCode;
        const res = validateAgentOrchestration(tmp);
        process.exitCode = prevExit;
        expect(res.ok).toBe(false);
        expect(res.errors.length).toBeGreaterThan(0);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
  });

  it('4b. Rejects __proto__ YAML keys and path traversal in spec_path or ledger_path', () => {
    expect(() =>
      parseTeamRosterYaml('schema_version: 1\nproject: CulinaryOS\n__proto__:\n  polluted: true\n'),
    ).toThrow(/Forbidden YAML key/);

    const traversalScenarios: Array<(root: string) => void> = [
      (root) => {
        const p = path.join(root, '.agents', 'team-roster.yaml');
        const txt = fs
          .readFileSync(p, 'utf-8')
          .replace('spec_path: .agents/agents/planner.md', 'spec_path: ../../outside.md');
        fs.writeFileSync(p, txt, 'utf-8');
      },
      (root) => {
        const p = path.join(root, '.agents', 'team-roster.yaml');
        const txt = fs
          .readFileSync(p, 'utf-8')
          .replace('ledger_path: docs/AI_SHARED_LEDGER.md', 'ledger_path: ../outside-ledger.md');
        fs.writeFileSync(p, txt, 'utf-8');
      },
    ];

    for (const mutate of traversalScenarios) {
      const tmp = createTempOrchestrationRepo(mutate);
      try {
        const res = validateAgentOrchestration(tmp);
        expect(res.ok).toBe(false);
        expect(res.errors.some((e) => /contained within repo root/i.test(e))).toBe(true);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
  });

  it('5. Reads synthetic @culinaryos/agent-center mission, tasks, budget_summary, and checkpoints cleanly', () => {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'cos-agent-center-read-'));
    try {
      const mDir = path.join(tmpData, 'missions', 'm-test');
      const ckDir = path.join(mDir, 'checkpoints');
      fs.mkdirSync(ckDir, { recursive: true });

      fs.writeFileSync(
        path.join(mDir, 'mission.json'),
        JSON.stringify({
          mission_id: 'm-test',
          title: 'Track 1 Agent Orchestration Verification',
          status: 'active',
          budget_policy: {
            max_mission_usd: 20,
            reserve_reporting_usd: 2,
            alert_pct: 0.6,
            throttle_pct: 0.8,
            hard_stop_pct: 1,
          },
        }),
        'utf-8',
      );
      fs.writeFileSync(
        path.join(mDir, 'tasks.json'),
        JSON.stringify({
          't-1': {
            task_id: 't-1',
            title: 'Verify team CLI',
            role: 'orchestrator',
            stage: 'STAGE_3_EXECUTION',
            status: 'in_progress',
            assigned_agent: 'claude',
          },
        }),
        'utf-8',
      );
      fs.writeFileSync(
        path.join(mDir, 'budget_summary.json'),
        JSON.stringify({
          mission_id: 'm-test',
          spent_micros: 1_250_000,
          alerts_emitted: [],
          updated_at: '2026-11-30T13:30:00Z',
        }),
        'utf-8',
      );
      fs.writeFileSync(
        path.join(ckDir, 't-1.json'),
        JSON.stringify({
          checkpoint_id: 'CHK-001',
          task_id: 't-1',
          stage: 'STAGE_4_EVALUATION',
          agent: 'codex',
          model: 'gpt-5',
          provider: 'openai',
          next_step: 'Run Rule 10 security audit',
          recovery_instructions: 'Inspect git diff main..HEAD',
          heartbeat_utc: '2026-11-30T13:31:00Z',
        }),
        'utf-8',
      );

      const missions = readAgentCenterMissions(tmpData);
      expect(missions.length).toBe(1);
      const m = missions[0]!;
      expect(m.mission_id).toBe('m-test');
      expect(m.budget.spent_usd).toBe(1.25);
      expect(m.tasks.length).toBe(1);
      expect(m.tasks[0]!.task_id).toBe('t-1');
      expect(m.checkpoints.length).toBe(1);
      expect(m.checkpoints[0]!.checkpoint_id).toBe('CHK-001');
      expect(m.checkpoints[0]!.next_step).toBe('Run Rule 10 security audit');
    } finally {
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  });
});
