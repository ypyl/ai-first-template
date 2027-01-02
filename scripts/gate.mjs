#!/usr/bin/env node
// The gate. Prints the artifacts of one change for the agent to show in the
// conversation, records the gate actor's decision, and verifies recorded hashes.
// The actor is the human, or a fresh reviewer agent when review-policy.yaml
// delegates the change's level to the reviewer.
//
//   node scripts/gate.mjs <change> [--gate adr|spec|all] [--rev N]
//   node scripts/gate.mjs <change> --approve --by "Name" [--words "..."] [--gate ...] [--rev N]
//   node scripts/gate.mjs <change> --approve --reviewer --by "Name" [--model "..."] [--words "..."] [--gate ...] [--rev N]
//   node scripts/gate.mjs <change> --changes [--reviewer] --words "..." [--gate ...] [--rev N]
//   node scripts/gate.mjs <change> --verify
//
// There is no server and no browser: the code agent is the channel. The review
// writes .tmp/gate/<change>-r<N>-<gate>.review.json, which names the bytes it
// printed. --approve and --changes compare the files with that manifest and
// refuse when one moved, so a decision cannot bind to text the human did not see.
//
// Exit status carries the decision:
//   0  review printed, decision recorded, or verify passed
//   2  changes requested
//   1  could not run, or verify failed

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

import { mergeDelta, parseDelta } from './archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const POLICY_FILE = 'review-policy.yaml';

const GUIDES = {
  proposal: 'The level, the four routing answers, and why this exists. Check the level, then the scope.',
  spec: 'Requirements and scenarios. Every SHALL is a promise, every scenario a test.',
  adr: 'One decision, its alternatives, and what it costs. Judge the decision, not the code.',
  design: 'The approach for this change only. It may be wrong next month, and that is allowed.',
  tasks: 'What will be done, and how each item is proven.',
};

const KIND_LABEL = {
  proposal: 'Proposal',
  spec: 'Spec',
  adr: 'Decision',
  design: 'Design',
  tasks: 'Tasks',
};

/* ---------- text ---------- */

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

