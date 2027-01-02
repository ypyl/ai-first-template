// Tests for the invariant check. Run with `node --test
// scripts/check-change.test.mjs`, or through `bash scripts/verify.sh`.
//
// What is worth proving: the marker scan reads source and never a build
// artifact, and it still reads a new source file nobody has committed yet. A
// compiled binary carries the words its source used, so a project that builds
// once must not fail every commit after it (ADR 0003 in a copy that hit this).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bash } from './test-shell.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, 'check-change.sh');

function git(cwd, ...args) {
  const result = spawnSync(
    'git',
    ['-c', 'user.email=t@example.com', '-c', 'user.name=T', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, `git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// A repository with the contract documents the check expects, a build directory
// git ignores, and one committed binary. Only the marker section is asserted on,
// so the rest is the least that keeps the script from stopping early.
async function fixture({ source, change = false, testTitle = true, deltaSpec = null, meta = null }) {
  const root = await mkdtemp(path.join(tmpdir(), 'check-change-'));
  await mkdir(path.join(root, 'scripts'), { recursive: true });
  await mkdir(path.join(root, 'adr'), { recursive: true });
  await mkdir(path.join(root, 'src'), { recursive: true });
  await mkdir(path.join(root, 'target/debug'), { recursive: true });
  await mkdir(path.join(root, 'target/generated'), { recursive: true });

  await cp(script, path.join(root, 'scripts/check-change.sh'));
  await cp(path.join(here, 'gate.mjs'), path.join(root, 'scripts/gate.mjs'));
  await cp(path.join(here, 'archive.mjs'), path.join(root, 'scripts/archive.mjs'));
  await writeFile(path.join(root, '.gitignore'), '/target\n');
  await writeFile(path.join(root, 'AGENTS.md'), '# AGENTS\n');
  await writeFile(path.join(root, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n');
  await writeFile(path.join(root, 'CONVENTIONS.md'), '# Conventions\n');
  await writeFile(path.join(root, 'REPO-FACTS.md'), '# Repo facts\n');
  await writeFile(path.join(root, 'adr/README.md'), '# ADR\n');

  await writeFile(path.join(root, 'src/new.rs'), source);

  if (change) {
    const specDir = path.join(root, 'openspec/changes/add-theme/specs/theming');
    await mkdir(specDir, { recursive: true });
    await writeFile(
      path.join(root, 'openspec/changes/add-theme/.openspec.yaml'),
      meta ?? 'schema: spec-driven\ncreated: 2026-01-01\nx-level: L1\n',
    );
    await writeFile(
      path.join(specDir, 'spec.md'),
      deltaSpec ??
        '## ADDED Requirements\n\n### Requirement: The theme follows the system\n\n' +
          'The app SHALL follow the operating system theme.\n\n' +
          '#### Scenario: first launch follows the system\n' +
          '- **WHEN** the user has never chosen a theme\n' +
          '- **THEN** the app matches the operating system theme\n',
    );
    if (testTitle) {
      await writeFile(
        path.join(root, 'src/theme.test.ts'),
        "test('first launch follows the system', () => {});\n",
      );
    }
  }

  // A binary, the way a debug build leaves one: grep calls it binary because of
  // the NUL byte, and its strings carry the marker.
  await writeFile(
    path.join(root, 'target/debug/app.pdb'),
    Buffer.concat([Buffer.from([0x00, 0x01, 0x02]), Buffer.from('\n// shortcut: prologue\n')]),
  );
  // Generated text, the way a bundler leaves one: not binary, so only the
  // ignore file keeps it out of the scan.
  await writeFile(path.join(root, 'target/generated/out.js'), 'var x = "shortcut: prologue";\n');

  // A committed binary is not ignored, so only the binary guard keeps it out.
  await mkdir(path.join(root, 'assets'), { recursive: true });
  await writeFile(
    path.join(root, 'assets/blob.bin'),
    Buffer.concat([Buffer.from([0x00]), Buffer.from('shortcut: prologue\n')]),
  );

  git(root, 'init', '-q', '-b', 'main', '.');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'one');

  const result = spawnSync(bash, ['scripts/check-change.sh'], { cwd: root, encoding: 'utf8' });
  await rm(root, { recursive: true, force: true });
  assert.notEqual(result.status, null, 'the check did not run');
  return result.stdout;
}

const TRIGGERED = '// shortcut: single user only, add a queue when a second one appears\n';
const UNTRIGGERED = '// shortcut: single user only\n';

test('a marker in a build artifact is not a marker', async () => {
  const out = await fixture({ source: TRIGGERED });
  assert.match(out, /ok\s+1 shortcut markers carry a trigger/);
  assert.doesNotMatch(out, /target[/\\]/, 'a build directory reached the scan');
  assert.doesNotMatch(out, /blob\.bin/, 'a committed binary reached the scan');
});

test('a marker with no upgrade trigger still fails, in a new source file', async () => {
  const out = await fixture({ source: UNTRIGGERED });
  assert.match(out, /FAIL shortcut marker with no upgrade trigger: \.\/src\/new\.rs/);
  assert.doesNotMatch(out, /target[/\\]/, 'a build directory reached the scan');
});

test('an active L1 change is read from its folder, and its scenario has a test', async () => {
  const out = await fixture({ source: TRIGGERED, change: true });
  assert.match(out, /ok\s+openspec\/changes\/add-theme: L1/);
  assert.doesNotMatch(out, /have no test yet/);
});

test('an active change whose scenario has no test warns instead of failing', async () => {
  const out = await fixture({ source: TRIGGERED, change: true, testTitle: false });
  assert.match(
    out,
    /WARN\s+openspec\/changes\/add-theme\/specs\/theming\/spec\.md: 1 scenario title\(s\) have no test yet/,
  );
});

test('a valid active delta passes the archive preflight', async () => {
  const out = await fixture({ source: TRIGGERED, change: true });
  assert.match(out, /ok\s+active delta specs pass the archive preflight/);
});

test('an active delta that archive would refuse fails before the gate', async () => {
  const out = await fixture({
    source: TRIGGERED,
    change: true,
    deltaSpec:
      '## MODIFIED Requirements\n\n### Requirement: Missing requirement\n\n' +
      'The app SHALL do something.\n\n' +
      '#### Scenario: first launch follows the system\n' +
      '- **WHEN** the app starts\n' +
      '- **THEN** it exists\n',
  });
  assert.match(out, /FAIL .*main spec does not exist, so only ADDED requirements can create it/);
});

test('a missing x-level is still the error when skip_specs is the only key', async () => {
  const out = await fixture({
    source: TRIGGERED,
    change: true,
    meta: 'schema: spec-driven\nskip_specs: true\n',
  });
  assert.match(out, /FAIL openspec\/changes\/add-theme: no x-level in \.openspec\.yaml/);
  assert.doesNotMatch(out, /x-level 'true'/);
});

test('an active delta with two SHALL clauses fails before the gate', async () => {
  const out = await fixture({
    source: TRIGGERED,
    change: true,
    deltaSpec:
      '## ADDED Requirements\n\n### Requirement: The theme follows the system\n\n' +
      'The app SHALL follow the system theme. It SHALL remember a choice.\n\n' +
      '#### Scenario: first launch follows the system\n' +
      '- **WHEN** the app starts\n' +
      '- **THEN** it follows the theme\n',
  });
  assert.match(out, /FAIL .*has 2 SHALL\/MUST; write exactly one/);
});
