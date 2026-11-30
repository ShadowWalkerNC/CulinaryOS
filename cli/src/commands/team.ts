import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import chalk from 'chalk';
import { table } from 'table';

export const REQUIRED_ROSTER_ROLES = [
  'orchestrator',
  'researcher',
  'planner',
  'rust-backend-dev',
  'ui-amber-dev',
  'saas-cloud-dev',
  'qa-verifier',
  'security-auditor',
] as const;

export interface RosterDefaults {
  max_parallel_workers: number;
  max_delegation_depth: number;
  max_retries: number;
  ledger_path: string;
  agent_center_data_dir: string;
  require_pr_review: boolean;
}

export interface RosterBudgetGates {
  alert_pct: number;
  throttle_pct: number;
  reserve_reporting_pct: number;
  hard_stop_pct: number;
  max_mission_usd: number;
  reserve_reporting_usd: number;
}

export interface RosterRole {
  id: string;
  title: string;
  spec_path: string;
  mode: string;
  primary_provider: string;
  fallback_provider: string;
  slash_trigger: string;
  skills: string[];
  owned_paths: string[];
  handoff_to: string[];
}

export interface RosterWorkflow {
  id: string;
  title: string;
  path: string;
  stages: string[];
}

export interface RosterSkillEntry {
  id: string;
  path: string;
  scope: string;
  owner_roles: string[];
}

export interface TeamRoster {
  schema_version: number;
  project: string;
  updated?: string | undefined;
  defaults: RosterDefaults;
  budget_gates: RosterBudgetGates;
  handoff_contract: {
    required_fields: string[];
  };
  roles: RosterRole[];
  workflows: RosterWorkflow[];
  skills: RosterSkillEntry[];
}

export interface OrchestrationCheckResult {
  name: string;
  ok: boolean;
  info: string;
}

export interface AgentOrchestrationAuditResult {
  ok: boolean;
  repoRoot: string;
  schemaVersion: number | null;
  roleCount: number;
  skillCount: number;
  workflowCount: number;
  checks: OrchestrationCheckResult[];
  errors: string[];
}

export interface AgentCenterTaskSnapshot {
  task_id: string;
  title?: string | undefined;
  role?: string | undefined;
  status?: string | undefined;
  stage?: string | undefined;
  assigned_agent?: string | undefined;
  spent_usd?: number | undefined;
  updated_at?: string | undefined;
}

export interface AgentCenterCheckpointSnapshot {
  checkpoint_id?: string | undefined;
  task_id: string;
  stage?: string | undefined;
  agent?: string | undefined;
  model?: string | undefined;
  provider?: string | undefined;
  next_step?: string | undefined;
  recovery_instructions?: string | undefined;
  heartbeat_utc?: string | undefined;
}

export interface AgentCenterMissionSnapshot {
  mission_id: string;
  title?: string | undefined;
  status?: string | undefined;
  budget: {
    max_mission_usd: number;
    reserve_reporting_usd: number;
    alert_pct: number;
    throttle_pct: number;
    hard_stop_pct: number;
    spent_usd: number;
    spent_micros: number;
    alerts_emitted: string[];
    updated_at?: string | undefined;
  };
  tasks: AgentCenterTaskSnapshot[];
  checkpoints: AgentCenterCheckpointSnapshot[];
}

interface YamlLine {
  indent: number;
  text: string;
  lineNo: number;
}

/** Resolve the CulinaryOS repository root from an override or current working/build location. */
export function resolveRepoRoot(rootOverride?: string): string {
  if (rootOverride) return path.resolve(rootOverride);
  const candidates = [
    process.cwd(),
    path.resolve(__dirname, '../..'),
    path.resolve(__dirname, '../../..'),
  ];
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'AGENTS.md')) ||
      fs.existsSync(path.join(candidate, '.agents', 'team-roster.yaml'))
    ) {
      return candidate;
    }
  }
  return process.cwd();
}

function stripYamlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if ((ch === '"' || ch === "'") && line[i - 1] !== '\\') {
      if (quote === null) quote = ch;
      else if (quote === ch) quote = null;
    } else if (ch === '#' && quote === null) {
      if (i === 0 || /\s/.test(line[i - 1]!)) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

function preprocessYamlLines(raw: string): YamlLine[] {
  const result: YamlLine[] = [];
  const rawLines = raw.split(/\r?\n/);
  for (let idx = 0; idx < rawLines.length; idx++) {
    const withoutComment = stripYamlComment(rawLines[idx]!);
    if (!withoutComment.trim()) continue;
    if (/^\t+/.test(withoutComment)) {
      throw new Error(`YAML line ${idx + 1} uses tabs for indentation`);
    }
    const indent = withoutComment.length - withoutComment.trimStart().length;
    const text = withoutComment.trim();
    if (text === '---' && result.length === 0) continue;
    result.push({ indent, text, lineNo: idx + 1 });
  }
  return result;
}

function parseYamlScalar(rawVal: string): unknown {
  const val = rawVal.trim();
  if (val === '[]') return [];
  if (val === '{}') return {};
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null' || val === '~') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(val)) return Number(val);
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    return val.slice(1, -1);
  }
  return val;
}

