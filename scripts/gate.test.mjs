// Tests for the gate. Run with `node --test scripts/gate.test.mjs`, or through
// `bash scripts/verify.sh`, which runs them as part of the local check.
//
// What is worth proving: the review prints the bytes it records, an approval
// refuses a file that moved after the human saw it, and the pure hash rules
// survive the CRLF checkout and the approval block itself.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  POLICY_FILE,
  sha256,
  stripRecord,
  stripDecisionMeta,
  artifactHash,
  arrange,
  selectForGate,
  defaultGate,
  collectArtifacts,
  changeDir,
  parsePolicy,
  loadPolicy,
  policyAllowsReviewer,
  policyProblem,
  reviewerRounds,
  review,
  record,
  approvalBlock,
  verify,
  verifyAll,
  lintSpecs,
} from './gate.mjs';

const PROPOSAL = `# Bootstrap

The stack is .NET and SQLite. See adr/0001-dotnet-sqlite.md.

- one
- two
`;

const SPEC = `## ADDED Requirements

### Requirement: A theme is remembered

The app SHALL remember the theme.

#### Scenario: after a restart
- **WHEN** the user relaunches
- **THEN** the theme is the one chosen
`;

const ADR = '# Use .NET with SQLite\n\n- Status: Proposed\n- Date: 2026-02-11\n\n## Decision\n\nWe will use .NET.\n';

async function fixture(level = 'L2') {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  const dir = path.join(root, 'openspec', 'changes', 'demo');
  await mkdir(path.join(dir, 'specs', 'theming'), { recursive: true });
  await mkdir(path.join(root, 'adr'), { recursive: true });
  await writeFile(path.join(dir, '.openspec.yaml'), `schema: spec-driven\nx-level: ${level}\n`);
  await writeFile(path.join(dir, 'proposal.md'), PROPOSAL);
  await writeFile(path.join(dir, 'specs', 'theming', 'spec.md'), SPEC);
  await writeFile(path.join(root, 'adr', '0001-dotnet-sqlite.md'), ADR);
  return { root, dir };
}

function manifestPath(root, base) {
  return path.join(root, '.tmp', 'gate', `${base}.review.json`);
}

async function writePolicy(
  root,
  {
    L1 = 'human',
    L2 = 'human',
    L3 = 'human',
    maxRounds = 2,
    onMaxRounds = 'human',
    reviewer = 'autonomous-reviewer',
    model = '',
  } = {},
) {
  await writeFile(
    path.join(root, POLICY_FILE),
    `schema: 1\nreviewer:\n  name: ${reviewer}\n  model: "${model}"\ngates:\n  L1: ${L1}\n  L2: ${L2}\n  L3: ${L3}\nmax-rounds: ${maxRounds}\non-max-rounds: ${onMaxRounds}\n`,
  );
}

function git(root, ...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}

function initGit(root) {
  git(root, 'init', '-b', 'master');
  git(root, 'config', 'user.name', 'Tester');
  git(root, 'config', 'user.email', 'tester@example.invalid');
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'fixture');
}

test('sha256 matches the platform hash of the same bytes', () => {
  const text = 'the same bytes';
  assert.equal(sha256(text), createHash('sha256').update(text).digest('hex'));
});

test('stripRecord removes the approval block and nothing else', () => {
  const before = '# Change\n\n## Why\n\nBecause.\n';
  const record = '\n## Approval\n\n- Gate: L1 delta spec\n- Words: "ok"\n';
  assert.equal(stripRecord(before + record), before);
  const after = '\n## Impact\n\nNothing outside.\n';
  assert.equal(stripRecord(before + record + after), before + after);
});

test('recording an approval does not change the hash it records', async () => {
  const { root, dir } = await fixture();
  const plain = await collectArtifacts(root, dir);
  await writeFile(
    path.join(dir, 'proposal.md'),
    PROPOSAL + '\n## Approval\n\n- Gate: L2 ADR\n- Artifact: openspec/changes/demo/proposal.md sha256:' + 'a'.repeat(64) + '\n',
  );
  const withRecord = await collectArtifacts(root, dir);
  const hashOf = (collection) => collection.files.find((file) => file.kind === 'proposal').sha256;
  assert.equal(hashOf(withRecord), hashOf(plain));
  assert.notEqual(
    withRecord.files.find((file) => file.kind === 'proposal').text,
    plain.files.find((file) => file.kind === 'proposal').text,
  );
  await rm(root, { recursive: true, force: true });
});

