# AGENTS.md

Operating contract for this repository.

The agent writes the code. The human owns the decisions. The human does not read
diffs and does not edit files. `review-policy.yaml` may delegate a gate to a
reviewer agent (see **Autonomous review**); the human still owns the policy and
every decision it keeps. Every rule below exists so the human can follow the
project through artifacts, the changelog, and the version history.

A fresh copy is a template until `bootstrap` runs. That skill interviews the
human, fills this file, and chooses the stack. Leave the rest of this contract
alone.

## What this is

<One paragraph. What the product does, who it is for, and what it explicitly is
not.>

## Skills

Read the row that matches before you act: `bootstrap` in a fresh copy, then
`change-level` before any OpenSpec work.

Every method this repo needs is in `.agents/skills/`. Do not depend on a skill
installed elsewhere, and do not add one without the human.

| Skill | Use when |
|---|---|
| `bootstrap` | a fresh copy, before anything else: interview, stack, scaffold |
| `change-level` | before any OpenSpec work: routing, splitting, gates |
| `change-explore` | L2/L3 or an unclear split, before proposing: options, no artifacts |
| `change-propose` | write or revise a change's planning artifacts before its gate |
| `change-apply` | work the tasks in `tasks.md` after the gate and verify |
| `change-archive` | merge the delta specs into durable specs and archive the change |
| `autonomous-review` | a gate `review-policy.yaml` gives to the reviewer agent: fresh reviewer, verdict, record |
| `architecture-doc` | document or refresh `ARCHITECTURE.md`; C4 Context and Container views |
| `fix-bug` | a defect or regression, before editing |
| `review-change` | before commit or archive: correctness, security, load, tests, scope |
| `threat-model` | L2/L3 design, new service, dependency, store, permission model |
| `handoff` | a session ends mid-goal |
| `write-for-humans` | any deliverable that is prose |

The OpenSpec CLI is optional, not required. When `openspec` is on `PATH`, the
`change-*` skills use it for scaffolding, status, and archive, and the specs
live in its normal format. Without it, the same skills and
`scripts/archive.mjs` do the same steps on the same files. The repository owns
every method; no skill is generated, and `openspec update` must not be run to
regenerate workflow skills. If the CLI writes `openspec-*` folders under
`.agents/skills/`, delete them: the `change-*` skills are the workflow.

The specs stay compatible with OpenSpec 2's `spec-driven` layout and headings,
so a repo with the CLI installed can still validate and archive them.

Run `architecture-doc` when an L2 or L3 change adds or removes a container,
store, queue, external system, or trust boundary. The update rides with that
change. Do not refresh the diagram for code that stays inside a container.

A skill is a method, not a fact. Facts go to `REPO-FACTS.md`. Adding or changing
a skill is an L2 change with `skip_specs: true`: write the ADR, then a proposal
with the trigger, the repeated evidence, the steps, and the cost, and wait for
the human at the ADR gate. The ADR records which method the repository carries;
the proposal records the evidence for it. Never write a skill and activate it in
the same session. The human owns that decision.

Copying a template-owned file from the template is not writing a skill. A sync
that makes this repository's `scripts/` and `.agents/skills/` byte-identical to a
newer template revision is L0: `scripts/template-diff.sh` names the files that
differ, the sync moves Project facts to the new revision, and `scripts/verify.sh`
with the gate's own tests proves the bytes and the recorded approval hashes still
agree. A hand-written change to a skill, to routing, or to a gate stays L2 and
waits for the human.

Cap the set. If a skill has not fired in a month, propose removing it. Every
description costs attention on every turn.

## The loop

Every change runs the same four steps:

```
explore -> propose -> apply -> archive
```

`explore` is optional at L0 and L1 and required at L2 and L3. `propose` writes
the artifacts. `apply` builds and verifies. `archive` merges the delta into the
durable specs, files the change away, and deletes its gate review and submission
from `.tmp/gate/`.

### One change, one branch, one merge

This file names no trunk branch. Use the one the project treats as trunk.
Every change is delivered the same way, with no pull request and no review
that does not already exist.

1. Branch from trunk: `git switch -c change/<name>`.
2. Commit `plan` on the branch. The freeze diff and the approval record live
   there.
3. Apply, then commit `feat` and `chore: archive`. Squash the working commits
   into `feat`, so the branch carries exactly those three.
4. Push the branch and let the CI block run.
5. Merge only on a green status for the commit being merged. If trunk moved
   since the run, rebase the branch and run it again.
6. Merge without squashing: `git merge --no-ff change/<name>`. One push, one
   change, and the freeze diff survives.
7. Delete the branch. Tags are cut from trunk tips, never from a commit inside
   a change.