function splitYamlKeyValue(text: string): { key: string; rest: string } | null {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if ((ch === '"' || ch === "'") && text[i - 1] !== '\\') {
      if (quote === null) quote = ch;
      else if (quote === ch) quote = null;
    } else if (ch === ':' && quote === null) {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) {
        const key = text.slice(0, i).trim().replace(/^["']|["']$/g, '');
        const rest = text.slice(i + 1).trim();
        return key ? { key, rest } : null;
      }
    }
  }
  return null;
}

function isSequenceItem(text: string): boolean {
  return text === '-' || text.startsWith('- ');
}

function parseYamlBlock(lines: YamlLine[], startIdx: number, expectedIndent: number): [unknown, number] {
  if (startIdx >= lines.length) return [{}, startIdx];
  const first = lines[startIdx]!;
  if (isSequenceItem(first.text)) {
    return parseYamlSequence(lines, startIdx, expectedIndent);
  }
  return parseYamlMapping(lines, startIdx, expectedIndent);
}

function parseYamlSequence(lines: YamlLine[], startIdx: number, seqIndent: number): [unknown[], number] {
  const items: unknown[] = [];
  let idx = startIdx;

  while (idx < lines.length) {
    const line = lines[idx]!;
    if (line.indent < seqIndent) break;
    if (line.indent > seqIndent) {
      throw new Error(`Unexpected indentation at YAML line ${line.lineNo}`);
    }
    if (!isSequenceItem(line.text)) break;

    const afterDash = line.text === '-' ? '' : line.text.slice(2).trim();
    if (!afterDash) {
      idx++;
      if (idx < lines.length && lines[idx]!.indent > seqIndent) {
        const [nested, nextIdx] = parseYamlBlock(lines, idx, lines[idx]!.indent);
        items.push(nested);
        idx = nextIdx;
      } else {
        items.push(null);
      }
      continue;
    }

    const kv = splitYamlKeyValue(afterDash);
    if (kv) {
      const virtualIndent = seqIndent + 2;
      const slice: YamlLine[] = [{ indent: virtualIndent, text: afterDash, lineNo: line.lineNo }];
      let lookahead = idx + 1;
      while (lookahead < lines.length && lines[lookahead]!.indent > seqIndent) {
        slice.push(lines[lookahead]!);
        lookahead++;
      }
      const [mapItem] = parseYamlMapping(slice, 0, virtualIndent);
      items.push(mapItem);
      idx = lookahead;
    } else {
      items.push(parseYamlScalar(afterDash));
      idx++;
    }
  }

  return [items, idx];
}

const FORBIDDEN_YAML_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function parseYamlMapping(
  lines: YamlLine[],
  startIdx: number,
  mapIndent: number,
): [Record<string, unknown>, number] {
  const obj = Object.create(null) as Record<string, unknown>;
  let idx = startIdx;

  while (idx < lines.length) {
    const line = lines[idx]!;
    if (line.indent < mapIndent) break;
    if (line.indent > mapIndent) {
      throw new Error(`Unexpected indentation at YAML line ${line.lineNo}`);
    }
    if (isSequenceItem(line.text)) break;

    const kv = splitYamlKeyValue(line.text);
    if (!kv) {
      throw new Error(`Expected "key: value" at YAML line ${line.lineNo}`);
    }
    if (FORBIDDEN_YAML_KEYS.has(kv.key)) {
      throw new Error(`Forbidden YAML key "${kv.key}" at line ${line.lineNo}`);
    }

    idx++;
    if (kv.rest === '>' || kv.rest === '>-' || kv.rest === '|' || kv.rest === '|-') {
      const separator = kv.rest.startsWith('>') ? ' ' : '\n';
      const chunks: string[] = [];
      while (idx < lines.length && lines[idx]!.indent > mapIndent) {
        chunks.push(lines[idx]!.text);
        idx++;
      }
      obj[kv.key] = chunks.join(separator);
      continue;
    }
    if (kv.rest.length > 0) {
      obj[kv.key] = parseYamlScalar(kv.rest);
      continue;
    }

    const next = lines[idx];
    if (!next) {
      obj[kv.key] = {};
    } else if (isSequenceItem(next.text) && next.indent >= mapIndent) {
      const [seqVal, nextIdx] = parseYamlSequence(lines, idx, next.indent);
      obj[kv.key] = seqVal;
      idx = nextIdx;
    } else if (next.indent > mapIndent) {
      const [nestedVal, nextIdx] = parseYamlBlock(lines, idx, next.indent);
      obj[kv.key] = nestedVal;
      idx = nextIdx;
    } else {
      obj[kv.key] = {};
    }
  }

  return [obj, idx];
}

function parseSimpleYamlDocument(raw: string): Record<string, unknown> {
  const lines = preprocessYamlLines(raw);
  if (lines.length === 0) {
    throw new Error('YAML document is empty');
  }
  const [parsed] = parseYamlBlock(lines, 0, lines[0]!.indent);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Top-level YAML value must be a mapping object');
  }
  return parsed as Record<string, unknown>;
}

