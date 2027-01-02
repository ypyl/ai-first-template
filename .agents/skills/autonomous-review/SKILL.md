---
name: autonomous-review
description: "Run a gate through the reviewer agent when review-policy.yaml gives the change's level to the reviewer, or when asked to review a change the main agent wrote. Use at a reviewer gate for L1, L2, or L3: spawn a fresh reviewer with no author context, record its approve or changes verdict with the reviewer flags, and escalate to the human when the policy or the round limit says so."
---

# Autonomous review

`AGENTS.md` **Autonomous review** and **Gates** own the rules. This skill runs one
gate through the reviewer agent: a fresh subagent that did not write the change.

## 1. Check the gate belongs to the reviewer

- Read `review-policy.yaml` and take the line for the change's `x-level`. Only
  `reviewer` uses this skill. A `human` line goes to the human through the
  normal gate flow in `change-propose` or `change-level`.
- A change that edits `review-policy.yaml` is always the human's gate; bootstrap
  is one. The gate tool refuses the reviewer there, and you do not spawn it.
- Count reviewer change requests for this change: read every
  `.tmp/gate/<change>-r*.json` submission (not `.review.json`) and count those
  with `"decision": "changes"` and `"actor": "reviewer"`. When the count is at
  least `max-rounds` from the policy and `on-max-rounds` is `human`, escalate to
  the human instead of spawning the reviewer; the gate tool refuses a further
  reviewer decision on its own. When `on-max-rounds` is `reviewer`, keep going
  with the reviewer; the round count is printed for information only.
- Print the review if it is not printed yet:

  ```bash
  node scripts/gate.mjs <change> --gate <gate> --rev <N>
  ```

  The command writes `.tmp/gate/<change>-r<N>-<gate>.review.json`, which names
  every artifact byte the review covers. It refuses to print a delta spec that
  fails the archive preflight: fix the title mismatch, SHALL count, missing
  scenario, or dropped scenario before spawning the reviewer.

## 2. Spawn a fresh reviewer

Use the `subagent` tool with a fresh `general` agent for each gate. It must
start with no memory of writing the change. Pass only the repository root, the
change name, the level, the gate, the revision, and this prompt:

```text
You are the reviewer agent for a gate in <root>. You did not write this change
and have no context from its author.

Change: <change>
Level: <level>
Gate: <gate>
Revision: <N>

Read AGENTS.md, review-policy.yaml, and the review manifest at
.tmp/gate/<change>-r<N>-<gate>.review.json in <root>. Read every artifact the
manifest names from disk yourself. Do not edit any file.

Judge the artifact this gate is about:
- adr: one decision, its context, consequences, and alternatives. Check that it
  says what the change claims and that its cost is stated, not hidden.
- spec: observable behavior only, one SHALL or MUST per requirement, scenarios
  titled as test names that cover the requirement, no rendering detail, file
  paths, library names, or internal implementation. Check the level and the
  existing capability path.
- all (the whole change, or L3 evidence): apply both rules; at L3 check the
  rehearsal, the executed rollback with its output, and the reconciliation
  counts and tolerance.
- proposal context: the level matches the routing answers, the scope is one
  intent, and nothing outside it is promised.

If the artifact is incomplete, ambiguous, contradictory, or outside what the
policy lets a reviewer decide, request changes and say what is missing.

Reply with exactly two parts and nothing else:
1. The first line is either `approve` or `changes`.
2. The words to record: one short paragraph for approve, or a concrete list
   of what must change.
```

Do not pass your summary of the change, your reasons for writing it, a hint of
the verdict, or the words of an earlier reviewer. The reviewer reads the files.

## 3. Record the verdict

Use the reviewer's words verbatim as `--words`; do not paraphrase them.

- **approve:**

  ```bash
  node scripts/gate.mjs <change> --approve --reviewer --by "<reviewer.name>" [--model "<model>"] --words "<the verdict words>" --gate <gate> --rev <N>
  ```

  Exit 0. Add the printed `## Approval` block to `proposal.md` and amend the
  freeze commit, as `AGENTS.md` says. The block records the reviewer, the model
  when one was recorded, and the policy hash. Then continue to the next gate or
  to `change-apply`.

- **changes:**

  ```bash
  node scripts/gate.mjs <change> --changes --reviewer --by "<reviewer.name>" --words "<the verdict words>" --gate <gate> --rev <N>
  ```

  Exit 2. Revise the artifacts against the reviewer's words, print the review on
  `--rev <N+1>`, and spawn a fresh reviewer for it. Never edit a previously
  approved artifact without re-gating; never write an approve verdict the
  reviewer did not return.

The reviewer name comes from `reviewer.name` in the policy. `--model` records the
model the subagent ran on when it is known or the policy sets `reviewer.model`;
omit it otherwise.

## 4. Escalate to the human

Stop, show the review and the reviewer's words, and wait for the human when:

- the policy lists the level as `human`
- the change edits `review-policy.yaml`
- the action is on the hard list under **Never without the human** in `AGENTS.md`
- the reviewer is unsure or returned `changes` without a fixable objection
- the reviewer has used `max-rounds` change requests on this change and
  `on-max-rounds` is `human` (with `reviewer`, the reviewer keeps deciding)
- the gate tool refuses the reviewer decision for any reason

A human approval is always accepted, whatever the policy says; the human can
take any gate back at any time.