Steps 4 and 5 need a remote. Without one they wait: the branch merges locally and
everything except that run is finished. Changes that land before the remote
exists have no run of their own, so when the human adds one, the first push runs
CI over all of them and that run is their record. A red first run is a change of
its own, fixed before new work starts, with the run URL in its archive commit.

Trunk is never force-pushed and never receives a working commit. A branch is
yours to rewrite until it merges. The one commit made directly on trunk is a
release: it ships code that already merged and changes no behavior. Its shape is
under **Cutting a release**.

`scripts/check-change.sh` is the machine half of the gates. It checks that
`CHANGELOG.md` carries an `## Unreleased` heading, that every change folder
records a valid `x-level`, that L0 sets `skip_specs`, that an L2 or L3 proposal
links an ADR, that a spec carries no rendering detail, that a durable spec's
scenario titles appear in tests, that every `shortcut:` marker names an
upgrade trigger, that a CI or Deploy block is either empty or complete, and that
a workflow the CI block starts by hand declares `workflow_dispatch`.
`git config core.hooksPath .githooks` installs the gate once per clone.
`.githooks/pre-commit` runs the script before every commit, and
`.githooks/commit-msg` checks the trailers. That gate is local and always on.
`scripts/verify.sh` runs the same script and then the lint, build, and test
commands declared in Project facts. The hook runs the fast half only; add a new
project check to `verify.sh`, never to the hook.
A hosted runner is optional and declared in the CI section below.

After a change is proposed and its gate has passed, run the whole loop without
stopping to ask: apply, run the checks, update docs, archive, commit, push the
branch, merge, push trunk.
Pause only for a blocker, an ambiguity that would change the plan, a failing
check that needs a decision, or the next gate.

The routing table decides what the human reads. It never decides whether the
work is done.

### When a change does not ship

- **Abandoned.** Delete the branch and the change folder. Nothing archives, so
  nothing reaches the durable specs. When someone may ask why, leave one line in
  the handoff note or in the proposal of whatever replaces it. A branch that
  never merged leaves no trace on trunk, which is the point.
- **Waiting on another change.** A change that needs an unmerged change branches
  from that change's branch, not from trunk, and lands after it. Two changes
  that cannot merge in that order are one goal, not two changes. Never merge a
  branch whose parent is unmerged: trunk would lose the freeze commit the child
  depends on.

## Bootstrap: the first session

A copy is a template, not a project, until this section is done. `bootstrap`
owns it. The agent asks, then acts; the human answers and approves once.

The repository is still a template while any of these is true: **What this is**
holds the placeholder, Project facts are unfilled, or `adr/` has no accepted
decision. Once all three are false and the bootstrap change is archived, the
repository is a project and this section never applies again.

The agent does the setup a human would otherwise do by hand and reports each
step: check Node 22.20, `git init -b master` when there is no repository, set
`git config core.hooksPath .githooks`, and put back the executable bit that a
folder copy drops, because git runs a hook only when the index says `100755`.
The OpenSpec CLI is optional: use it when it is already installed, and ask
before a global install. Those are reported, not silent. A remote, a CI
account, and deploy credentials stay the human's job.

Then the interview: ten topics in two batches. Product: what it does, who it is
for, what it is not, what data it handles and where that data lives, expected
load. Machine: platform, stack preference, where it runs, CI provider, where
secrets live. Ten is the ceiling, not the target. When the human says "you
decide" or does not know, the agent offers two or three options with a one-line
tradeoff, picks one, and records it as an assumption with a revisit trigger. It
never fills a fact the
human did not give.

The interview also asks one review question: which of L1, L2, and L3 may the
reviewer agent approve, and which stay with the human? The answer fills
`review-policy.yaml`; all three human is the default when the answer is unclear.
The bootstrap change writes that file itself, so its own gate is always the
human's.

The bootstrap work is one L2 change with `skip_specs: true`, one gate, and the
answers as its artifact. The proposal carries `## Why`, `## What Changes`,
`## Routing`, and an `## Answers` table. The gate is the ADR review printed by
`node scripts/gate.mjs bootstrap`, with the proposal beside it: the product in
their words, the stack with
the rejected options, every assumption, what will be created, and what is
deferred. Design and tasks are the plan, so they are not in the review and not in
the record. The ADR is the durable record; the summary is what the human reads.
Apply, verify, archive, and merge in the same session.

What that change produces: the product README, **What this is**, Project facts,
the first `CONVENTIONS.md` entries, the ignore and editor files, the lockfile
policy, the stack ADR, the `review-policy.yaml` delegation choices, the scaffold
with its own demo removed, the CI workflow when the human chose GitHub Actions,
and the CI and Deploy blocks when the human named a provider. When they did not,
both blocks stay empty and the project is local.

After this change the repository is a project. The next change is a normal
feature change, which is usually L1, and the human starts reading delta specs.