/** Parse `.agents/team-roster.yaml` without external YAML dependencies. */
export function parseTeamRosterYaml(raw: string): TeamRoster {
  const doc = parseSimpleYamlDocument(raw);
  const asRecord = (val: unknown, label: string): Record<string, unknown> => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      throw new Error(`Roster section "${label}" must be an object`);
    }
    return val as Record<string, unknown>;
  };
  const asString = (val: unknown, label: string): string => {
    if (typeof val !== 'string' || !val.trim()) {
      throw new Error(`Roster field "${label}" must be a non-empty string`);
    }
    return val.trim();
  };
  const asNumber = (val: unknown, label: string): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new Error(`Roster field "${label}" must be a finite number`);
    }
    return val;
  };
  const asStringList = (val: unknown, label: string): string[] => {
    if (!Array.isArray(val)) {
      throw new Error(`Roster field "${label}" must be a string list`);
    }
    return val.map((entry, idx) => asString(entry, `${label}[${idx}]`));
  };

  const defaultsRaw = asRecord(doc.defaults, 'defaults');
  const budgetRaw = asRecord(doc.budget_gates, 'budget_gates');
  const handoffRaw = asRecord(doc.handoff_contract, 'handoff_contract');

  if (!Array.isArray(doc.roles)) throw new Error('Roster field "roles" must be a list');
  if (!Array.isArray(doc.workflows)) throw new Error('Roster field "workflows" must be a list');
  if (!Array.isArray(doc.skills)) throw new Error('Roster field "skills" must be a list');

  const roles: RosterRole[] = doc.roles.map((item, idx) => {
    const r = asRecord(item, `roles[${idx}]`);
    return {
      id: asString(r.id, `roles[${idx}].id`),
      title: asString(r.title, `roles[${idx}].title`),
      spec_path: asString(r.spec_path, `roles[${idx}].spec_path`),
      mode: asString(r.mode, `roles[${idx}].mode`),
      primary_provider: asString(r.primary_provider, `roles[${idx}].primary_provider`),
      fallback_provider: asString(r.fallback_provider, `roles[${idx}].fallback_provider`),
      slash_trigger: asString(r.slash_trigger, `roles[${idx}].slash_trigger`),
      skills: asStringList(r.skills, `roles[${idx}].skills`),
      owned_paths: asStringList(r.owned_paths, `roles[${idx}].owned_paths`),
      handoff_to: asStringList(r.handoff_to, `roles[${idx}].handoff_to`),
    };
  });

  const workflows: RosterWorkflow[] = doc.workflows.map((item, idx) => {
    const w = asRecord(item, `workflows[${idx}]`);
    return {
      id: asString(w.id, `workflows[${idx}].id`),
      title: asString(w.title, `workflows[${idx}].title`),
      path: asString(w.path, `workflows[${idx}].path`),
      stages: asStringList(w.stages, `workflows[${idx}].stages`),
    };
  });

  const skills: RosterSkillEntry[] = doc.skills.map((item, idx) => {
    const s = asRecord(item, `skills[${idx}]`);
    return {
      id: asString(s.id, `skills[${idx}].id`),
      path: asString(s.path, `skills[${idx}].path`),
      scope: asString(s.scope, `skills[${idx}].scope`),
      owner_roles: asStringList(s.owner_roles, `skills[${idx}].owner_roles`),
    };
  });

  return {
    schema_version: asNumber(doc.schema_version, 'schema_version'),
    project: asString(doc.project, 'project'),
    updated: typeof doc.updated === 'string' ? doc.updated : undefined,
    defaults: {
      max_parallel_workers: asNumber(defaultsRaw.max_parallel_workers, 'defaults.max_parallel_workers'),
      max_delegation_depth: asNumber(defaultsRaw.max_delegation_depth, 'defaults.max_delegation_depth'),
      max_retries: asNumber(defaultsRaw.max_retries, 'defaults.max_retries'),
      ledger_path: asString(defaultsRaw.ledger_path, 'defaults.ledger_path'),
      agent_center_data_dir: asString(defaultsRaw.agent_center_data_dir, 'defaults.agent_center_data_dir'),
      require_pr_review: defaultsRaw.require_pr_review === true,
    },
    budget_gates: {
      alert_pct: asNumber(budgetRaw.alert_pct, 'budget_gates.alert_pct'),
      throttle_pct: asNumber(budgetRaw.throttle_pct, 'budget_gates.throttle_pct'),
      reserve_reporting_pct: asNumber(
        budgetRaw.reserve_reporting_pct,
        'budget_gates.reserve_reporting_pct',
      ),
      hard_stop_pct: asNumber(budgetRaw.hard_stop_pct, 'budget_gates.hard_stop_pct'),
      max_mission_usd: asNumber(budgetRaw.max_mission_usd, 'budget_gates.max_mission_usd'),
      reserve_reporting_usd: asNumber(
        budgetRaw.reserve_reporting_usd,
        'budget_gates.reserve_reporting_usd',
      ),
    },
    handoff_contract: {
      required_fields: asStringList(handoffRaw.required_fields, 'handoff_contract.required_fields'),
    },
    roles,
    workflows,
    skills,
  };
}

