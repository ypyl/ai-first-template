// Tests for the archive fallback. Run with `node --test scripts/archive.test.mjs`,
// or through `bash scripts/verify.sh`.
//
// What is worth proving: a new capability comes from ADDED requirements with
// the same file shape the OpenSpec CLI produces, every merge operation edits
// the main spec without touching unmentioned content, a blocked merge writes
// nothing, and the archive move dates the folder once.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { archiveChange, mergeDelta, parseDelta, today } from './archive.mjs';

async function fixture({ delta, main, capability = 'theming', name = 'demo', meta = 'schema: spec-driven\n' }) {
  const root = await mkdtemp(path.join(tmpdir(), 'archive-'));
  const changeDir = path.join(root, 'openspec', 'changes', name);
  const deltaDir = path.join(changeDir, 'specs', capability);
  await mkdir(deltaDir, { recursive: true });
  await writeFile(path.join(changeDir, '.openspec.yaml'), meta);
  await writeFile(path.join(deltaDir, 'spec.md'), delta);
  if (main !== undefined) {
    const mainDir = path.join(root, 'openspec', 'specs', capability);
    await mkdir(mainDir, { recursive: true });
    await writeFile(path.join(mainDir, 'spec.md'), main);
  }
  return { root, changeDir };
}

const NEW_DELTA = `# Spec Delta

## Purpose

The app theme.

## ADDED Requirements

### Requirement: Follow system
The app SHALL follow the system theme.

#### Scenario: first launch follows the system
- **WHEN** the user has never chosen a theme
- **THEN** the app matches the system theme
`;

const MAIN = `# theming Specification

## Purpose

The app theme.

## Requirements

### Requirement: Follow system
The app SHALL follow the system theme.

#### Scenario: first launch follows the system
- **WHEN** the user has never chosen a theme
- **THEN** the app matches the system theme

### Requirement: Old accent
The app SHALL keep the old accent.

#### Scenario: old accent stays
- **WHEN** the app starts
- **THEN** the accent is blue

### Requirement: Remember theme
The app SHALL remember the chosen theme.

#### Scenario: restart remembers
- **WHEN** the app relaunches
- **THEN** the theme is the one chosen
`;