## Route the change before writing anything

Four questions. Answer each with evidence:

0. **Does observable behavior change?** Name the user-visible capability, the
   response, or the requirement that moves. Restyling or rewording that leaves
   every requirement as it was is not behavior. A defect that makes the system do
   what a requirement already promises moves nothing: it is L0 when the other
   three answers are benign, and its proposal names the requirement it restores.
1. **Can it be undone easily?** One commit, no data loss, no published contract.
2. **Can a machine prove it correct?** The check exists before apply: a test, a
   hook, or a visual diff that fails when the behavior is wrong. "A test could
   be written" is not an answer, or every change becomes L0. If a human is the
   only instrument that can tell, the answer is no.
3. **Does anything outside the change depend on it?** Name the document that
   holds the contract: a schema, an OpenAPI file, a permission model, a
   published API. If you cannot name one, either nothing depends on it or the
   contract is undocumented. The second case is its own L2 decision.

An unanswerable question means the change is not scoped enough to start.

The answers set the level. Take the highest level any one answer justifies, and
never pick a level to make the work smaller. L0 requires all four answers to be
benign.

| Level | Use when | What the change folder holds | Human reads |
|---|---|---|---|
| **L0** | all four answers are benign: one commit undoes it, a machine already proves it, nothing outside depends on it, and no requirement moves | proposal, tasks, `.openspec.yaml` with `skip_specs: true` and `x-level: L0` | nothing |
| **L1** | the product's observable behavior changes | proposal, delta spec, tasks, `design.md` when the approach is not obvious | the delta spec, before apply |
| **L2** | a contract, a stack choice, a dependency, or a capability boundary changes | an ADR first, then proposal, delta spec, design, tasks | the ADR, then the delta spec |
| **L3** | live data, someone else's data, or a published contract cannot be undone | everything in L2, plus rehearsal output, the executed rollback, and reconciliation counts | the evidence |

L0 is the default, not a reward. Examples: styling, copy, config wiring, tests, a
patch or minor dependency bump that keeps the API, refactors that keep behavior,
and a defect that restores a requirement already in the spec.
L2 examples: a new dependency, a major bump that changes an API, a new service,
an API schema change, a permission change. L3 examples: deleting
user data, changing a cryptographic scheme, publishing an API version that
cannot be retracted.

A change that moves no requirement but only a human can judge is the one L1 with
`skip_specs: true`: the second routing answer lifts it above L0, it writes no
delta spec, and the gate is the whole change.

A change that is small per step but not undoable is not a decomposition, it is a
schedule. The level belongs to the feature; every step inherits it.

Record the level twice: `x-level` in
`openspec/changes/<change>/.openspec.yaml`, and the first line of the proposal.

## Big work

One change has one intent you can say in a single sentence, and one reason for a
human to look. Split into a goal when any of these is true:

- The "what changes" list needs "and also" more than once.
- It touches two capabilities that could ship independently.
- It needs two decisions of the same kind: two ADRs, two migrations, two
  permission models.
- Half the tasks could land and leave the product valid and useful without the
  other half.
- Its parts sit at different levels, for example an L0 copy change beside an L3
  migration. The higher level would put ceremony on the smaller part.

Do not split a single behavior spread over many mechanical edits. That is one
change with many tasks. Do not split when a child would leave the system invalid
and cannot be undone; redesign the step instead.

When the size is unclear, explore before proposing. Do not guess a split from
the title.

The split is provisional. The first child's proposal states the outcome and the
children you expect; later evidence can change the list. Each child must either
change observable behavior or leave the system valid while making the next step
safe.

- Pick a kebab-case goal slug, for example `offline-sync`.
- Create each child with `change-propose` and a `goal` metadata line
  `<goal-slug>: <one line>`; with the CLI installed that is
  `openspec new change <NN>-<name> --goal "<goal-slug>: <one line>"`.
- Order the child names `01-`, `02-`. OpenSpec sorts active changes by name, so
  the order is the landing order. Archive prefixes the date, which replaces the
  number as the sort key, so land the children in order and do not rebuild the
  sequence from the archive listing.
- The first child's proposal states the goal: the outcome, the shared contract,
  the children you expect, and what is out of scope. Later children link back
  to it and name their order.
- Each child must leave the system valid and ship on its own. Prefer expand and
  contract over a big step: add, dual-write, backfill, reconcile, switch reads,
  then remove.
- Route the goal once. Every child inherits its level. An irreversible step under
  an L2 goal makes the goal L3; it does not become a separate L2 child.
- Do not use `initiative:`. OpenSpec removed it and `--initiative` fails.
- There is no goal file. The group is rebuilt from the metadata and the names:
  `grep -rl 'offline-sync' openspec/changes --include='.openspec.yaml'`.