function parseFrontmatterBlock(raw: string): Record<string, unknown> | null {
  const match = /^\s*---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!match?.[1]) return null;
  try {
    return parseSimpleYamlDocument(match[1]);
  } catch {
    return null;
  }
}

function safeReadJson<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

const SAFE_SKILL_ID_RE = /^[a-z0-9][a-z0-9_-]*$/i;

/** Resolve a repository-relative path and return null if it escapes repoRoot or uses absolute/drive segments. */
function resolveContainedPath(repoRoot: string, relPath: string): string | null {
  const trimmed = relPath.trim();
  if (!trimmed || trimmed.includes('\0') || path.isAbsolute(trimmed) || /^[a-zA-Z]:/.test(trimmed)) {
    return null;
  }
  const base = path.resolve(repoRoot);
  const resolved = path.resolve(base, trimmed);
  const baseWithSep = base.endsWith(path.sep) ? base : `${base}${path.sep}`;
  if (process.platform === 'win32') {
    if (!resolved.toLowerCase().startsWith(baseWithSep.toLowerCase())) {
      return null;
    }
  } else if (!resolved.startsWith(baseWithSep)) {
    return null;
  }
  return resolved;
}

/** Fail-closed audit of the CulinaryOS multi-agent roster, specs, skills, workflows, and harness hygiene. */
export function validateAgentOrchestration(rootOverride?: string): AgentOrchestrationAuditResult {
  const repoRoot = resolveRepoRoot(rootOverride);
  const rosterPath = path.join(repoRoot, '.agents', 'team-roster.yaml');
  const checks: OrchestrationCheckResult[] = [];
  const errors: string[] = [];

  let roster: TeamRoster | null = null;
  let schemaVersion: number | null = null;

  if (!fs.existsSync(rosterPath)) {
    const msg = 'Missing .agents/team-roster.yaml';
    errors.push(msg);
    checks.push({ name: 'Team Roster Manifest & Schema', ok: false, info: msg });
    return {
      ok: false,
      repoRoot,
      schemaVersion: null,
      roleCount: 0,
      skillCount: 0,
      workflowCount: 0,
      checks,
      errors,
    };
  }

  try {
    roster = parseTeamRosterYaml(fs.readFileSync(rosterPath, 'utf-8'));
    schemaVersion = roster.schema_version;
  } catch (err: any) {
    const msg = `Invalid .agents/team-roster.yaml: ${err?.message || String(err)}`;
    errors.push(msg);
    checks.push({ name: 'Team Roster Manifest & Schema', ok: false, info: msg });
    return {
      ok: false,
      repoRoot,
      schemaVersion: null,
      roleCount: 0,
      skillCount: 0,
      workflowCount: 0,
      checks,
      errors,
    };
  }

  const roleIds = new Set(roster.roles.map((r) => r.id));
  const missingRoles = REQUIRED_ROSTER_ROLES.filter((id) => !roleIds.has(id));
  const schemaOk = roster.schema_version === 1 && missingRoles.length === 0 && roleIds.size === roster.roles.length;
  if (!schemaOk) {
    if (roster.schema_version !== 1) errors.push(`Unsupported schema_version ${roster.schema_version} (expected 1)`);
    if (missingRoles.length > 0) errors.push(`Missing required roles: ${missingRoles.join(', ')}`);
    if (roleIds.size !== roster.roles.length) errors.push('Duplicate role id detected in roster');
  }
  checks.push({
    name: 'Team Roster Manifest & Schema',
    ok: schemaOk,
    info: schemaOk
      ? `schema_version=${roster.schema_version}, all ${roster.roles.length} canonical roles defined.`
      : errors.join('; '),
  });

  // Role specs, modes, handoffs & skills check
  const roleErrors: string[] = [];
  const referencedSkills = new Set<string>(roster.skills.map((s) => s.id));
  for (const role of roster.roles) {
    if (role.mode !== 'read-only' && role.mode !== 'write') {
      roleErrors.push(`Role "${role.id}" has invalid mode "${role.mode}"`);
    }
    if (role.mode === 'read-only' && role.owned_paths.length > 0) {
      roleErrors.push(`Read-only role "${role.id}" must have empty owned_paths`);
    }
    if (role.skills.length === 0) {
      roleErrors.push(`Role "${role.id}" declares zero skills`);
    }
    const specFile = resolveContainedPath(repoRoot, role.spec_path);
    if (!specFile) {
      roleErrors.push(
        `Role "${role.id}" spec_path "${role.spec_path}" must be contained within repo root`,
      );
    } else if (!fs.existsSync(specFile)) {
      roleErrors.push(`Role "${role.id}" missing spec file "${role.spec_path}"`);
    } else {
      const fm = parseFrontmatterBlock(fs.readFileSync(specFile, 'utf-8'));
      if (!fm || fm.id !== role.id) {
        roleErrors.push(`Role spec "${role.spec_path}" frontmatter id does not match "${role.id}"`);
      }
    }
    for (const target of role.handoff_to) {
      if (!roleIds.has(target)) {
        roleErrors.push(`Role "${role.id}" handoff_to references unknown role "${target}"`);
      }
    }
    for (const skill of role.skills) {
      referencedSkills.add(skill);
    }
  }
  for (const skillId of referencedSkills) {
    if (!SAFE_SKILL_ID_RE.test(skillId)) {
      roleErrors.push(`Skill identifier "${skillId}" contains invalid path characters`);
      continue;
    }
    const skillPath = resolveContainedPath(repoRoot, `.agents/skills/${skillId}/SKILL.md`);
    if (!skillPath || !fs.existsSync(skillPath)) {
      roleErrors.push(`Referenced skill missing on disk: .agents/skills/${skillId}/SKILL.md`);
      continue;
    }
    const fm = parseFrontmatterBlock(fs.readFileSync(skillPath, 'utf-8'));
    if (
      !fm ||
      typeof fm.name !== 'string' ||
      !fm.name.trim() ||
      typeof fm.description !== 'string' ||
      !fm.description.trim()
    ) {
      roleErrors.push(`Skill "${skillId}" missing valid YAML name/description frontmatter`);
    }
  }
  errors.push(...roleErrors);
  checks.push({
    name: 'Agent Role Specs, Handoffs & Skills',
    ok: roleErrors.length === 0,
    info:
      roleErrors.length === 0
        ? `Verified ${roster.roles.length} agent specs, handoff targets, and ${referencedSkills.size} SKILL.md manifests.`
        : roleErrors.join('; '),
  });

  // Workflows check
  const workflowErrors: string[] = [];
  if (roster.workflows.length === 0) {
    workflowErrors.push('Roster defines zero workflows');
  }
  for (const wf of roster.workflows) {
    const expectedRel = `.agents/workflows/${wf.id}.md`;
    const actualRel = wf.path.replace(/\\/g, '/');
    if (actualRel !== expectedRel) {
      workflowErrors.push(`Workflow "${wf.id}" path "${wf.path}" must equal "${expectedRel}"`);
    }
    if (!fs.existsSync(path.join(repoRoot, expectedRel))) {
      workflowErrors.push(`Missing workflow playbook: ${expectedRel}`);
    }
    if (wf.stages.length === 0) {
      workflowErrors.push(`Workflow "${wf.id}" declares zero stages`);
    }
  }
  errors.push(...workflowErrors);
  checks.push({
    name: 'Workflow Playbooks & Stage Contracts',
    ok: workflowErrors.length === 0,
    info:
      workflowErrors.length === 0
        ? `Verified ${roster.workflows.length} workflow playbooks under .agents/workflows/.`
        : workflowErrors.join('; '),
  });

  // Budget & concurrency gates
  const budgetErrors: string[] = [];
  const { alert_pct, throttle_pct, reserve_reporting_pct, hard_stop_pct, max_mission_usd, reserve_reporting_usd } =
    roster.budget_gates;
  if (!(alert_pct > 0 && alert_pct < throttle_pct && throttle_pct < hard_stop_pct && hard_stop_pct === 100)) {
    budgetErrors.push(
      `Invalid budget_gates percentages (alert=${alert_pct}, throttle=${throttle_pct}, hard_stop=${hard_stop_pct})`,
    );
  }
  if (reserve_reporting_pct < 0 || reserve_reporting_pct >= 100) {
    budgetErrors.push(`Invalid reserve_reporting_pct=${reserve_reporting_pct}`);
  }
  if (!(max_mission_usd > 0 && reserve_reporting_usd >= 0 && reserve_reporting_usd < max_mission_usd)) {
    budgetErrors.push('Invalid max_mission_usd / reserve_reporting_usd bounds');
  }
  const maxPar = roster.defaults.max_parallel_workers;
  if (!Number.isInteger(maxPar) || maxPar < 1 || maxPar > 3) {
    budgetErrors.push(`defaults.max_parallel_workers must be integer 1..3 (got ${maxPar})`);
  }
  errors.push(...budgetErrors);
  checks.push({
    name: 'Budget Gates & Parallel Worker Limits',
    ok: budgetErrors.length === 0,
    info:
      budgetErrors.length === 0
        ? `Gates ${alert_pct}/${throttle_pct}/${hard_stop_pct}% (reserve ${reserve_reporting_pct}%), max_parallel=${maxPar}.`
        : budgetErrors.join('; '),
  });

  // Cross-harness & repo hygiene check
  const hygieneErrors: string[] = [];
  const agentRulesPath = path.join(repoRoot, '.agent', 'rules', 'agents.md');
  if (!fs.existsSync(agentRulesPath)) {
    hygieneErrors.push('Missing .agent/rules/agents.md');
  } else if (fs.readFileSync(agentRulesPath, 'utf-8').includes('dcc5aa3')) {
    hygieneErrors.push('.agent/rules/agents.md contains stale dcc5aa3 revision marker');
  }

  const openCodePath = path.join(repoRoot, 'opencode.json');
  if (!fs.existsSync(openCodePath)) {
    hygieneErrors.push('Missing opencode.json');
  } else {
    const ocRaw = fs.readFileSync(openCodePath, 'utf-8');
    if (ocRaw.includes('gemini-1.5-pro')) {
      hygieneErrors.push('opencode.json still references deprecated gemini-1.5-pro model');
    }
  }

  const gitignorePath = path.join(repoRoot, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    hygieneErrors.push('Missing .gitignore');
  } else {
    const giRaw = fs.readFileSync(gitignorePath, 'utf-8');
    for (const reqNegation of [
      '!.agents/team-roster.yaml',
      '!.agents/agents/',
      '!.agents/skills/',
      '!.agents/workflows/',
    ]) {
      if (!giRaw.includes(reqNegation)) {
        hygieneErrors.push(`.gitignore missing required un-ignore rule "${reqNegation}"`);
      }
    }
  }

  const ledgerPath = resolveContainedPath(repoRoot, roster.defaults.ledger_path);
  if (!ledgerPath) {
    hygieneErrors.push(
      `defaults.ledger_path "${roster.defaults.ledger_path}" must be contained within repo root`,
    );
  } else if (!fs.existsSync(ledgerPath)) {
    hygieneErrors.push(`Missing shared ledger at "${roster.defaults.ledger_path}"`);
  }

  errors.push(...hygieneErrors);
  checks.push({
    name: 'Cross-Harness Configs, Gitignore & Shared Ledger Hygiene',
    ok: hygieneErrors.length === 0,
    info:
      hygieneErrors.length === 0
        ? 'Verified .agent/rules/agents.md sync, opencode.json model, .gitignore exceptions, and shared ledger.'
        : hygieneErrors.join('; '),
  });

  return {
    ok: errors.length === 0,
    repoRoot,
    schemaVersion,
    roleCount: roster.roles.length,
    skillCount: referencedSkills.size,
    workflowCount: roster.workflows.length,
    checks,
    errors,
  };
}

