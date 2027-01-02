---
name: change-propose
description: Propose or revise an OpenSpec change with its planning artifacts (proposal, delta spec, design, tasks, ADR). Use when the user describes something to build or fix, when planning a change before implementation, or when revising a change's artifacts before its gate.
---

# Propose a change

`AGENTS.md` owns the loop, routing, levels, gates, and spec rules. Read **Route
the change before writing anything**, **Gates**, and **Specs** before acting.

This skill writes planning artifacts only. Do not touch product code before the
gate passes. When the gate passes, `AGENTS.md` says to run the rest of the loop
in the same session, so continue to `change-apply` without waiting for a new
request.

## 1. Route and name

- Run `change-level` first. Record the level; never pick one to make the work
  smaller.
- Use a kebab-case change name. Use `change-explore` first when this is L2/L3 or
  the size is unclear.
- For a goal, create numbered children `01-<name>`, `02-<name>`. Each child
  carries its inherited level and says in its proposal which goal and order it
  belongs to.

## 2. Create the change folder

When `openspec` is on `PATH`, use the CLI:

```bash
openspec new change "<name>"
# for a goal child:
openspec new change "<NN>-<name>" --goal "<goal-slug>: <one line>"
```

Without the CLI, create `openspec/changes/<name>/` and write
`openspec/changes/<name>/.openspec.yaml` directly:

```yaml
schema: spec-driven
created: <YYYY-MM-DD>
# goal: "<goal-slug>: <one line>"   only for a goal child
x-level: L1
# skip_specs: true                  when the level or rule below requires it
```

Either way, set `x-level: L0 | L1 | L2 | L3` before the first artifact. Set
`skip_specs: true` for L0, for the L1 that moves no requirement but only a human
can judge, and for a skill change or other work with no behavior change.

If the change already exists, revise its artifacts in place. If the intent
changes rather than the wording, ask for a new change name instead.

## 3. Write the artifacts

Write them in this order. Re-read earlier artifacts from disk before writing the
next one.

1. **ADR first at L2 and L3.** Copy `adr/0000-template.md` to the next number
   and slug, fill every section, set `Status: Proposed` and today's date, and add
   a row to `adr/README.md`. The proposal and design link it.
2. **`proposal.md`.** First line names the level, for example
   `# The board keeps its size (L1)`. Sections:
   - `## Why`: what is wrong or missing today. When the change replaces
     behavior or an approach, add a `Today | Proposed` table, one row per
     difference in observable behavior. Keep it to behavior, with the same
     evidence bar as a spec: no file paths or library names.
   - `## What Changes`: what moves, in scope and out of scope. These lists are
     the goals and non-goals; keep each item concrete.
   - `## Capabilities`: new or changed capabilities, or `none`.
   - `## Impact`: other artifacts and the contract document another change
     could break (schema, API spec, permission model); write `none` only after
     checking.
   - `## Routing`: the four answers from `AGENTS.md` with evidence.
   - For bootstrap: `## Answers` in the human's words and every assumption with
     its revisit trigger. For a goal child: the goal, its order, and the
     expected children in landing order with one line each on what they add;
     the first child's proposal also carries the shared contract and the
     out-of-scope list. For a skill change: the trigger, repeated evidence,
     and cost.
   - Leave `## Approval` out until a gate records one; then add the exact block
     `scripts/gate.mjs` prints.
3. **Delta spec** at `openspec/changes/<change>/specs/<capability>/spec.md`,
   unless `skip_specs: true`. Use `## ADDED Requirements`, `## MODIFIED
   Requirements`, `## REMOVED Requirements`, or `## RENAMED Requirements` under
   `# Spec Delta`; add `## Purpose` only for a new capability. Follow `AGENTS.md`
   **Specs**:
   - observable behavior only, no rendering detail, paths, or library choices
   - only requirements whose observable behavior moves; rewording an unrelated
     requirement restates it in full and enlarges the gate, so leave wording
     cleanups out or ship them as their own change
   - one `SHALL` or `MUST` per requirement
   - at least one `#### Scenario:` per requirement, titled as the test name
   - a `MODIFIED` block carries the whole requirement and every scenario that
     survives; dropping an existing scenario is refused at archive
   - `RENAMED` uses `- FROM: \`### Requirement: Old\`` and
     `- TO: \`### Requirement: New\``
   - preserve the existing capability path for an existing capability
4. **`design.md`** only when the approach is not obvious. At L2 and L3 it
   explains the change-local approach and links the ADR. When the change adds or
   removes a container, store, queue, external system, or trust boundary, run
   `threat-model` and record the result in `threat-model.md` in the change
   folder.
5. **`tasks.md`** with ordered `- [ ]` checkboxes. Each task says how completion
   is verified. Put tests and docs in the task group that needs them, not in a
   final group. Every delta-spec scenario has a task whose test name contains
   the scenario title.

## 4. Stop at the gate

Before printing a review, the delta spec must pass the archive preflight in
`scripts/gate.mjs` (also run by `scripts/check-change.sh`): exact durable titles
for `MODIFIED`, `REMOVED`, and `RENAMED`, no dropped existing scenarios, one
`SHALL`/`MUST` per requirement, at least one scenario per requirement, and
unique scenario titles. The gate refuses to print while one fails, so fix the
text before spawning a reviewer and do not spend a reviewer round on it.

- **L0:** no gate. Continue to `change-apply`.
- **L1:** `node scripts/gate.mjs <change> --gate spec`. Read `review-policy.yaml`:
  if `L1` is `reviewer`, run `autonomous-review` for the gate and record the
  reviewer's verdict; if `human`, show the printed review in the conversation
  and wait for the human's reply. Record it only as `AGENTS.md` says.
- **L2 and L3:** same at each gate: `--gate adr` first, then `--gate spec` after
  the ADR is approved, and at L3 the evidence. Two reviews, two records, two
  `## Approval` blocks in that order. A change that edits `review-policy.yaml`
  is always the human's gate.

A `skip_specs` change has no delta spec, so the bare
`node scripts/gate.mjs <change>` reviews the whole change and the proposal is
what the gate's actor reads. Never edit an approved artifact; re-gate it.