test('stripDecisionMeta removes the status and the date from the header only', () => {
  const adr = '# 0001. Use .NET\n\n- Status: Proposed\n- Date: 2026-02-11\n\n## Decision\n\n- Status: a body line that looks like metadata\n';
  const stripped = stripDecisionMeta(adr);
  assert.doesNotMatch(stripped, /^- Status: Proposed$/m);
  assert.doesNotMatch(stripped, /^- Date: 2026-02-11$/m);
  assert.match(stripped, /^- Status: a body line that looks like metadata$/m, 'a body line stays');
  assert.match(stripped, /## Decision/);
  assert.equal(
    artifactHash('adr', adr),
    artifactHash('adr', adr.replace('- Status: Proposed', '- Status: Accepted')),
  );
});

test('an ADR keeps its hash when the gate accepts it, and when a later one supersedes it', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  const dir = path.join(root, 'openspec', 'changes', 'demo');
  await mkdir(dir, { recursive: true });
  await mkdir(path.join(root, 'adr'), { recursive: true });
  const adrPath = path.join(root, 'adr', '0001-stack.md');
  const adr = (status, decision = 'We will use .NET.') =>
    `# 0001. Use .NET\n\n- Status: ${status}\n- Date: 2026-02-11\n\n## Context\n\nNothing runs on a server.\n\n## Decision\n\n${decision}\n\n## Consequences\n\nOne codebase.\n\n## Alternatives\n\nNode.\n`;
  await writeFile(adrPath, adr('Proposed'));
  await writeFile(path.join(dir, '.openspec.yaml'), 'x-level: L2\n');
  const hash = artifactHash('adr', adr('Proposed'));
  await writeFile(
    path.join(dir, 'proposal.md'),
    `# Demo\n\n## Why\n\nBecause.\n\n## What Changes\n\nA stack, per adr/0001-stack.md.\n\n## Approval\n\n- Gate: L2 ADR\n- Artifact: adr/0001-stack.md sha256:${hash}\n`,
  );
  assert.equal(await verify('demo', root), 0);
  await writeFile(adrPath, adr('Accepted'));
  assert.equal(await verify('demo', root), 0, 'approving the gate is what makes it accepted');
  await writeFile(adrPath, adr('Superseded by 0002'));
  assert.equal(await verify('demo', root), 0, 'a later ADR may mark it superseded');
  await writeFile(adrPath, adr('Superseded by 0002', 'We will use Node.'));
  const quiet = console.log;
  console.log = () => {};
  try {
    assert.equal(await verify('demo', root), 1, 'the decision itself is still covered');
  } finally {
    console.log = quiet;
  }
  await rm(root, { recursive: true, force: true });
});

test('a hash does not depend on the line endings of the checkout', () => {
  assert.equal(artifactHash('spec', 'a\r\nb\r\n'), artifactHash('spec', 'a\nb\n'));
  const crlf = 'x\r\n\r\n## Approval\r\n\r\n- Gate: L1\r\n';
  const lf = 'x\n\n## Approval\n\n- Gate: L1\n';
  assert.equal(artifactHash('proposal', crlf), artifactHash('proposal', lf));
});

test('collectArtifacts reads the level, the specs, and the linked ADR', async () => {
  const { root, dir } = await fixture();
  const { level, gateKind, files } = await collectArtifacts(root, dir);
  assert.equal(level, 'L2');
  assert.equal(gateKind, 'adr', 'an L2 gate opens on the decision');
  assert.deepEqual(
    files.map((file) => file.kind),
    ['adr', 'proposal', 'spec'],
  );
  assert.equal(files[0].rel, 'adr/0001-dotnet-sqlite.md');
  assert.equal(files.at(-1).rel, 'openspec/changes/demo/specs/theming/spec.md');
  assert.equal(files.at(-1).sha256, sha256(SPEC));
  await rm(root, { recursive: true, force: true });
});

test('an L1 gate opens on the spec and needs no ADR', async () => {
  const { root, dir } = await fixture('L1');
  await rm(path.join(root, 'adr'), { recursive: true, force: true });
  const { gateKind, files } = await collectArtifacts(root, dir);
  assert.equal(gateKind, 'spec');
  assert.deepEqual(files.map((file) => file.kind), ['spec', 'proposal']);
  await rm(root, { recursive: true, force: true });
});