/** Read persisted missions, tasks, budget summaries, and checkpoints from `.agent-center-data`. */
export function readAgentCenterMissions(dataDir: string): AgentCenterMissionSnapshot[] {
  const missionsRoot = path.join(dataDir, 'missions');
  if (!fs.existsSync(missionsRoot)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs
      .readdirSync(missionsRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }

  const missions: AgentCenterMissionSnapshot[] = [];

  for (const dir of entries) {
    const missionId = dir.name;
    const missionDir = path.join(missionsRoot, missionId);
    const missionRaw = safeReadJson<Record<string, any> | null>(
      path.join(missionDir, 'mission.json'),
      null,
    );
    const budgetRaw = safeReadJson<Record<string, any> | null>(
      path.join(missionDir, 'budget_summary.json'),
      null,
    );
    const tasksRaw = safeReadJson<Record<string, any> | any[] | null>(
      path.join(missionDir, 'tasks.json'),
      null,
    );

    const taskList: AgentCenterTaskSnapshot[] = [];
    const taskValues = Array.isArray(tasksRaw)
      ? tasksRaw
      : tasksRaw && typeof tasksRaw === 'object'
        ? Object.values(tasksRaw)
        : [];
    for (const rawTask of taskValues) {
      if (!rawTask || typeof rawTask !== 'object') continue;
      const taskId = String(rawTask.task_id ?? rawTask.id ?? '');
      if (!taskId) continue;
      taskList.push({
        task_id: taskId,
        title: typeof rawTask.title === 'string' ? rawTask.title : undefined,
        role: typeof rawTask.role === 'string' ? rawTask.role : undefined,
        status: typeof rawTask.status === 'string' ? rawTask.status : undefined,
        stage: typeof rawTask.stage === 'string' ? rawTask.stage : undefined,
        assigned_agent:
          typeof rawTask.assigned_agent === 'string' ? rawTask.assigned_agent : undefined,
        spent_usd: typeof rawTask.spent_usd === 'number' ? rawTask.spent_usd : undefined,
        updated_at: typeof rawTask.updated_at === 'string' ? rawTask.updated_at : undefined,
      });
    }
    taskList.sort((a, b) => a.task_id.localeCompare(b.task_id));

    const checkpointsDir = path.join(missionDir, 'checkpoints');
    const checkpoints: AgentCenterCheckpointSnapshot[] = [];
    if (fs.existsSync(checkpointsDir)) {
      let ckFiles: fs.Dirent[] = [];
      try {
        ckFiles = fs
          .readdirSync(checkpointsDir, { withFileTypes: true })
          .filter((f) => f.isFile() && f.name.endsWith('.json') && !f.name.endsWith('.history.json'))
          .sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        ckFiles = [];
      }
      for (const ckFile of ckFiles) {
        const ckRaw = safeReadJson<Record<string, any> | null>(
          path.join(checkpointsDir, ckFile.name),
          null,
        );
        if (!ckRaw) continue;
        checkpoints.push({
          checkpoint_id:
            typeof ckRaw.checkpoint_id === 'string' ? ckRaw.checkpoint_id : undefined,
          task_id: String(ckRaw.task_id ?? ckFile.name.replace(/\.json$/, '')),
          stage: typeof ckRaw.stage === 'string' ? ckRaw.stage : undefined,
          agent: typeof ckRaw.agent === 'string' ? ckRaw.agent : undefined,
          model: typeof ckRaw.model === 'string' ? ckRaw.model : undefined,
          provider: typeof ckRaw.provider === 'string' ? ckRaw.provider : undefined,
          next_step: typeof ckRaw.next_step === 'string' ? ckRaw.next_step : undefined,
          recovery_instructions:
            typeof ckRaw.recovery_instructions === 'string'
              ? ckRaw.recovery_instructions
              : undefined,
          heartbeat_utc:
            typeof ckRaw.heartbeat_utc === 'string' ? ckRaw.heartbeat_utc : undefined,
        });
      }
    }

    const policy = (missionRaw?.budget_policy ?? {}) as Record<string, any>;
    const spentMicros =
      typeof budgetRaw?.spent_micros === 'number' ? budgetRaw.spent_micros : 0;
    const spentUsd =
      typeof budgetRaw?.spent_usd === 'number'
        ? budgetRaw.spent_usd
        : Number((spentMicros / 1_000_000).toFixed(4));

    missions.push({
      mission_id: String(missionRaw?.mission_id ?? missionId),
      title: typeof missionRaw?.title === 'string' ? missionRaw.title : undefined,
      status: typeof missionRaw?.status === 'string' ? missionRaw.status : undefined,
      budget: {
        max_mission_usd: typeof policy.max_mission_usd === 'number' ? policy.max_mission_usd : 20,
        reserve_reporting_usd:
          typeof policy.reserve_reporting_usd === 'number' ? policy.reserve_reporting_usd : 2,
        alert_pct: typeof policy.alert_pct === 'number' ? policy.alert_pct : 0.6,
        throttle_pct: typeof policy.throttle_pct === 'number' ? policy.throttle_pct : 0.8,
        hard_stop_pct: typeof policy.hard_stop_pct === 'number' ? policy.hard_stop_pct : 1.0,
        spent_usd: spentUsd,
        spent_micros: spentMicros,
        alerts_emitted: Array.isArray(budgetRaw?.alerts_emitted)
          ? budgetRaw.alerts_emitted.map(String)
          : [],
        updated_at: typeof budgetRaw?.updated_at === 'string' ? budgetRaw.updated_at : undefined,
      },
      tasks: taskList,
      checkpoints,
    });
  }

  return missions;
}

function resolveDataDir(optDir?: string): string {
  if (optDir) return path.resolve(optDir);
  if (process.env.AGENT_CENTER_DATA_DIR) {
    return path.resolve(process.env.AGENT_CENTER_DATA_DIR);
  }
  const repoRoot = resolveRepoRoot();
  const rosterPath = path.join(repoRoot, '.agents', 'team-roster.yaml');
  try {
    if (fs.existsSync(rosterPath)) {
      const roster = parseTeamRosterYaml(fs.readFileSync(rosterPath, 'utf-8'));
      const contained = resolveContainedPath(repoRoot, roster.defaults.agent_center_data_dir);
      if (contained) return contained;
    }
  } catch {
    // Fall back to default .agent-center-data directory when roster is unreadable or corrupt.
  }
  return path.join(repoRoot, '.agent-center-data');
}

export const teamCommand = new Command('team')
  .description('Inspect CulinaryOS Multi-Agent Team Roster, Validate Orchestration & Query Agent-Center State');

teamCommand
  .command('roster')
  .description('Display the canonical CulinaryOS agent roster, modes, providers, skills & owned paths')
  .option('--root <path>', 'Repository root override')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const repoRoot = resolveRepoRoot(opts.root);
    let roster: TeamRoster;
    try {
      roster = parseTeamRosterYaml(
        fs.readFileSync(path.join(repoRoot, '.agents', 'team-roster.yaml'), 'utf-8'),
      );
    } catch (err: any) {
      process.exitCode = 1;
      const msg = err?.message || String(err);
      if (opts.json) {
        console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
      } else {
        console.error(chalk.red(`\n✖ Failed to read team roster: ${msg}\n`));
      }
      return;
    }
    if (opts.json) {
      console.log(JSON.stringify(roster, null, 2));
      return;
    }
    const rows = [
      ['Role', 'Mode', 'Slash', 'Providers', 'Owned Paths', 'Skills'],
      ...roster.roles.map((r) => [
        chalk.bold(r.id),
        r.mode === 'read-only' ? chalk.cyan(r.mode) : chalk.yellow(r.mode),
        r.slash_trigger,
        `${r.primary_provider} -> ${r.fallback_provider}`,
        r.owned_paths.length > 0 ? r.owned_paths.join(', ') : '(read-only)',
        r.skills.join(', '),
      ]),
    ];
    console.log(chalk.bold.hex('#F97316')('\nCulinaryOS Multi-Agent Team Roster:'));
    console.log(table(rows));
    console.log(
      chalk.gray(
        `Workflows (${roster.workflows.length}): ${roster.workflows.map((w) => w.id).join(', ')} | Max parallel writers: ${roster.defaults.max_parallel_workers}\n`,
      ),
    );
  });