## Gates

Every gate is decided by the human or by the reviewer agent, whichever
`review-policy.yaml` names for the change's level. L0 has no gate. The rules
below apply to either actor: a gate is approved only after its actor decides
from the review text, and the record says who decided.

- **L0.** Do not ask. Build, verify, archive, commit, push.
- **L1.** `node scripts/gate.mjs <change> --gate spec`, show the review, and
  record the reply. On approve, run the whole loop without stopping. A
  `skip_specs` change has no delta spec: the bare command reviews the whole
  change, and the proposal is what the human reads.
- **L2.** `--gate adr`, then `--gate spec`. Two reviews, two records, two
  approval blocks in that order. The spec must say what the ADR decided, nothing
  adjacent. After both approvals, run the loop. A `skip_specs` change has no
  delta spec, so its second gate does not exist: one ADR review, one approval
  block.
- **L3.** Same as L2, then the rehearsal, the executed rollback, and the
  reconciliation, gated the same way. Apply only after approval of the evidence.

### How a gate is presented

There is no page and no browser. `node scripts/gate.mjs <change>` prints the
gate as text: the artifact, its guide, its sha256, the proposal as context, the
gate actor from `review-policy.yaml`, and the exact commands that record a
decision. The agent shows that text in the conversation and the gate's actor
answers: the human there, or the reviewer agent as **Autonomous review** says.
The code agent is the only channel.

With no `--gate` the review is the change's gate: the ADR at L2 and L3, the
delta spec at L1, plus the proposal. A change with no delta spec reviews the
whole change, because the proposal is then what the human reads. At L2 and L3
the second gate is `--gate spec`, run after the first is approved. `--gate all`
reviews the whole change, which is for re-reading, not for approving: a review
that showed the decision and its consequences together would let one reply
approve both.

The review writes `.tmp/gate/<change>-r<N>-<gate>.review.json`, which names
every byte it printed. `--approve` and `--changes` compare the files with that
manifest and refuse when one moved, so a decision cannot bind to text the human
did not see. Re-run the review and show the new text instead.

Approve only after the gate's actor decides. A human approval:

```bash
node scripts/gate.mjs <change> --approve --by "<name>" [--words "<their words>"] --gate <gate> --rev <N>
```

A reviewer approval, only when the policy names `reviewer` for the change's
level and the reviewer agent returned approve:

```bash
node scripts/gate.mjs <change> --approve --reviewer --by "<reviewer name>" [--model "<model>"] [--words "<reviewer words>"] --gate <gate> --rev <N>
```

Either writes the record, prints the `## Approval` block, and exits 0. Add that
block to `proposal.md` and amend the freeze commit. A request for changes is the
same with `--changes --words "<what should change>"` (add `--reviewer --by
"<reviewer name>"` when the reviewer is the actor):

```bash
node scripts/gate.mjs <change> --changes --words "<what should change>" --gate <gate> --rev <N>
```

It writes the record and exits 2. Revise the artifacts, bump `--rev`, and print
a new review. Never edit an approved artifact to match a comment; re-gate it.
Until the first approval, a revision amends the freeze commit, so the branch
still opens with the one `plan` commit the actor finally approved.

Silence is not a decision: nothing is recorded until `--approve` runs. If the
human has not answered a human gate, stop, say you are waiting, and do not apply
or write an approval. The reviewer answers a reviewer gate by returning its
verdict; the author never invents one.

An artifact that does not fit one screen is a change too large for one change:
split it rather than ask the human to scroll.

Approval is recorded in the repository, not in a chat window. `--approve`
writes the record and prints this block; add it to `proposal.md` and make it
part of the freeze commit:

```markdown
## Approval

- Gate: L1 delta spec
- Approved by: <name>
- Approved at: YYYY-MM-DD
- Artifact: openspec/changes/<change>/specs/<capability>/spec.md sha256:<hash>
- Words: "<the human's message, quoted>"
```

The command prints one `- Artifact:` line per file in the record. `tasks.md` is
not in that list: the plan is in the review for the gate's actor to read, but
its checkboxes change while it is executed, and an approval that broke every
time a box was ticked would be a false alarm.

A reviewer approval names the agent and the policy it acted under:

```markdown
- Approved by: <reviewer name> (reviewer agent)
- Policy: review-policy.yaml sha256:<hash> (model: <model>)
```

The model appears when one was recorded. A later change to the policy does not
invalidate an old approval; each one records the policy it acted under.

When the human gives no words, the command writes `- Words: "(none)"`. The
approve command is the decision and the hashes are the evidence; do not invent a
sentence for the human, and record only the words the reviewer actually
returned on a reviewer gate.

