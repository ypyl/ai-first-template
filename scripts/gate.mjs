#!/usr/bin/env node
// The gate. Prints the artifacts of one change for the agent to show in the
// conversation, records the human's decision, and verifies recorded hashes.
//
//   node scripts/gate.mjs <change> [--gate adr|spec|all] [--rev N]
//   node scripts/gate.mjs <change> --approve --by "Name" [--words "..."] [--gate ...] [--rev N]
//   node scripts/gate.mjs <change> --changes --words "..." [--gate ...] [--rev N]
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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

export function renderReview({ change, revision, level, gate, files }) {
  const lines = [];
  lines.push(`Gate: ${change} · revision ${revision} · ${level} · ${gate}`);
  lines.push('');
  lines.push('Show this text to the human in the conversation. Nothing is served and no browser opens.');
  lines.push('The review file records these bytes, so an approval binds to what was shown.');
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
  if (gate === 'adr' && files.some((file) => file.kind === 'spec')) {
    lines.push('After the ADR is approved, review the spec: --gate spec.');
  }
  return lines.join('\n');
}

export async function review(change, options = {}) {
  const prepared = await prepare(change, options);
  const root = options.root ?? ROOT;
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
  return renderReview(prepared);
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
  const by = decision === 'approve' ? (options.by || whoami()).trim() : '';
  if (decision === 'approve' && !by) {
    throw new Error('--approve needs --by, or a git user.name in this repository');
  }
  const submitted = {
    change,
    revision: prepared.revision,
    level: prepared.level,
    gate: prepared.gate,
    decision,
    words,
    comments: [],
    artifacts: bound(prepared.files).map((file) => ({ path: file.rel, sha256: file.sha256 })),
    approvedBy: by,
    approvedAt: new Date().toISOString(),
  };
  await writeFile(where.record, `${JSON.stringify(submitted, null, 2)}\n`, 'utf8');
  return submitted;
}

export function approvalBlock(record) {
  const label = record.gate === 'adr' ? 'ADR' : record.gate === 'spec' ? 'delta spec' : 'change';
  const lines = [
    '## Approval',
    '',
    `- Gate: ${record.level} ${label}`,
    `- Approved by: ${record.approvedBy}`,
    `- Approved at: ${record.approvedAt.slice(0, 10)}`,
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

export async function verify(change, root = ROOT) {
  const dir = await changeDir(root, change);
  if (!dir) {
    console.log(`FAIL no change named ${change}`);
    return 1;
  }
  const { files } = await collectArtifacts(root, dir);
  const proposal = files.find((file) => file.kind === 'proposal');
  if (!proposal) return 0;
  const recorded = [...proposal.text.matchAll(/^- Artifact:\s*(\S+)\s+sha256:([0-9a-fA-F]{64})\s*$/gm)];
  const byPath = new Map(files.map((file) => [file.rel, file.sha256]));
  const dirRel = path.relative(root, dir).split(path.sep).join('/');
  let problems = 0;
  for (const [, file, want] of recorded) {
    const moved = resolveRecorded(file, change, dirRel);
    const got = byPath.get(file) ?? (moved ? byPath.get(moved) : undefined);
    if (got === undefined) {
      console.log(`FAIL ${file} is missing, and an approval names it`);
      problems++;
    } else if (got !== want.toLowerCase()) {
      console.log(`FAIL ${file} changed after its approval; re-gate it rather than editing an approved artifact`);
      problems++;
    }
  }
  return problems ? 1 : 0;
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
  const options = { rev: 1, gate: null, words: '', by: '' };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--rev') options.rev = Number(argv[++i]);
    else if (arg === '--gate') options.gate = argv[++i];
    else if (arg === '--words') options.words = argv[++i] ?? '';
    else if (arg === '--by') options.by = argv[++i] ?? '';
    else if (arg === '--approve') options.approve = true;
    else if (arg === '--changes') options.changes = true;
    else if (arg === '--verify') options.verify = true;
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
       node scripts/gate.mjs <change> --changes --words "..." [--gate ...] [--rev N]
       node scripts/gate.mjs <change> --verify

Prints the gate for the agent to show in the conversation, writes the review
manifest under .tmp/gate/, and records an explicit decision. Exit 0 reviewed or
approved, 2 changes requested, 1 cannot run.

--verify recomputes the hashes an approval recorded in proposal.md and exits 1
when one no longer matches the file it names.`);
}

export async function main(argv) {
  const options = parseArgs(argv);
  if (options.help || !options.change) {
    usage();
    return options.help ? 0 : 1;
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
    console.log(`  by:        ${submitted.approvedBy || 'not recorded'}`);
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