test('changeDir finds an archived change by its date prefix', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  await mkdir(path.join(root, 'openspec', 'changes', 'archive', '2026-02-11-demo'), { recursive: true });
  assert.equal(
    await changeDir(root, 'demo'),
    path.join(root, 'openspec', 'changes', 'archive', '2026-02-11-demo'),
  );
  assert.equal(await changeDir(root, 'missing'), null);
  await rm(root, { recursive: true, force: true });
});

test('an archived folder does not match a change whose name merely ends the same', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  await mkdir(path.join(root, 'openspec', 'changes', 'archive', '2026-01-01-01-auth'), { recursive: true });
  assert.equal(await changeDir(root, 'auth'), null, 'auth is not 01-auth');
  assert.equal(
    await changeDir(root, '01-auth'),
    path.join(root, 'openspec', 'changes', 'archive', '2026-01-01-01-auth'),
  );
  await rm(root, { recursive: true, force: true });
});

test('the gate selects its artifact unless everything is asked for', () => {
  const files = [
    { kind: 'adr', label: 'adr/0001-x.md' },
    { kind: 'proposal', label: 'proposal.md' },
    { kind: 'spec', label: 'specs/x/spec.md' },
    { kind: 'design', label: 'design.md' },
    { kind: 'tasks', label: 'tasks.md' },
  ];
  const kinds = (gate) => selectForGate(files, gate).map((file) => file.kind).sort();
  assert.deepEqual(kinds('adr'), ['adr', 'proposal']);
  assert.deepEqual(kinds('spec'), ['proposal', 'spec']);
  assert.equal(selectForGate(files, 'all').length, 5);
  assert.equal(arrange(files, 'spec')[0].kind, 'spec', 'the gated artifact opens first');
  assert.equal(arrange(files, 'adr')[0].kind, 'adr');
  assert.equal(defaultGate('adr', files), 'adr');
  assert.equal(defaultGate('spec', [{ kind: 'proposal' }]), 'all', 'skip_specs opens the whole change');
  assert.equal(defaultGate('proposal'), 'all', 'an L0 or bootstrap review is the whole change');
});