test('a new capability is created from ADDED requirements and archived with one date', async () => {
  const { root, changeDir } = await fixture({ delta: NEW_DELTA });
  const result = await archiveChange(root, 'demo', { date: '2026-12-29' });
  assert.equal(result.archivedAs, '2026-12-29-demo');
  assert.deepEqual(result.specs, [
    { capability: 'theming', action: 'created', counts: undefined },
  ]);
  const spec = await readFile(path.join(root, 'openspec', 'specs', 'theming', 'spec.md'), 'utf8');
  assert.match(spec, /^# theming Specification\n\n## Purpose\n\nThe app theme\.\n/);
  assert.match(spec, /## Requirements\n\n### Requirement: Follow system\n/);
  assert.doesNotMatch(spec, /## ADDED Requirements/);
  assert.equal(existsSync(changeDir), false);
  assert.equal(existsSync(path.join(root, 'openspec', 'changes', 'archive', '2026-12-29-demo', '.openspec.yaml')), true);
});

test('an existing spec merges ADDED, MODIFIED, REMOVED, and RENAMED and keeps the rest', () => {
  const delta = parseDelta(`## MODIFIED Requirements

### Requirement: Follow system
The app SHALL follow the system theme and respect contrast.

#### Scenario: first launch follows the system
- **WHEN** the user has never chosen a theme
- **THEN** the app matches the system theme

#### Scenario: high contrast wins
- **WHEN** high contrast is on
- **THEN** the app uses the high contrast theme

## ADDED Requirements

### Requirement: Reduced motion
The app SHALL drop animation when reduced motion is on.

#### Scenario: reduced motion
- **WHEN** reduced motion is on
- **THEN** the app does not animate

## REMOVED Requirements

### Requirement: Old accent

## RENAMED Requirements

- FROM: \`### Requirement: Remember theme\`
- TO: \`### Requirement: Keep the chosen theme\`
`);

  const { text } = mergeDelta(MAIN, delta, { capability: 'theming' });
  assert.match(text, /### Requirement: Follow system\nThe app SHALL follow the system theme and respect contrast\./);
  assert.match(text, /#### Scenario: high contrast wins/);
  assert.doesNotMatch(text, /### Requirement: Old accent/);
  assert.doesNotMatch(text, /old accent stays/);
  assert.match(text, /### Requirement: Keep the chosen theme\n/);
  assert.doesNotMatch(text, /### Requirement: Remember theme/);
  assert.match(text, /#### Scenario: restart remembers/);
  assert.match(text, /### Requirement: Reduced motion/);
  assert.doesNotMatch(text, /## (ADDED|MODIFIED|REMOVED|RENAMED) Requirements/);
  assert.ok(text.indexOf('Reduced motion') > text.indexOf('Keep the chosen theme'));
});

test('a MODIFIED requirement that drops an existing scenario is refused before writing', async () => {
  const delta = `## MODIFIED Requirements

### Requirement: Follow system
The app SHALL follow the system theme.

#### Scenario: a different scenario
- **WHEN** anything
- **THEN** anything
`;
  const { root, changeDir } = await fixture({ delta, main: MAIN });
  await assert.rejects(
    archiveChange(root, 'demo', { date: '2026-12-29' }),
    /drops scenario\(s\): first launch follows the system/,
  );
  assert.equal(await readFile(path.join(root, 'openspec', 'specs', 'theming', 'spec.md'), 'utf8'), MAIN);
  assert.equal(existsSync(changeDir), true);
  assert.equal(existsSync(path.join(root, 'openspec', 'changes', 'archive')), false);
});

test('a new capability with MODIFIED requirements or no ADDED is refused', async () => {
  const modifiedOnly = `## MODIFIED Requirements

### Requirement: Something
The app SHALL do it.

#### Scenario: case
- **WHEN** x
- **THEN** y
`;
  const first = await fixture({ delta: modifiedOnly });
  await assert.rejects(
    archiveChange(first.root, 'demo', { date: '2026-12-29' }),
    /only ADDED requirements can create it/,
  );
  const second = await fixture({ delta: '## Purpose\n\nOnly a purpose.\n' });
  await assert.rejects(
    archiveChange(second.root, 'demo', { date: '2026-12-29' }),
    /no ADDED requirements/,
  );
});

test('a collision at the archive target refuses without touching the spec', async () => {
  const { root, changeDir } = await fixture({ delta: NEW_DELTA, main: MAIN });
  const target = path.join(root, 'openspec', 'changes', 'archive', '2026-12-29-demo');
  await mkdir(target, { recursive: true });
  await assert.rejects(
    archiveChange(root, 'demo', { date: '2026-12-29' }),
    /archive target already exists/,
  );
  assert.equal(await readFile(path.join(root, 'openspec', 'specs', 'theming', 'spec.md'), 'utf8'), MAIN);
  assert.equal(existsSync(changeDir), true);
});

test('an already dated change is not dated again', async () => {
  const { root } = await fixture({
    delta: NEW_DELTA,
    name: '2026-01-02-demo',
  });
  const result = await archiveChange(root, '2026-01-02-demo', { date: '2026-12-29' });
  assert.equal(result.archivedAs, '2026-01-02-demo');
  assert.equal(existsSync(path.join(root, 'openspec', 'changes', 'archive', '2026-01-02-demo')), true);
});

test('removing the last requirement deletes the spec only with retire_capabilities', async () => {
  const delta = `## REMOVED Requirements

### Requirement: Only one

`;
  const minimalMain = `# theming Specification

## Purpose

The app theme.

## Requirements

### Requirement: Only one
The app SHALL do one thing.

#### Scenario: one
- **WHEN** x
- **THEN** y
`;
  const withoutFlag = await fixture({ delta, main: minimalMain });
  await assert.rejects(
    archiveChange(withoutFlag.root, 'demo', { date: '2026-12-29' }),
    /set retire_capabilities: true/,
  );
  const withFlag = await fixture({
    delta,
    main: minimalMain,
    meta: 'schema: spec-driven\nretire_capabilities: true\n',
  });
  const result = await archiveChange(withFlag.root, 'demo', { date: '2026-12-29' });
  assert.equal(result.specs[0].action, 'deleted');
  assert.equal(existsSync(path.join(withFlag.root, 'openspec', 'specs', 'theming')), false);
});

test('a nested capability keeps its path in the new spec title', async () => {
  const delta = NEW_DELTA;
  const { root } = await fixture({ delta, capability: 'identity/user-auth' });
  await archiveChange(root, 'demo', { date: '2026-12-29' });
  const spec = await readFile(
    path.join(root, 'openspec', 'specs', 'identity', 'user-auth', 'spec.md'),
    'utf8',
  );
  assert.match(spec, /^# identity\/user-auth Specification\n/);
});

test('today formats a local date as YYYY-MM-DD', () => {
  assert.equal(today(new Date(2026, 0, 5)), '2026-01-05');
});