teamCommand
  .command('validate')
  .description('Run fail-closed validation across .agents/team-roster.yaml, agent specs, skills, workflows & harness configs')
  .option('--root <path>', 'Repository root override')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const res = validateAgentOrchestration(opts.root);
    if (!res.ok) process.exitCode = 1;
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(chalk.bold.hex('#F97316')('\nCulinaryOS Agent Orchestration Validation:'));
    for (const chk of res.checks) {
      const symbol = chk.ok ? chalk.green('✔ PASS') : chalk.red('✖ FAIL');
      console.log(`  [${symbol}] ${chalk.bold(chk.name)}`);
      console.log(`         ${chalk.gray(chk.info)}`);
    }
    if (res.ok) {
      console.log(
        chalk.bold.green(
          `\n✔ Agent orchestration verified (${res.roleCount} roles, ${res.skillCount} skills, ${res.workflowCount} workflows).\n`,
        ),
      );
    } else {
      console.log(chalk.bold.red('\n✖ Agent orchestration validation FAILED.\n'));
    }
  });

teamCommand
  .command('status')
  .description('Inspect active missions and tasks from .agent-center-data')
  .option('--data-dir <dir>', 'Agent-center data directory override')
  .option('--mission <id>', 'Filter by mission ID')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const missions = readAgentCenterMissions(resolveDataDir(opts.dataDir)).filter(
      (m) => !opts.mission || m.mission_id === opts.mission,
    );
    if (opts.json) {
      console.log(JSON.stringify(missions, null, 2));
      return;
    }
    console.log(chalk.bold.hex('#F97316')('\nCulinaryOS Agent-Center Mission Status:'));
    if (missions.length === 0) {
      console.log(chalk.gray('  No recorded missions found in agent-center store (0 active).\n'));
      return;
    }
    for (const m of missions) {
      console.log(`  Mission ${chalk.bold(m.mission_id)} (${m.title || 'untitled'}) — tasks: ${m.tasks.length}, checkpoints: ${m.checkpoints.length}`);
      if (m.tasks.length > 0) {
        const rows = [
          ['Task ID', 'Role', 'Stage', 'Status', 'Agent'],
          ...m.tasks.map((t) => [
            t.task_id,
            t.role || '-',
            t.stage || '-',
            t.status || '-',
            t.assigned_agent || '-',
          ]),
        ];
        console.log(table(rows));
      }
    }
  });