test('the review prints the artifact, its hash, and the commands that record a decision', async () => {
  const { root } = await fixture();
  const output = await review('demo', { root });
  assert.match(output, /Gate: demo · revision 1 · L2 · adr/);
  assert.match(output, /# Use \.NET with SQLite/);
  assert.match(output, /sha256:[0-9a-f]{64}/);
  assert.match(output, /--approve --by "Name" --gate adr --rev 1/);
  assert.match(output, /--changes --words "what to change" --gate adr --rev 1/);
  const manifest = JSON.parse(await readFile(manifestPath(root, 'demo-r1-adr'), 'utf8'));
  assert.deepEqual(
    manifest.artifacts.map((item) => item.path),
    ['adr/0001-dotnet-sqlite.md', 'openspec/changes/demo/proposal.md'],
  );
  await rm(root, { recursive: true, force: true });
});

test('the policy parser reads the shape bootstrap writes and ignores comments', async () => {
  const policy = parsePolicy(
    `# who approves\nschema: 1\nreviewer:\n  name: autonomous-reviewer\n  model: ""   # session default\ngates:\n  L1: reviewer\n  L2: human\n  L3: human\nmax-rounds: 3\non-max-rounds: reviewer\n`,
  );
  assert.equal(policy.schema, '1');
  assert.equal(policy.reviewer.name, 'autonomous-reviewer');
  assert.equal(policy.reviewer.model, '');
  assert.deepEqual(policy.gates, { L1: 'reviewer', L2: 'human', L3: 'human' });
  assert.equal(policy.maxRounds, 3);
  assert.equal(policy.onMaxRounds, 'reviewer');
  assert.equal(parsePolicy('gates:\n  L1: reviewer\nmax-rounds: nope\n').maxRounds, 2);
  assert.equal(parsePolicy('gates:\n  L1: reviewer\n').onMaxRounds, 'human');
});

test('a reviewer approval is refused when the policy keeps the level with the human', async () => {
  const { root } = await fixture('L2');
  await review('demo', { root });
  await assert.rejects(record('demo', 'approve', { root, reviewer: true }), /--reviewer needs review-policy\.yaml/);
  await writePolicy(root, { L2: 'human' });
  await assert.rejects(record('demo', 'approve', { root, reviewer: true }), /gives L2 to the human/);
  const policy = await loadPolicy(root);
  assert.equal(policyAllowsReviewer(policy, 'L2'), false);
  await rm(root, { recursive: true, force: true });
});

test('a reviewer approval records the actor, the model, and the policy hash', async () => {
  const { root } = await fixture('L2');
  await writePolicy(root, { L2: 'reviewer', model: 'review-model' });
  await review('demo', { root });
  const submitted = await record('demo', 'approve', {
    root,
    reviewer: true,
    words: 'the decision names its alternatives and consequence',
  });
  assert.equal(submitted.actor, 'reviewer');
  assert.equal(submitted.approvedBy, 'autonomous-reviewer');
  assert.equal(submitted.reviewer.name, 'autonomous-reviewer');
  assert.equal(submitted.reviewer.model, 'review-model');
  assert.equal(submitted.reviewer.policySha256, (await loadPolicy(root)).sha256);
  const block = approvalBlock(submitted);
  assert.match(block, /^- Approved by: autonomous-reviewer \(reviewer agent\)$/m);
  assert.match(block, /^- Policy: review-policy\.yaml sha256:[0-9a-f]{64} \(model: review-model\)$/m);
  assert.match(block, /^- Words: "the decision names its alternatives and consequence"$/m);
  await rm(root, { recursive: true, force: true });
});

test('a human approval is still accepted when the policy delegates the level', async () => {
  const { root } = await fixture('L2');
  await writePolicy(root, { L2: 'reviewer' });
  await review('demo', { root });
  const submitted = await record('demo', 'approve', { root, by: 'Tester' });
  assert.equal(submitted.actor, 'human');
  assert.equal(submitted.reviewer, null);
  assert.doesNotMatch(approvalBlock(submitted), /Policy:/);
  await rm(root, { recursive: true, force: true });
});

test('a reviewer cannot approve under an uncommitted policy or one the change edits', async () => {
  const { root } = await fixture('L2');
  await writePolicy(root, { L2: 'reviewer' });
  initGit(root);
  await writeFile(path.join(root, 'freeze.txt'), 'the freeze commit changes something else\n');
  git(root, 'add', 'freeze.txt');
  git(root, 'commit', '-m', 'freeze');
  await review('demo', { root });
  assert.equal(policyProblem(root), '');
  await writeFile(path.join(root, POLICY_FILE), `${await readFile(path.join(root, POLICY_FILE), 'utf8')}# edited\n`);
  assert.match(policyProblem(root), /uncommitted changes/);
  await assert.rejects(record('demo', 'approve', { root, reviewer: true }), /uncommitted changes/);
  git(root, 'add', POLICY_FILE);
  git(root, 'commit', '-m', 'change the policy with the change');
  assert.match(policyProblem(root), /this change edits review-policy\.yaml/);
  await assert.rejects(record('demo', 'approve', { root, reviewer: true }), /edits review-policy\.yaml/);
  await rm(root, { recursive: true, force: true });
});

test('after max-rounds reviewer change requests the next decision is the human\'s', async () => {
  const { root } = await fixture('L2');
  await writePolicy(root, { L2: 'reviewer', maxRounds: 2 });
  await review('demo', { root, rev: 1 });
  await record('demo', 'changes', { root, rev: 1, reviewer: true, words: 'name the alternative' });
  assert.equal(await reviewerRounds(root, 'demo'), 1);
  await review('demo', { root, rev: 2 });
  await record('demo', 'changes', { root, rev: 2, reviewer: true, words: 'quantify the cost' });
  assert.equal(await reviewerRounds(root, 'demo'), 2);
  await review('demo', { root, rev: 3 });
  await assert.rejects(
    record('demo', 'approve', { root, rev: 3, reviewer: true }),
    /requested changes 2 time\(s\) on demo \(max-rounds 2\); the next decision is the human's/,
  );
  await assert.rejects(
    record('demo', 'changes', { root, rev: 3, reviewer: true, words: 'again' }),
    /next decision is the human's/,
  );
  const human = await record('demo', 'approve', { root, rev: 3, by: 'Tester' });
  assert.equal(human.actor, 'human');
  await rm(root, { recursive: true, force: true });
});

test('on-max-rounds reviewer keeps the reviewer deciding past the round limit', async () => {
  const { root } = await fixture('L2');
  await writePolicy(root, { L2: 'reviewer', maxRounds: 2, onMaxRounds: 'reviewer' });
  for (const rev of [1, 2]) {
    await review('demo', { root, rev });
    await record('demo', 'changes', { root, rev, reviewer: true, words: `round ${rev} objection` });
  }
  assert.equal(await reviewerRounds(root, 'demo'), 2);
  const third = await review('demo', { root, rev: 3 });
  assert.match(third, /on-max-rounds is reviewer, so the reviewer keeps deciding\./);
  assert.match(third, /--approve --reviewer/);
  const submitted = await record('demo', 'approve', { root, rev: 3, reviewer: true, words: 'fixed' });
  assert.equal(submitted.actor, 'reviewer');
  assert.equal(submitted.reviewer.name, 'autonomous-reviewer');
  await rm(root, { recursive: true, force: true });
});

test('the review names the gate actor from the policy and adds the reviewer commands', async () => {
  const { root } = await fixture('L2');
  const humanView = await review('demo', { root });
  assert.doesNotMatch(humanView, /--approve --reviewer/);
  await writePolicy(root, { L2: 'reviewer' });
  const reviewerView = await review('demo', { root });
  assert.match(reviewerView, /Policy: review-policy\.yaml gives L2 to the reviewer\./);
  assert.match(reviewerView, /--approve --reviewer --by "autonomous-reviewer"/);
  assert.match(reviewerView, /--changes --reviewer --by "autonomous-reviewer"/);
  assert.match(reviewerView, /Reviewer rounds spent: 0 of 2\./);
  await rm(root, { recursive: true, force: true });
});

test('an approval records the reviewed hashes, and tasks are never approved', async () => {
  const { root, dir } = await fixture();
  await writeFile(path.join(dir, 'tasks.md'), '## 1. Build it\n');
  await review('demo', { root, gate: 'all' });
  const submitted = await record('demo', 'approve', { root, gate: 'all', by: 'Tester' });
  assert.equal(submitted.decision, 'approve');
  assert.equal(submitted.approvedBy, 'Tester');
  assert.ok(
    submitted.artifacts.every((item) => !item.path.endsWith('tasks.md')),
    'the plan is shown but not approved',
  );
  const block = approvalBlock(submitted);
  assert.match(block, /^- Gate: L2 change$/m);
  assert.match(block, /^- Approved by: Tester$/m);
  assert.match(block, /^- Words: "\(none\)"$/m);
  assert.match(block, /^- Artifact: .* sha256:[0-9a-f]{64}$/m);
  const stored = JSON.parse(await readFile(path.join(root, '.tmp', 'gate', 'demo-r1-all.json'), 'utf8'));
  assert.equal(stored.decision, 'approve');
  await rm(root, { recursive: true, force: true });
});

test('an approval refuses a file that moved after the review', async () => {
  const { root, dir } = await fixture();
  await review('demo', { root });
  await writeFile(path.join(root, 'adr', '0001-dotnet-sqlite.md'), ADR.replace('.NET', 'Node'));
  await assert.rejects(
    record('demo', 'approve', { root, by: 'Tester' }),
    /the review is stale: .*0001-dotnet-sqlite\.md changed/,
  );
  await rm(root, { recursive: true, force: true });
});

test('an approval without a review is refused', async () => {
  const { root } = await fixture();
  await assert.rejects(record('demo', 'approve', { root, by: 'Tester' }), /run the review first/);
  await rm(root, { recursive: true, force: true });
});

test('a request for changes needs words and records them', async () => {
  const { root } = await fixture();
  await assert.rejects(record('demo', 'changes', { root }), /--words/);
  await review('demo', { root });
  const submitted = await record('demo', 'changes', { root, words: '  name the theme table  ' });
  assert.equal(submitted.decision, 'changes');
  assert.equal(submitted.words, 'name the theme table');
  const stored = JSON.parse(await readFile(path.join(root, '.tmp', 'gate', 'demo-r1-adr.json'), 'utf8'));
  assert.equal(stored.decision, 'changes');
  await rm(root, { recursive: true, force: true });
});

test('verifyAll checks every approved change in one pass and names the broken one', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  const make = async (dirName, fileRel, text) => {
    const dir = path.join(root, 'openspec', 'changes', dirName);
    await mkdir(path.join(dir, path.dirname(fileRel)), { recursive: true });
    await writeFile(path.join(dir, fileRel), text);
    await writeFile(path.join(dir, '.openspec.yaml'), 'x-level: L1\n');
    const hash = artifactHash('spec', text);
    await writeFile(
      path.join(dir, 'proposal.md'),
      `# Demo\n\n## Why\n\nBecause.\n\n## What Changes\n\nSomething.\n\n## Approval\n\n- Gate: L1 delta spec\n- Artifact: openspec/changes/${dirName}/specs/x/spec.md sha256:${hash}\n`,
    );
    return dir;
  };
  const okText = '## ADDED Requirements\n';
  await make('ok-change', 'specs/x/spec.md', okText);
  const broken = await make('archive/2026-01-01-broken', 'specs/x/spec.md', okText);
  assert.deepEqual(await verifyAll(root), { approved: 2, problems: [] });
  await writeFile(path.join(broken, 'specs', 'x', 'spec.md'), '## MODIFIED Requirements\n');
  const report = await verifyAll(root);
  assert.equal(report.approved, 2);
  assert.equal(report.problems.length, 1);
  assert.match(report.problems[0], /openspec\/changes\/archive\/2026-01-01-broken: .*changed after its approval/);
  await rm(root, { recursive: true, force: true });
});