The proposal's own hash covers its content outside the `## Approval` heading, so
recording the block does not change what it records. A recorded path written
before archive still names the file after the folder moves, so do not edit the
block to follow it. `node scripts/gate.mjs <change> --verify` recomputes every
hash, and `scripts/check-change.sh` fails when one moved: a spec edited after
its gate is a failed check, not a rumor.

After the gate the proposal is frozen: it is the record of what was approved.
Notes about how it went belong in the archive commit message, not in a section
added below the approval.

One block per gate, in the order they passed. The `- Gate:` line names the level
and the gate the record carried, `L2 ADR` then `L2 delta spec`, so a reader
can see that the decision was approved before the behavior. A human merge is also
a record. A
message in a chat window alone is not, because `git blame` cannot reach it.
Never write an approval its actor did not give: no human name unless the human
said so, and no reviewer approval unless the reviewer agent itself returned
approve.

The freeze commit exists before the gate runs, so recording the approval
amends it rather than adding a commit after it:

```bash
git commit --amend --no-edit
```

Amend before apply writes anything. The diff of that amendment is the record:
the spec the human read and the block that says they approved it land in the
same commit, and if a line of the spec moved while the approval was added, the
diff shows it.

If apply proves the approved behavior wrong, stop and put the choice to the
human in one message: amend and re-gate at the same level, or ship what is
approved and open a follow-up change. Never edit an approved delta spec and
carry on. A re-gate adds a second block below the first, in order.

### When production is broken

Restore service first, route second. Revert to the last good version with the
Rollback command in the Deploy block, or turn off the flag. Write down what you
reverted, then route the fix at its normal level. An outage is not permission to
edit without a record, and it is not a reason to skip the failing signal and the
regression test. If the change cannot be reverted, the incident is L3 and uses
the L3 evidence.

If any routing answer changes mid-flight, stop and raise the level. Lowering a
level needs the human.

Before claiming work passes, is fixed, or is done, run the command that proves
it in this turn, read the full output, and quote the command and result. A
previous run, a passing linter, and a subagent's report are claims, not
evidence: inspect the diff and run the check yourself.

Before finishing any change, run `review-change`. If the change touches auth,
input, secrets, crypto, file paths, dependencies, or personal data, run its
security checklist. L2 and L3 also run `threat-model` before the design is
fixed. Then run `bash scripts/verify.sh`, which runs the checks and the declared
lint, build, and test commands, once before the `feat` commit, and report the
exact commands and results. The archive commit changes only specs and the
change folder, so it does not run the full verify again; the pre-commit hook
runs `scripts/check-change.sh` on it.

## Autonomous review

`review-policy.yaml` at the repository root says who approves each level. It is
the human's file:

```yaml
schema: 1
reviewer:
  name: autonomous-reviewer
  model: ""            # empty means the session's model
gates:
  L1: human
  L2: human
  L3: human
max-rounds: 2
on-max-rounds: reviewer   # human | reviewer
```

Each `gates` line is `human` or `reviewer`. The template ships every level
`human`, which is the process without delegation. `bootstrap` asks the human
which levels to delegate and writes the answer there. A gate listed as
`reviewer` is still a gate: the reviewer agent, not the author, makes the
decision.

`max-rounds` counts how many change requests the reviewer may make on one
change before `on-max-rounds` applies. With `human`, the next decision goes to
the human and the gate tool refuses a further reviewer decision. With
`reviewer`, the reviewer keeps deciding and the human is not involved. Both are
configurable by the human in the policy file.

Three actors:

- **Main agent.** Writes the artifacts, prints the review, runs the reviewer
  when the policy delegates the level, records the decision the actor gave, and
  applies after approval. It never approves its own change.
- **Reviewer agent.** A fresh subagent with no memory of writing the change,
  run through the `autonomous-review` skill. It reads `AGENTS.md`, the policy,
  and the reviewed files from disk, returns `approve` or `changes` with its
  words, and never edits the artifacts or the policy. Its approval counts only
  when the policy says `reviewer` for the change's level, the policy is
  committed, and the change does not edit it.
- **Human.** Owns `review-policy.yaml`, approves every gate listed `human`, and
  receives every escalation. A human approval is always accepted, whatever the
  policy says.

Escalate to the human and wait when:

- the policy lists the level as `human`
- the change edits `review-policy.yaml` (bootstrap does, so its gate is always
  the human's)
- the action is on the hard list under **Never without the human**
- the reviewer is unsure or finds the artifact incomplete
- the reviewer has already requested changes `max-rounds` times on this change
  and `on-max-rounds` is `human`; the gate tool refuses a further reviewer
  decision, and the next one is the human's. With `on-max-rounds: reviewer` the
  reviewer keeps deciding and this escalation does not apply.

Never spawn the reviewer with the author's summary or reasoning: pass only the
change name, the level, the gate, the revision, and the repository path. The
reviewer's words are the `--words` recorded in the approval or change request;
do not paraphrase them. A reviewer approval records the actor, the model when
one is set, and the policy hash, so the record shows the policy it acted under.

## Specs

The durable spec in `openspec/specs/` is a product document. A product owner
reads it to decide what the system will do; a tester reads it to decide whether
it does. Write for both. The developer is not the primary audience: the code
and the change folder carry more detail than the spec ever should.

- Specs are organized by capability: `openspec/specs/<capability>/spec.md`.
  Extend the capability that owns the behavior. A change, ticket, endpoint, or
  story does not justify a new capability.
- Add a domain level (`<domain>/<capability>`) only when the flat list stops
  being scannable, and move capabilities in a dedicated change.
- A spec states observable behavior only. Functional and non-functional
  requirements live in the same file: privacy, accessibility, performance
  budgets, platform support, reliability, compatibility.
- No file paths, class names, function names, CSS values, library choices, or
  step-by-step plans. The test: if the implementation can change without the
  externally visible behavior changing, it does not belong in the spec.
- Technical detail belongs in the change: `proposal.md`, `design.md`,
  `tasks.md`. The change folder may be as technical as the work requires. The
  durable spec may not.
- One behavior per requirement. One `SHALL`/`MUST` per requirement. Every
  requirement has at least one scenario.
- A scenario title is a test name. The test that proves a scenario contains the
  scenario title, case-insensitive. Deleting a scenario deletes its test. The
  check reads the project's own code and ignores documentation, specs, and the
  template's process files, so a title that only appears in a fixture proves
  nothing. A requirement an active change removes is the exception: the delta
  names it under `## REMOVED Requirements`, apply deletes its tests, and the
  durable spec keeps the title until archive, so no test is asked for until then.
- A delta spec becomes the durable spec at archive, so write it behavior-first
  too. Put the implementation detail in `design.md`, not in the delta.
- A change's delta spec is read before its gate. Rendering detail fails there,
  because after approval the only honest repair is a re-gate. A scenario without
  a test only warns while the change is active, since the test arrives during
  apply, and the archive fails without it.
- `skip_specs: true` is for work that changes no behavior: refactors, tooling,
  docs, internal plumbing. The change still ships a proposal and tasks, and the
  proposal names the requirement the work leaves intact. An exemption leaves a
  record; an omission leaves nothing.
- Before the gate and before archiving, `scripts/check-change.sh` runs the
  delta-spec preflight. It fails on rendering detail, which means the text
  describes rendering, not behavior; on a `MODIFIED`, `REMOVED`, or `RENAMED`
  title the durable spec does not have; on a `MODIFIED` block that drops an
  existing scenario; on a requirement with other than one `SHALL`/`MUST`; on a
  requirement with no scenario; and on a duplicate scenario title.
  `scripts/gate.mjs` refuses to print a review while the preflight fails, so a
  mechanical defect does not spend a reviewer round. Rewrite the text.

## Decisions

Durable decisions live in `adr/`, not in a change folder. The format is MADR:
Status, Date, Context, Decision, Consequences, Alternatives.

- L2 and L3 write the ADR before the proposal, so the decision is the first
  thing the human reads.
- An ADR is written `Status: Proposed`, dated the day it goes to the gate. The
  status and the date sit above the first section and are outside the hash the
  approval records, so recording the approval flips the status to `Accepted` in
  the same amend. Everything below the header is what the human decided and may
  not move.
- A change that supersedes a decision writes a new ADR and links both. The old
  ADR's status becomes `Superseded by NNNN`, which is the same free flip. Never
  rewrite an accepted ADR.
- `design.md` is the change-local technical approach. It can disagree with the
  code next month. The ADR cannot.

## Keep it small

Take the first option that fully works:

1. Does it need to exist? Skip what nobody asked for.
2. Does the codebase already have it? Use it the way the surrounding code does.
3. Does the standard library or platform do it?
4. Does an installed dependency do it? Do not add one for a few lines.
5. Can it be one line a reader gets?
6. Otherwise, the minimum that works.

A new dependency is L2. Never cut validation, error handling, security, or
accessibility. A risky branch, loop, parser, money path, or security path gets
one small test. A known limit gets a `shortcut: <ceiling>, <when to upgrade>`
comment.

The level decides the process. This section decides the implementation inside
`apply`. Laziness never skips an artifact or a gate.

## Trace

Every commit except the initial template commit and a release commit carries the
change it belongs to and the level it was routed at:

```
feat: add the dark mode toggle

The app follows the system theme until the user picks one, then remembers
the choice.

OpenSpec-Change: add-dark-mode
OpenSpec-Level: L1
```

No commit carries a version. The version of a release is decided after QA, so a
commit cannot know it. It lives in a tag instead.

Commit shape:

```
plan: <what the change will do>       # L1 and above, the freeze commit
feat: <what the user can now do>      # code, tests, docs, changelog
chore: archive <change-name>          # synced specs, moved change folder
```

L0 folds `plan` into `feat`. The archive commit is always separate. The three
arrive on trunk together, in one merge and without a squash, so the freeze diff
survives on trunk and `git blame` still reaches the proposal.

A release adds a fourth shape, and it is the one commit made directly on trunk:

```
chore: release                        # trunk only, see Cutting a release
```

It belongs to no change, so it carries no trailers, and its message names no
version either. It changes no behavior, which is why it does not need a branch.
The trailer hook allows it by subject, and the invariant checks still run on it.

The freeze commit is what makes "the spec changed after approval" a diff
instead of a claim. Commit the artifacts before apply starts.

### The commits the trailer rule does not cover

A commit carries the change it belongs to, except for these, which the hook
allows on purpose:

- a merge commit, a revert, and a `fixup!` or `squash!` commit, because they
  carry someone else's message
- a `chore: release` commit, because it belongs to no change and changes no
  behavior
- the first commit of an empty history, because there is nothing to trace from
- rebuilding this template's root commit, because that commit carries no change
  at all. It is the only `--no-verify`, and it never happens in a project.

A line of code traces back through:

```
git blame -> commit -> OpenSpec-Change trailer
  -> openspec/changes/archive/<date>-<name>/proposal.md   (why)
  -> .../specs/<capability>/spec.md                       (behavior)
  -> adr/NNNN-<slug>.md or design.md                      (decision)
  -> git tag --contains <sha>                             (when it shipped)
```

A deferred limit is a `shortcut:` comment in the code. Before a release, list
the debt with `git grep -nI -E '(#|//) ?shortcut:'`, which reads the files git
carries and skips a binary. A marker with no upgrade trigger is a bug, not a
decision.

## Versions and changelog

- A version belongs to a release, not to a repository or a commit. It is a tag,
  `<product>-v<semver>`, cut from the trunk tip after the candidate passed.
  Commits carry no version, because the final one is derived after QA and the
  commit cannot know it.
- `CHANGELOG.md` gets one entry per user-facing change, written for someone who
  does not read code, under `## Unreleased`. Name the change. Say what the user
  can now do. Do not list refactors, docs, or chores.
- The release renames `## Unreleased` to the version it ships and moves its
  entries under it, leaving a fresh empty `## Unreleased` above the new heading.
  The entry belongs to the change; the version belongs to the release.
- The artifact names itself: put the commit, the version, and the source into
  the image or package labels, so no separate deploy record is needed.
- The archive commit records what was verified. Name the commands and the
  result. "Tests pass" is not a record; `npm test: 128 passed` is.

### Cutting a release

The commands live in the Deploy block. The order does not change:

1. The candidate is green: the CI run for the commit being released passed.
2. Rename `## Unreleased` in `CHANGELOG.md` to `<product>-v<semver>`, and leave a
   fresh empty `## Unreleased` above it. The check refuses a changelog with no
   Unreleased heading, so the release commit has to leave one.
3. Commit that on trunk as `chore: release`. It ships code that already merged
   and changes no behavior, so it takes no branch and no trailers, and its
   message names no version. The file and the tag carry the version.
4. Run the Release command. It cuts `<product>-v<semver>` from that trunk tip,
   never from a commit inside a change.
5. Run the Deploy command.
6. Run the Smoke command. If smoke is red, run Rollback and route the incident
   at the level of what it cannot undo.

In a continuous project the code was already live when it merged, so step 5
watches the run that shipped it instead of starting one, and step 6 reads that
run's smoke result. The tag still names the trunk tip, so the release records
exactly what has been serving.

The deploy tool keeps the record: the image or package labels carry the commit,
the version, and the source. Nothing else has to be written down.

## Never without the human

Two actions are never delegated, whatever `review-policy.yaml` says:

- Editing `review-policy.yaml` without the human's say. Only the human changes
  it: directly, or by answering the bootstrap question. A change that edits the
  file is approved by the human, never the reviewer; an agent that wants a
  different policy asks for it.
- Force-pushing a shared branch, rewriting published history, or deleting a
  repository.

Everything else, including deleting or rewriting user data, publishing an API
version, changing a permission model, rotating secrets, a new dependency or
service, adding or changing a skill, changing routing rules, and installing a
tool, follows the gate its level routes to and the policy for that level. When
the reviewer is unsure or the action cannot be undone, it requests changes and
escalates to the human.

## Known escalations

A revert or an incident escalates its category permanently. Add the category
here, with the date and the reason, in the same change that fixes it. Adding an
escalation does not change the routing rules, so it does not need the human.

- None yet.

## Project facts

Fill this in the first change, then keep it true. These are the only commands
and names the agent may assume: a value that is missing is a question for the
human, not a guess.

- Product slug:
- Stack:
- Toolchain:
- Trunk branch:
- Template:
- Template version:
- Template revision:
- Template copied:
- Lint:
- Build:
- Test:
- Run:
- Secrets:
- Environments:
- OpenSpec CLI: optional. When installed, the `change-*` skills use it for
  scaffolding, status, and archive; without it, `scripts/archive.mjs` and the
  same skills work on the same files. No version is named here and no skill is
  generated.
- Versions: git tags `<product>-v<semver>`, cut at release. No version file.

What each empty line holds:

- **Product slug**: the name in the release tag and the changelog.
- **Toolchain**: runtime and version, package manager, lockfile policy, and what
  the local commands need to exist first.
- **Trunk branch**: the branch every change merges into.
- **Run**: the local command, so a new session can start the product.
- **Secrets**: where a secret lives locally and in CI, and what `.env.example`
  lists.
- **Environments**: each one, how it is reached, and what data lives there.
- **Template**, **Template version**, **Template revision**, **Template
  copied**: where this copy came from, the template version it was taken at, the
  commit it was taken at, and the date. `scripts/template-diff.sh` compares the
  process files with that commit, prints the recorded version beside the version
  at the compared commit, and `--head` compares with the tip. A template
  repository leaves all four empty.

Lint, Build, Test, and Run hold one bare shell command on one line: no backticks,
no second line, and no sentence after it. `scripts/verify.sh` runs the first three
through `bash -c`, so a markdown backtick pair becomes a command substitution and
a wrapped line is dropped after the first. Notes belong in Toolchain, which may
wrap.

## Pipeline

The human fills these in, because the accounts and the credentials are theirs.
The agent runs the commands and records the result. Each block is all four
commands or none, and a half-filled block is a bug. Leave a block empty and the
agent does that step by hand, and says what it could not run.

### CI

Trigger starts a run. Wait blocks until it finishes and fails when the run is
red. Status prints the last run's state and URL. Logs prints a failed run's log.

Run it once per change, on the pushed branch, after the archive commit and
before the merge. Never per commit: the hook already runs on every commit. L0
changes may skip it. Put the run URL and its conclusion in the archive commit.

Trigger and Status are written for the change branch, so merge step 5 has a run
to read. Fill all four with commands this project has run, not commands that
look right: a guessed command in the record fails when it matters. A workflow
that starts on a push needs no command of its own, so the Trigger is the push. A
workflow started by hand is `gh workflow run <file>`, and that file has to
declare `workflow_dispatch`, because gh refuses one that does not.
`scripts/check-change.sh` checks both when the Trigger names a workflow.

- Trigger:
- Wait:
- Status:
- Logs:

### Deploy

Release cuts `<product>-v<semver>` from the trunk tip, the same in both models
below. Smoke proves the live build is the commit that landed, and that it serves.
Rollback puts the previous version back, and says how long that stays possible.

- **Versioned**: Deploy ships a tag. A merge to trunk is live only once the tag
  is cut and deployed.
- **Continuous**: Deploy ships every merge to trunk. The four lines still all
  exist. Deploy names the workflow that runs and the command that watches it,
  Smoke reads that run's check, and the tag is cut on its own cadence without
  gating the deploy.

A block is all four lines or none. `none` is a value; an empty line is a bug.

- Release:
- Deploy:
- Smoke:
- Rollback:

## Files

- Scratch files, logs, dumps, and one-off scripts go in `.tmp/`. Never in the
  project root or beside source. A handoff note is the one file that stays there
  until the next session reads it, and it is deleted after that. A gate review
  and its submission are deleted when the change it belongs to is archived. A tool
  that writes its own directory in the root is named in `.gitignore` and its
  output is deleted when the task ends.
- A file that a tool can rebuild from the repository is not committed.
- Keep the repository readable by the human: `README.md` explains the product,
  `ARCHITECTURE.md` (once a container exists) explains the shape, `DESIGN.md`
  (when present) explains the visual language, `adr/` explains the decisions,
  and `CONVENTIONS.md` explains how the code is written.
- `openspec/config.yaml` holds OpenSpec project settings and context,
  `openspec/specs/` the behavior that already exists, and `REPO-FACTS.md` the
  confirmed operational facts and the rules for adding one. The artifact rules
  live in `AGENTS.md` and the `change-*` skills.
- A rule has one owner. Behavior lives in `openspec/specs/`, a decision in
  `adr/`, a technical convention in `CONVENTIONS.md`, a confirmed fact in
  `REPO-FACTS.md`, and anything that changes routing or a gate in this file. A
  rule copied into two places drifts.