teamCommand
  .command('budget')
  .description('Inspect agent-center mission budget spend, reserve cap, and alert state')
  .option('--data-dir <dir>', 'Agent-center data directory override')
  .option('--mission <id>', 'Filter by mission ID')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const missions = readAgentCenterMissions(resolveDataDir(opts.dataDir)).filter(
      (m) => !opts.mission || m.mission_id === opts.mission,
    );
    if (opts.json) {
      console.log(
        JSON.stringify(
          missions.map((m) => ({ mission_id: m.mission_id, ...m.budget })),
          null,
          2,
        ),
      );
      return;
    }
    console.log(chalk.bold.hex('#F97316')('\nCulinaryOS Agent-Center Mission Budgets:'));
    if (missions.length === 0) {
      console.log(chalk.gray('  No mission budget records found in agent-center store.\n'));
      return;
    }
    const rows = [
      ['Mission', 'Spent USD', 'Max USD', 'Reserve USD', 'Alerts Emitted'],
      ...missions.map((m) => [
        m.mission_id,
        `$${m.budget.spent_usd.toFixed(4)}`,
        `$${m.budget.max_mission_usd.toFixed(2)}`,
        `$${m.budget.reserve_reporting_usd.toFixed(2)}`,
        m.budget.alerts_emitted.length > 0 ? m.budget.alerts_emitted.join(', ') : 'OK',
      ]),
    ];
    console.log(table(rows));
  });