test('lintSpecs refuses a delta that archive would refuse or that breaks the spec rules', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  const dir = path.join(root, 'openspec', 'changes', 'demo');
  await mkdir(path.join(dir, 'specs', 'theming'), { recursive: true });
  await mkdir(path.join(root, 'openspec', 'specs', 'theming'), { recursive: true });
  await writeFile(path.join(dir, '.openspec.yaml'), 'x-level: L1\n');
  await writeFile(
    path.join(root, 'openspec', 'specs', 'theming', 'spec.md'),
    '# theming Specification\n\n## Purpose\n\nTheme.\n\n## Requirements\n\n' +
      '### Requirement: The theme is remembered\n\n' +
      'The app SHALL remember the theme.\n\n' +
      '#### Scenario: after a restart\n- **WHEN** it starts\n- **THEN** it is dark\n',
  );
  await writeFile(
    path.join(dir, 'specs', 'theming', 'spec.md'),
    '## ADDED Requirements\n\n### Requirement: A second theme\n\n' +
      'It SHALL work. It SHALL also be nice.\n\n' +
      '#### Scenario: no test yet\n- **WHEN** x\n',
  );
  const problems = await lintSpecs(root);
  assert.ok(problems.some((p) => /has 2 SHALL\/MUST; write exactly one/.test(p)));
  await writeFile(
    path.join(dir, 'specs', 'theming', 'spec.md'),
    '## MODIFIED Requirements\n\n### Requirement: A title that does not exist\n\n' +
      'The app SHALL remember the theme.\n\n' +
      '#### Scenario: after a restart\n- **WHEN** it starts\n- **THEN** it is dark\n',
  );
  assert.ok(
    (await lintSpecs(root)).some((p) => /MODIFIED requirement not found: A title that does not exist/.test(p)),
  );
  await assert.rejects(review('demo', { root }), /delta spec fails preflight/);
  await rm(root, { recursive: true, force: true });
});