// The approval block lives in the proposal and names the hash of the proposal.
// Recording it must not change the bytes it describes, so the block is removed
// before hashing. Everything outside `## Approval` is still covered.
export function stripRecord(text) {
  const kept = [];
  let skipping = false;
  for (const line of text.split('\n')) {
    if (/^## Approval\s*$/.test(line)) {
      skipping = true;
      continue;
    }
    if (skipping && /^## /.test(line)) skipping = false;
    if (!skipping) kept.push(line);
  }
  return kept.join('\n');
}

// The ADR's status and date are the gate's own outcome, not part of what the
// human reads and decides: the file is written Proposed, approved, then Accepted,
// and a later ADR marks it Superseded. Both lines sit above the first section and
// move after the hash is recorded, so they are removed before hashing and the
// Context, Decision, Consequences, and Alternatives stay covered.
export function stripDecisionMeta(text) {
  const lines = text.split('\n');
  const firstSection = lines.findIndex((line) => /^## /.test(line));
  const end = firstSection === -1 ? lines.length : firstSection;
  return lines
    .filter((line, index) => index >= end || !/^- (Status|Date):/.test(line))
    .join('\n');
}

// The approval names bytes, so it must not depend on how the checkout stored
// them: a CRLF working tree and a fresh LF clone have to produce one hash.
// Tasks are the agent's plan and their checkboxes change during apply, so they
// appear in the review but are never recorded as approved.
export function artifactHash(kind, text) {
  const body = text.replace(/\r\n/g, '\n');
  if (kind === 'proposal') return sha256(stripRecord(body));
  if (kind === 'adr') return sha256(stripDecisionMeta(body));
  return sha256(body);
}

/* ---------- policy ---------- */

// review-policy.yaml is small and fixed in shape, so it is read without a YAML
// dependency: a top-level key, and indented keys under reviewer and gates.
export function parsePolicy(text) {
  const policy = {
    schema: '',
    reviewer: { name: '', model: '' },
    gates: {},
    maxRounds: 2,
    onMaxRounds: 'human',
  };
  let section = '';
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.replace(/\s+#.*$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = /^\s*([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.trim().replace(/^["']|["']$/g, '');
    if (!/^\s/.test(line)) {
      section = key;
      if (key === 'schema') policy.schema = value;
      if (key === 'max-rounds') policy.maxRounds = Number(value);
      if (key === 'on-max-rounds') policy.onMaxRounds = value === 'reviewer' ? 'reviewer' : 'human';
      continue;
    }
    if (section === 'reviewer') {
      if (key === 'name') policy.reviewer.name = value;
      if (key === 'model') policy.reviewer.model = value;
    } else if (section === 'gates') {
      policy.gates[key] = value;
    }
  }
  if (!Number.isInteger(policy.maxRounds) || policy.maxRounds < 1) policy.maxRounds = 2;
  return policy;
}

export async function loadPolicy(root = ROOT) {
  const abs = path.join(root, POLICY_FILE);
  if (!existsSync(abs)) return null;
  const text = await readFile(abs, 'utf8');
  return { ...parsePolicy(text), sha256: sha256(text.replace(/\r\n/g, '\n')) };
}

export function policyAllowsReviewer(policy, level) {
  return Boolean(policy && policy.gates[level] === 'reviewer');
}

function gitQuiet(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
}

// A reviewer acts only under a committed policy, and never on a change that
// edits that policy. Outside a git checkout there is no history to compare.
export function policyProblem(root = ROOT) {
  if (gitQuiet(root, ['rev-parse', '--is-inside-work-tree']) !== 'true') return '';
  const dirty = gitQuiet(root, ['status', '--porcelain', '--', POLICY_FILE]);
  if (dirty === null) return `cannot read the state of ${POLICY_FILE}`;
  if (dirty) return `${POLICY_FILE} has uncommitted changes; a reviewer acts only under a committed policy`;
  const inHead = gitQuiet(root, ['show', '--name-only', '--format=', 'HEAD', '--', POLICY_FILE]);
  if (inHead === null) return `cannot read the last commit for ${POLICY_FILE}`;
  if (inHead) return `this change edits ${POLICY_FILE}; the human approves a change that changes the policy`;
  return '';
}

// How many times the reviewer has already requested changes on this change,
// across gates and revisions. The cap lives in the policy as max-rounds.
export async function reviewerRounds(root, change) {
  const out = path.join(root, '.tmp', 'gate');
  let entries;
  try {
    entries = await readdir(out);
  } catch {
    return 0;
  }
  let count = 0;
  for (const name of entries) {
    if (!name.startsWith(`${change}-r`) || !name.endsWith('.json') || name.endsWith('.review.json')) {
      continue;
    }
    try {
      const stored = JSON.parse(await readFile(path.join(out, name), 'utf8'));
      if (stored.change === change && stored.decision === 'changes' && stored.actor === 'reviewer') {
        count++;
      }
    } catch {
      /* a malformed scratch file does not count */
    }
  }
  return count;
}

/* ---------- artifacts ---------- */

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(full)));
    else if (entry.name.endsWith('.md')) found.push(full);
  }
  return found;
}

export async function changeDir(root, name) {
  const active = path.join(root, 'openspec', 'changes', name);
  if (existsSync(active)) return active;
  const archive = path.join(root, 'openspec', 'changes', 'archive');
  if (existsSync(archive)) {
    const match = (await readdir(archive))
      .filter((entry) => entry === name || entry.replace(/^\d{4}-\d{2}-\d{2}-/, '') === name)
      .sort()
      .at(-1);
    if (match) return path.join(archive, match);
  }
  return null;
}