teamCommand
  .command('checkpoint')
  .description('Inspect saved recovery checkpoints in .agent-center-data')
  .option('--data-dir <dir>', 'Agent-center data directory override')
  .option('--mission <id>', 'Filter by mission ID')
  .option('--task <taskId>', 'Filter by task ID')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const missions = readAgentCenterMissions(resolveDataDir(opts.dataDir)).filter(
      (m) => !opts.mission || m.mission_id === opts.mission,
    );
    const matches = missions.flatMap((m) =>
      m.checkpoints
        .filter((ck) => !opts.task || ck.task_id === opts.task)
        .map((ck) => ({ mission_id: m.mission_id, ...ck })),
    );
    if (opts.json) {
      console.log(JSON.stringify(matches, null, 2));
      return;
    }
    console.log(chalk.bold.hex('#F97316')('\nCulinaryOS Agent-Center Recovery Checkpoints:'));
    if (matches.length === 0) {
      console.log(chalk.gray('  No saved recovery checkpoints found.\n'));
      return;
    }
    const rows = [
      ['Mission', 'Task', 'Stage', 'Agent / Provider', 'Next Step', 'Heartbeat UTC'],
      ...matches.map((c) => [
        c.mission_id,
        c.task_id,
        c.stage || '-',
        `${c.agent || '-'} (${c.provider || '-'})`,
        c.next_step || c.recovery_instructions || '-',
        c.heartbeat_utc || '-',
      ]),
    ];
    console.log(table(rows));
  });