test('verify accepts a path recorded before the change moved to archive', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gate-'));
  const dir = path.join(root, 'openspec', 'changes', 'archive', '2026-01-01-demo');
  await mkdir(path.join(dir, 'specs', 'x'), { recursive: true });
  const spec = '## ADDED Requirements\n';
  await writeFile(path.join(dir, 'specs', 'x', 'spec.md'), spec);
  await writeFile(path.join(dir, '.openspec.yaml'), 'x-level: L1\n');
  const hash = artifactHash('spec', spec);
  const proposal = (recorded) =>
    `# Demo\n\n## Why\n\nBecause.\n\n## What Changes\n\nSomething.\n\n## Approval\n\n- Gate: L1 delta spec\n- Artifact: ${recorded} sha256:${hash}\n`;
  await writeFile(
    path.join(dir, 'proposal.md'),
    proposal('openspec/changes/demo/specs/x/spec.md'),
  );
  assert.equal(await verify('demo', root), 0, 'the active path still names the archived file');
  await writeFile(
    path.join(dir, 'proposal.md'),
    proposal('openspec/changes/archive/2026-01-01-demo/specs/x/spec.md'),
  );
  assert.equal(await verify('demo', root), 0, 'the archived path names the same file');
  await writeFile(path.join(dir, 'specs', 'x', 'spec.md'), '## MODIFIED Requirements\n');
  const quiet = console.log;
  console.log = () => {};
  try {
    assert.equal(await verify('demo', root), 1, 'edited after approval');
  } finally {
    console.log = quiet;
  }
  await rm(root, { recursive: true, force: true });
});