export async function collectArtifacts(root, dir) {
  const meta = existsSync(path.join(dir, '.openspec.yaml'))
    ? await readFile(path.join(dir, '.openspec.yaml'), 'utf8')
    : '';
  const level = (/^x-level:\s*["']?([^"'\s]+)/m.exec(meta) || [])[1] || 'L1';

  const files = [];
  const add = async (abs, kind, label) => {
    const text = await readFile(abs, 'utf8');
    files.push({
      kind,
      label,
      text,
      sha256: artifactHash(kind, text),
      rel: path.relative(root, abs).split(path.sep).join('/'),
    });
  };

  for (const [file, kind] of [
    ['proposal.md', 'proposal'],
    ['design.md', 'design'],
    ['tasks.md', 'tasks'],
  ]) {
    const abs = path.join(dir, file);
    if (existsSync(abs)) await add(abs, kind, file);
  }

  const specs = path.join(dir, 'specs');
  for (const abs of await walk(specs)) {
    await add(abs, 'spec', path.relative(dir, abs).split(path.sep).join('/'));
  }

  const proposal = files.find((file) => file.kind === 'proposal');
  if (proposal) {
    const refs = [...new Set(proposal.text.match(/adr\/[0-9]{4}-[a-z0-9._-]+\.md/gi) || [])];
    for (const ref of refs) {
      const abs = path.join(root, ref);
      if (existsSync(abs)) await add(abs, 'adr', ref);
    }
  }

  if (!files.length) return { level, files: [] };

  const gateKind =
    level === 'L1'
      ? 'spec'
      : level === 'L2' || level === 'L3'
        ? files.some((file) => file.kind === 'adr')
          ? 'adr'
          : 'spec'
        : 'proposal';

  return { level, gateKind, files: arrange(files, gateKind) };
}

// The artifact the gate is about comes first, the proposal next as context, and
// the rest after. A file the human cannot see cannot be approved, and a file
// that is not approved does not belong in the record.
export function arrange(files, gateKind) {
  const order = ['proposal', 'spec', 'adr', 'design', 'tasks'];
  return [...files].sort((a, b) => {
    const rank = (file) => (file.kind === gateKind ? -1 : order.indexOf(file.kind));
    return rank(a) - rank(b) || a.label.localeCompare(b.label);
  });
}

// The review shows the gate, not the change. Asking for everything is a
// deliberate act, because a review that showed the decision and its
// consequences together invites approving both at once. A change with no
// artifact of its gate kind (skip_specs, so no delta spec; no ADR, so no
// decision review) gates the whole change, and the proposal is what the human
// reads.
export function defaultGate(gateKind, files = []) {
  if ((gateKind === 'adr' || gateKind === 'spec') && files.some((file) => file.kind === gateKind)) {
    return gateKind;
  }
  return 'all';
}

// L2 and L3 gate the decision before the behavior: the ADR first, the delta spec
// after. Reviewing everything at once would let the consequences ride on the
// decision, which is the one thing the two gates exist to prevent.
export function selectForGate(files, gate) {
  if (gate === 'all') return files;
  const kinds = gate === 'adr' ? ['adr', 'proposal'] : ['spec', 'proposal'];
  return files.filter((file) => kinds.includes(file.kind));
}

/* ---------- review ---------- */

export async function prepare(change, { rev = 1, gate = null, root = ROOT } = {}) {
  const dir = await changeDir(root, change);
  if (!dir) throw new Error(`no change named ${change} under openspec/changes/`);
  const collected = await collectArtifacts(root, dir);
  const chosen = gate ?? defaultGate(collected.gateKind, collected.files);
  const files = arrange(
    selectForGate(collected.files, chosen),
    chosen === 'all' ? collected.gateKind : chosen,
  );
  const rel = path.relative(root, dir).split(path.sep).join('/');
  if (!files.length) throw new Error(`${rel} has no artifacts to review`);
  if (chosen !== 'all' && !files.some((file) => file.kind === chosen)) {
    throw new Error(`${rel} has no ${chosen} to gate`);
  }
  return { change, revision: rev, level: collected.level, gate: chosen, files, dir };
}

function gatePaths(root, change, revision, gate) {
  const base = `${change}-r${revision}-${gate}`;
  const out = path.join(root, '.tmp', 'gate');
  return {
    out,
    base,
    review: path.join(out, `${base}.review.json`),
    record: path.join(out, `${base}.json`),
  };
}

function bound(files) {
  return files.filter((file) => file.kind !== 'tasks');
}

export function renderReview({ change, revision, level, gate, files }, info = {}) {
  const lines = [];
  lines.push(`Gate: ${change} · revision ${revision} · ${level} · ${gate}`);
  lines.push('');
  lines.push('Show this text to the gate actor in the conversation. Nothing is served and no browser opens.');
  lines.push('The review file records these bytes, so an approval binds to what was shown.');
  const delegated = policyAllowsReviewer(info.policy, level) && !info.problem;
  if (info.policy) {
    lines.push(`Policy: ${POLICY_FILE} gives ${level} to the ${delegated ? 'reviewer' : 'human'}.`);
    if (policyAllowsReviewer(info.policy, level) && info.problem) {
      lines.push(`Note: ${info.problem}; this gate is the human's.`);
    }
  }
  lines.push('');
  for (const file of files) {
    lines.push(`--- ${KIND_LABEL[file.kind] || file.kind} · ${file.label} · sha256:${file.sha256} ---`);
    if (GUIDES[file.kind]) lines.push(GUIDES[file.kind]);
    lines.push('');
    lines.push(file.text.replace(/\r\n/g, '\n').trimEnd());
    lines.push('');
  }
  lines.push('Artifacts:');
  for (const file of bound(files)) lines.push(`- ${file.rel} sha256:${file.sha256}`);
  if (files.some((file) => file.kind === 'tasks')) {
    lines.push('Tasks are shown but not recorded: their checkboxes change during apply.');
  }
  lines.push('');
  lines.push('Next:');
  lines.push(
    `  approve:  node scripts/gate.mjs ${change} --approve --by "Name" --gate ${gate} --rev ${revision} [--words "..."]`,
  );
  lines.push(
    `  changes:  node scripts/gate.mjs ${change} --changes --words "what to change" --gate ${gate} --rev ${revision}`,
  );
  if (delegated) {
    const name = info.policy.reviewer.name || 'Name';
    lines.push(
      `  reviewer approve:  node scripts/gate.mjs ${change} --approve --reviewer --by "${name}" [--model "<model>"] --gate ${gate} --rev ${revision} [--words "..."]`,
    );
    lines.push(
      `  reviewer changes:  node scripts/gate.mjs ${change} --changes --reviewer --by "${name}" --words "what to change" --gate ${gate} --rev ${revision}`,
    );
    if (typeof info.rounds === 'number') {
      if (info.rounds >= info.policy.maxRounds) {
        if (info.policy.onMaxRounds === 'reviewer') {
          lines.push(
            `Reviewer rounds spent: ${info.rounds} of ${info.policy.maxRounds}. on-max-rounds is reviewer, so the reviewer keeps deciding.`,
          );
        } else {
          lines.push(
            `Reviewer rounds spent: ${info.rounds} of ${info.policy.maxRounds}. The next decision is the human's; the gate refuses a further reviewer decision.`,
          );
        }
      } else {
        lines.push(`Reviewer rounds spent: ${info.rounds} of ${info.policy.maxRounds}.`);
      }
    }
  }
  if (gate === 'adr' && files.some((file) => file.kind === 'spec')) {
    lines.push('After the ADR is approved, review the spec: --gate spec.');
  }
  return lines.join('\n');
}

export async function review(change, options = {}) {
  const prepared = await prepare(change, options);
  const root = options.root ?? ROOT;
  const problems = (await lintSpecs(root)).filter((problem) =>
    problem.startsWith(`openspec/changes/${change}/`),
  );
  if (problems.length > 0) {
    throw new Error(
      `cannot review ${change}; the delta spec fails preflight:\n- ${problems.join('\n- ')}`,
    );
  }
  const where = gatePaths(root, change, prepared.revision, prepared.gate);
  const manifest = {
    change,
    revision: prepared.revision,
    level: prepared.level,
    gate: prepared.gate,
    artifacts: bound(prepared.files).map((file) => ({ path: file.rel, sha256: file.sha256 })),
  };
  await mkdir(where.out, { recursive: true });
  await writeFile(where.review, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const policy = await loadPolicy(root);
  return renderReview(prepared, {
    policy,
    problem: policy ? policyProblem(root) : '',
    rounds: await reviewerRounds(root, change),
  });
}

/* ---------- decision ---------- */

function staleReview(manifest, files) {
  const shown = new Map((manifest.artifacts || []).map((item) => [item.path, item.sha256]));
  const now = new Map(bound(files).map((file) => [file.rel, file.sha256]));
  const problems = [];
  for (const [file, hash] of shown) {
    if (!now.has(file)) problems.push(`${file} is missing`);
    else if (now.get(file) !== hash) problems.push(`${file} changed`);
  }
  for (const file of now.keys()) {
    if (!shown.has(file)) problems.push(`${file} is new`);
  }
  if (problems.length) {
    throw new Error(
      `the review is stale: ${problems.join('; ')}. Run the review again and show the new text.`,
    );
  }
}

export async function record(change, decision, options = {}) {
  if (decision !== 'approve' && decision !== 'changes') {
    throw new Error('decision must be approve or changes');
  }
  const words = typeof options.words === 'string' ? options.words.trim() : '';
  if (decision === 'changes' && !words) throw new Error('--changes needs --words: what should change');
  const prepared = await prepare(change, options);
  const root = options.root ?? ROOT;
  const where = gatePaths(root, change, prepared.revision, prepared.gate);
  let manifest;
  try {
    manifest = JSON.parse(await readFile(where.review, 'utf8'));
  } catch {
    throw new Error(
      `no review for ${change} r${prepared.revision} (${prepared.gate}); run the review first`,
    );
  }
  staleReview(manifest, prepared.files);
  const reviewer = Boolean(options.reviewer);
  let policy = null;
  if (reviewer) {
    policy = await loadPolicy(root);
    if (!policy) throw new Error(`--reviewer needs ${POLICY_FILE}`);
    if (!policyAllowsReviewer(policy, prepared.level)) {
      throw new Error(
        `${POLICY_FILE} gives ${prepared.level} to the human; change the ${prepared.level} line to reviewer in a human commit first`,
      );
    }
    const problem = policyProblem(root);
    if (problem) throw new Error(problem);
    const spent = await reviewerRounds(root, change);
    if (spent >= policy.maxRounds && policy.onMaxRounds !== 'reviewer') {
      throw new Error(
        `the reviewer already requested changes ${spent} time(s) on ${change} (max-rounds ${policy.maxRounds}); the next decision is the human's`,
      );
    }
  }
  const fallback = reviewer ? policy.reviewer.name : '';
  const by = (options.by || fallback || (decision === 'approve' ? whoami() : '')).trim();
  if (decision === 'approve' && !by) {
    throw new Error(
      reviewer
        ? '--approve --reviewer needs --by or a reviewer.name in the policy'
        : '--approve needs --by, or a git user.name in this repository',
    );
  }
  if (decision === 'changes' && reviewer && !by) {
    throw new Error('--changes --reviewer needs --by or a reviewer.name in the policy');
  }
  const model = reviewer ? String(options.model || policy.reviewer.model || '').trim() : '';
  const submitted = {
    change,
    revision: prepared.revision,
    level: prepared.level,
    gate: prepared.gate,
    decision,
    words,
    comments: [],
    actor: reviewer ? 'reviewer' : 'human',
    artifacts: bound(prepared.files).map((file) => ({ path: file.rel, sha256: file.sha256 })),
    approvedBy: decision === 'approve' ? by : '',
    requestedBy: decision === 'changes' ? by : '',
    reviewer: reviewer ? { name: by, model, policySha256: policy.sha256 } : null,
    approvedAt: new Date().toISOString(),
  };
  await writeFile(where.record, `${JSON.stringify(submitted, null, 2)}\n`, 'utf8');
  return submitted;
}

export function approvalBlock(record) {
  const label = record.gate === 'adr' ? 'ADR' : record.gate === 'spec' ? 'delta spec' : 'change';
  const reviewer = record.actor === 'reviewer' && record.reviewer;
  const lines = [
    '## Approval',
    '',
    `- Gate: ${record.level} ${label}`,
    `- Approved by: ${record.approvedBy}${reviewer ? ' (reviewer agent)' : ''}`,
    `- Approved at: ${record.approvedAt.slice(0, 10)}`,
    ...(reviewer
      ? [
          `- Policy: ${POLICY_FILE} sha256:${record.reviewer.policySha256}${record.reviewer.model ? ` (model: ${record.reviewer.model})` : ''}`,
        ]
      : []),
    ...record.artifacts.map((item) => `- Artifact: ${item.path} sha256:${item.sha256}`),
    `- Words: ${record.words ? JSON.stringify(record.words) : '"(none)"'}`,
  ];
  return lines.join('\n');
}

/* ---------- verify ---------- */

// Recomputes the hashes an approval recorded and compares them with the files.
// Prints one FAIL line per disagreement and returns 1. Used by
// scripts/check-change.sh, so there is one implementation of the hash.
// A recorded path is written while the change is active and read after it moves
// to archive/, so both forms name the same file. The suffix after the change
// folder is what survives the move.
function resolveRecorded(file, change, dirRel) {
  const match = /^openspec\/changes\/(?:archive\/\d{4}-\d{2}-\d{2}-)?([^/]+)\/(.+)$/.exec(file);
  if (!match || match[1] !== change) return null;
  return `${dirRel}/${match[2]}`;
}

async function verifyProblems(root, dir, change) {
  const { files } = await collectArtifacts(root, dir);
  const proposal = files.find((file) => file.kind === 'proposal');
  if (!proposal) return [];
  const recorded = [...proposal.text.matchAll(/^- Artifact:\s*(\S+)\s+sha256:([0-9a-fA-F]{64})\s*$/gm)];
  const byPath = new Map(files.map((file) => [file.rel, file.sha256]));
  const dirRel = path.relative(root, dir).split(path.sep).join('/');
  const problems = [];
  for (const [, file, want] of recorded) {
    const moved = resolveRecorded(file, change, dirRel);
    const got = byPath.get(file) ?? (moved ? byPath.get(moved) : undefined);
    if (got === undefined) {
      problems.push(`${file} is missing, and an approval names it`);
    } else if (got !== want.toLowerCase()) {
      problems.push(
        `${file} changed after its approval; re-gate it rather than editing an approved artifact`,
      );
    }
  }
  return problems;
}

export async function verify(change, root = ROOT) {
  const dir = await changeDir(root, change);
  if (!dir) {
    console.log(`FAIL no change named ${change}`);
    return 1;
  }
  const problems = await verifyProblems(root, dir, change);
  for (const problem of problems) console.log(`FAIL ${problem}`);
  return problems.length ? 1 : 0;
}

// One Node process checks every active and archived approval; check-change.sh
// runs this on every commit, so a process per archived change is too expensive.
export async function verifyAll(root = ROOT) {
  const changesRoot = path.join(root, 'openspec', 'changes');
  const dirs = [];
  for (const base of [changesRoot, path.join(changesRoot, 'archive')]) {
    let entries;
    try {
      entries = await readdir(base, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (base === changesRoot && entry.name === 'archive') continue;
      dirs.push(path.join(base, entry.name));
    }
  }
  dirs.sort();
  let approved = 0;
  const problems = [];
  for (const dir of dirs) {
    const proposalFile = path.join(dir, 'proposal.md');
    if (!existsSync(proposalFile)) continue;
    const text = await readFile(proposalFile, 'utf8');
    if (!/^- Artifact:/m.test(text)) continue;
    approved++;
    const rel = path.relative(root, dir).split(path.sep).join('/');
    const name = path.basename(dir).replace(/^\d{4}-\d{2}-\d{2}-/, '');
    for (const problem of await verifyProblems(root, dir, name)) {
      problems.push(`${rel}: ${problem}`);
    }
  }
  return { approved, problems };
}

/* ---------- spec preflight ---------- */

// A delta that archive would refuse, or one with more than one SHALL/MUST or no
// scenario, costs a reviewer round later. These checks mirror archive.mjs so
// the plan commit and the gate catch it before a reviewer reads the text.
export function lintDelta(rel, delta, mainText, { capability, retire = false } = {}) {
  const problems = [];
  const blocks = [
    ...delta.added.map((block) => ({ kind: 'ADDED', block })),
    ...delta.modified.map((block) => ({ kind: 'MODIFIED', block })),
  ];
  if (blocks.length === 0 && delta.removed.length === 0 && delta.renamed.length === 0) {
    return [`${rel}: delta spec has no requirements`];
  }
  const seen = new Set();
  for (const { kind, block } of blocks) {
    const body = block.lines.slice(1).join('\n');
    const shalls = (body.match(/\b(SHALL|MUST)\b/g) || []).length;
    if (shalls !== 1) {
      problems.push(
        `${rel}: ${kind} requirement "${block.name}" has ${shalls} SHALL/MUST; write exactly one`,
      );
    }
    const scenarios = block.lines
      .map((line) => /^####\s+Scenario:\s*(.+?)\s*$/.exec(line))
      .filter(Boolean)
      .map((match) => match[1]);
    if (scenarios.length === 0) {
      problems.push(`${rel}: ${kind} requirement "${block.name}" has no scenario`);
    }
    for (const title of scenarios) {
      if (seen.has(title)) problems.push(`${rel}: duplicate scenario title: ${title}`);
      else seen.add(title);
    }
  }
  try {
    mergeDelta(mainText, delta, { capability, retire });
  } catch (error) {
    problems.push(`${rel}: ${error.message}`);
  }
  return problems;
}

export async function lintSpecs(root = ROOT) {
  const problems = [];
  const changesRoot = path.join(root, 'openspec', 'changes');
  let entries;
  try {
    entries = await readdir(changesRoot, { withFileTypes: true });
  } catch {
    return problems;
  }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.name === 'archive') continue;
    const dir = path.join(changesRoot, entry.name);
    const metaFile = path.join(dir, '.openspec.yaml');
    const meta = existsSync(metaFile)
      ? (await readFile(metaFile, 'utf8')).replace(/\r\n/g, '\n')
      : '';
    const retire = /^retire_capabilities:\s*true\s*$/m.test(meta);
    const specsRoot = path.join(dir, 'specs');
    for (const file of await walk(specsRoot)) {
      if (path.basename(file) !== 'spec.md') continue;
      const rel = path.relative(root, file).split(path.sep).join('/');
      const capability = path.relative(specsRoot, path.dirname(file)).split(path.sep).join('/');
      let delta;
      try {
        delta = parseDelta(await readFile(file, 'utf8'));
      } catch (error) {
        problems.push(`${rel}: ${error.message}`);
        continue;
      }
      const mainFile = path.join(root, 'openspec', 'specs', capability, 'spec.md');
      const mainText = existsSync(mainFile) ? await readFile(mainFile, 'utf8') : null;
      problems.push(...lintDelta(rel, delta, mainText, { capability, retire }));
    }
  }
  return problems;
}

/* ---------- cli ---------- */

export function whoami() {
  for (const key of ['user.name', 'user.email']) {
    try {
      const value = execFileSync('git', ['config', key], { cwd: ROOT, encoding: 'utf8' }).trim();
      if (value) return value;
    } catch {
      /* not a git repo, or the key is unset */
    }
  }
  return '';
}

function parseArgs(argv) {
  const options = {
    rev: 1,
    gate: null,
    words: '',
    by: '',
    reviewer: false,
    model: '',
    verifyAll: false,
    checkSpecs: false,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--rev') options.rev = Number(argv[++i]);
    else if (arg === '--gate') options.gate = argv[++i];
    else if (arg === '--words') options.words = argv[++i] ?? '';
    else if (arg === '--by') options.by = argv[++i] ?? '';
    else if (arg === '--model') options.model = argv[++i] ?? '';
    else if (arg === '--reviewer') options.reviewer = true;
    else if (arg === '--approve') options.approve = true;
    else if (arg === '--changes') options.changes = true;
    else if (arg === '--verify') options.verify = true;
    else if (arg === '--verify-all') options.verifyAll = true;
    else if (arg === '--check-specs') options.checkSpecs = true;
    else if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}`);
    else rest.push(arg);
  }
  options.change = rest[0];
  if (!Number.isInteger(options.rev) || options.rev < 1) throw new Error('--rev takes a positive number');
  if (options.gate !== null && !['all', 'adr', 'spec'].includes(options.gate)) {
    throw new Error(`--gate takes adr, spec, or all, not ${options.gate}`);
  }
  return options;
}

function usage() {
  console.log(`usage: node scripts/gate.mjs <change> [--gate adr|spec|all] [--rev N]
       node scripts/gate.mjs <change> --approve --by "Name" [--words "..."] [--gate ...] [--rev N]
       node scripts/gate.mjs <change> --approve --reviewer --by "Name" [--model "..."] [--words "..."] [--gate ...] [--rev N]
       node scripts/gate.mjs <change> --changes [--reviewer] --words "..." [--gate ...] [--rev N]
       node scripts/gate.mjs <change> --verify
       node scripts/gate.mjs --verify-all
       node scripts/gate.mjs --check-specs

Prints the gate for the agent to show in the conversation, writes the review
manifest under .tmp/gate/, and records an explicit decision. The actor is the
human, or the reviewer agent with --reviewer when review-policy.yaml gives the
change's level to the reviewer. Exit 0 reviewed or approved, 2 changes
requested, 1 cannot run.

--verify recomputes the hashes an approval recorded in proposal.md and exits 1
when one no longer matches the file it names. --verify-all does the same for
every active and archived change in one process. --check-specs checks active
delta specs against archive.mjs and the one-SHALL and scenario rules.`);
}

export async function main(argv) {
  const options = parseArgs(argv);
  if (options.help || (!options.change && !options.verifyAll && !options.checkSpecs)) {
    usage();
    return options.help ? 0 : 1;
  }
  if (options.verifyAll) {
    const { approved, problems } = await verifyAll(ROOT);
    if (problems.length > 0) {
      for (const problem of problems) console.log(`FAIL ${problem}`);
      return 1;
    }
    console.log(
      approved === 0
        ? 'no approval names an artifact hash yet'
        : `${approved} approved change(s) still match their hashes`,
    );
    return 0;
  }
  if (options.checkSpecs) {
    const problems = await lintSpecs(ROOT);
    for (const problem of problems) console.log(problem);
    return problems.length ? 1 : 0;
  }
  if (options.verify) return await verify(options.change);
  if (options.approve && options.changes) {
    throw new Error('--approve and --changes are mutually exclusive');
  }
  if (options.approve || options.changes) {
    const decision = options.approve ? 'approve' : 'changes';
    const submitted = await record(options.change, decision, options);
    const label = decision === 'approve' ? 'Approved' : 'Changes requested';
    const where = gatePaths(ROOT, options.change, submitted.revision, submitted.gate);
    console.log(`${label}: ${submitted.change} r${submitted.revision} (${submitted.level}, ${submitted.gate})`);
    console.log(`  actor:     ${submitted.actor}`);
    console.log(`  by:        ${submitted.approvedBy || submitted.requestedBy || 'not recorded'}`);
    if (submitted.words) console.log(`  words:     ${submitted.words}`);
    console.log(`  artifacts: ${submitted.artifacts.length}`);
    console.log(`  record:    ${path.relative(ROOT, where.record).split(path.sep).join('/')}`);
    if (decision === 'approve') {
      console.log('');
      console.log('Append this block to proposal.md, then amend the freeze commit:');
      console.log('');
      console.log(approvalBlock(submitted));
    } else {
      console.log('');
      console.log('Revise the artifacts, bump --rev, and run the review again.');
    }
    return decision === 'approve' ? 0 : 2;
  }
  console.log(await review(options.change, options));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`gate: ${error.message}`);
      process.exit(1);
    });
}
