---
name: change-apply
description: Implement the tasks of an approved OpenSpec change, tick its tasks.md boxes, verify, and commit. Use when the gate has passed, when asked to implement or continue a change, or when working through the tasks in tasks.md.
---

# Apply a change

`AGENTS.md` owns the gate, the branch and commit rules, and the finish line.
This skill runs the work between the gate and the archive.

## 1. Select and check the change

Use the named change under `openspec/changes/<name>/`, or the only active one.
With the OpenSpec CLI installed, `openspec status --change "<name>" --json` shows
which artifacts exist; without it, check the files directly:

- `proposal.md` and `tasks.md` are required
- a delta spec under `specs/` unless `.openspec.yaml` sets `skip_specs: true`
- the ADR and `design.md` when the level requires them

For L1 and above, the gate must have passed and its `## Approval` block must be
in `proposal.md`. If an artifact is missing or unapproved, stop: the next step
is `change-propose`, not implementation. L0 has no gate.

## 2. Read before editing

Read `proposal.md`, the delta spec, `tasks.md`, `design.md`, and the linked ADR.
Re-read them from disk; earlier conversation memory does not count.

## 3. Work the tasks

For each unchecked `- [ ]` in `tasks.md`:

1. State which task you are doing.
2. Make the smallest change that completes it.
3. Run the check its task names, or a targeted test while iterating. Do not run
   the full `scripts/verify.sh` after every task.
4. Change the box to `- [x]` in `tasks.md`.

Keep code in scope. If implementation proves the approved behavior wrong, stop
and put the choice to the gate's actor: amend and re-gate at the same level, or
ship what is approved and open a follow-up change. Never edit an approved delta
spec and carry on.

Pause and ask when a task is unclear, a design issue appears, or extra scope is
needed.

## 4. Verify and hand off

Before committing:

- Run `review-change`; run its security checklist when the change touches auth,
  input, secrets, crypto, file paths, dependencies, or personal data.
- Run `bash scripts/verify.sh` once before the `feat` commit and read the full
  output. Quote the exact commands and results in the archive commit, not a
  summary. The archive commit does not rerun it; it changes no code.
- Commit the `feat` commit as `AGENTS.md` **Trace** says, with the change and
  level trailers. Run CI on the pushed branch when the CI block is filled and
  the change is not L0.

Then run `change-archive`.
