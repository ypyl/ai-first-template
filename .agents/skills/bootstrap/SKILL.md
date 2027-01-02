---
name: bootstrap
description: "Set up a project from the AI-first template in the first session. Use when a fresh copy still holds the template placeholder in AGENTS.md, has unfilled Project facts, or has no accepted ADR, or when the user says start, set up, or bootstrap the project."
---

# Bootstrap

The first session in a copy. You interview the human, turn the answers into
artifacts, and run one L2 change. After it archives this skill never runs again.

`AGENTS.md` "Bootstrap: the first session" holds the contract. This file is the
method.

## 1. Prove the copy is a template

The repository is still a template while any of these is true:

- **What this is** in `AGENTS.md` holds the `<One paragraph...>` placeholder
- Project facts are unfilled
- `adr/` has no accepted decision

If none is true, stop. This is already a project. Ask what the human wants
instead of overwriting anything.

Before deleting anything, read `.template/VERSION` if it exists and keep the
version for Project facts in step 2. Then delete `AGENTS.override.md` and
`.template/` if they exist. They are the maintenance notes of the repository
this copy came from, they say to ignore `AGENTS.md`, and they ship inside a copy
because copies move files and not revisions. A project has no use for them.

Do not infer a product from the folder. There is nothing to read yet.

## 2. Make the machine runnable

Do these, report each result, and stop at the first failure:

- `node --version` is 22.20 or newer, because `scripts/gate.mjs` and the tests
  run on it.
- `openspec --version` is optional. When the CLI is already installed, report
  the version and use it as the primary path; when it is missing, do not
  install it. The `change-*` skills and `scripts/archive.mjs` work on the same
  files without it. Ask before a global install only if the human asks for the
  CLI.
- The skills live in this repository and are repo-owned. `openspec/config.yaml`
  records `skillsScope: project`; keep it that way. Do not run `openspec update`
  to regenerate workflow skills: the `change-*` skills are the workflow, and any
  generated `openspec-*` folder the CLI writes is deleted.
- `git rev-parse --is-inside-work-tree`. When that fails, run
  `git init -b master`, then commit the copy as it stands as
  `chore: initial template`. That commit is the baseline every change branches
  from, and the one commit that carries no trailers.
- `git config core.hooksPath .githooks`. This is per clone and never committed.
- `git update-index --chmod=+x .githooks/pre-commit .githooks/commit-msg
  scripts/check-change.sh scripts/template-diff.sh scripts/verify.sh`, after
  the baseline commit, because `--chmod` needs the files tracked. A copy through
  a filesystem without POSIX modes, such as a folder copied on Windows, lands
  them as 644; git then skips the hook on Linux and macOS with a one-line hint,
  while Git for Windows runs it anyway, so the copy looks gated and is not.
  Verified by `git ls-files -s` showing `100755` for all five.
- Confirm the trunk branch when it is not `master`, and write it into Project
  facts.
- Record where this copy came from, in the four template lines of Project
  facts: `- Template:` is the path or URL it was copied from, `- Template
  version:` is the value of `.template/VERSION` read in step 1, `- Template
  revision:` is the commit it was taken at, and `- Template copied:` is the
  date. Read the version and commit from the source with `git -C <path> show
  <revision>:.template/VERSION` or `git ls-remote <url> HEAD` when the copy is
  fresh. The revision has to be a commit the source will still serve later:
  when the template's GitHub mirror replaces its single snapshot commit on every
  publish, record the history source (the template's NAS repository, or
  whichever source the human names) and its commit instead. When the
  copy is older and nobody remembers, leave the version and revision empty and
  say so, because a guessed value makes every later comparison lie;
  `bash scripts/template-diff.sh --head` still works against the tip and prints
  the template's version. A repository that was not copied from the template
  leaves all four empty.

Report every change you made to the machine. Do not fill a fact you did not
hear: an unanswered question becomes a stated assumption in the proposal, never
a quiet default.

## 3. Interview

Two batches, not ten messages. Ten topics is the ceiling. Stop asking as soon as
you can write the artifacts.

Batch 1, the product:

1. What does it do, in one sentence?
2. Who is it for?
3. What is it explicitly not?
4. What data does it handle, whether any of it is personal, financial, or
   regulated, and where it lives: in the repository, in the user's home
   directory, or in a service?
5. How much load, and how many users in the first year?

Batch 2, the machine:

6. Platform: web, desktop, mobile, service, or command line?
7. Stack preference, if there is one?
8. Where does it run: this machine only, or a server, and which cloud?
9. CI: GitHub Actions, another provider, or none yet?
10. Where do secrets live locally, and where in CI?

Rules:

- Ask all ten and the review question, then stop. Do not keep interviewing
  after the gate.
- Runtime data never lives in the repository. The repository holds code, tests,
  and specs; data goes in the user's home directory or a service. If anything
  points inward, `.gitignore` covers that path, and the ADR records the choice.
  An answer that the data is not sensitive does not decide this: "nothing
  personal" is not a licence to write plant names, addresses, or ids into git.
- When the human answers "you decide" or "I don't know" to stack, hosting, or
  CI, offer two or three options with a one-line tradeoff, then pick one. Record
  it as an assumption in the proposal with a revisit trigger.
- If an answer contradicts an earlier one, ask once which one stands.
- Local only is a valid answer. It means no remote, and the CI and Deploy blocks
  stay empty. A provider named while there is still no remote is the other case:
  write the block, and say that the branch run waits until a remote exists.
- Do not ask for a remote, a CI account, or deploy credentials. Those are the
  human's, and the project works without them.
- After the ten topics, ask the review question: which of L1, L2, and L3 may the
  reviewer agent approve, and which stay with the human? All three human is the
  default when the answer is unclear. Record the answer in `review-policy.yaml`.

## 4. Write the artifacts

One change, `bootstrap`, L2, with `skip_specs: true`. With the OpenSpec CLI
installed, run `openspec new change bootstrap`; without it, create
`openspec/changes/bootstrap/` and write `.openspec.yaml` directly. Either way its
metadata is:

```yaml
schema: spec-driven
created: <today>
x-level: L2
skip_specs: true
```

`review-policy.yaml` ships every level as `human`. Write the human's review
answer into its `gates` lines (`L1`, `L2`, `L3`, each `human` or `reviewer`);
keep `reviewer.name`, the optional `model`, `max-rounds: 2`, and
`on-max-rounds: reviewer` (or `human` if the human wants the round limit to
return the next decision to them). This change edits the policy file, so its own
gate is always the human's, whatever the answer says for L2.

Write:

- `adr/0001-<stack-slug>.md`: the stack, the alternatives, what was assumed, and
  the revisit trigger. Add the row to `adr/README.md`.
- `proposal.md`: the headings in `change-propose`, `## Why`, `## What Changes`,
  `## Capabilities`, `## Impact`; then the level in the title line, the four
  routing answers under a `## Routing` heading, the ten answers in the human's
  words in an `## Answers` table, the review-policy choice, every assumption
  with its trigger, and what is out of scope.
- `review-policy.yaml`: the `gates` lines from the human's review answer; all
  `human` when the answer was unclear.
- `tasks.md`: every artifact below, with how its completion is verified.
- `design.md` only when a choice is not obvious from the ADR.
- No delta spec. This change changes no product behavior.

## 5. Stop at the gate

One gate, not two. Write the summary into `proposal.md`, then print the review:

```bash
node scripts/gate.mjs bootstrap
```

The command prints the ADR and the proposal as text. Show that text in the
conversation: the code agent is the channel, and nothing is served or opened.
With no `--gate` the review is the change's gate, which for bootstrap is the
ADR: the decision plus the proposal that summarises it. Design and tasks are the
plan, not the decision, so they are neither shown nor hashed. Bootstrap edits
`review-policy.yaml`, so this gate is always the human's, even when the human
delegated L2 for later changes. What the review must carry:

- the product in the human's words, and what was recorded as out of scope
- the stack, and the rejected options one line each
- every assumption taken instead of an answer, with its revisit trigger
- the review-policy choices the human gave
- what will be created, and what is deferred
- what is left for the human: a remote, CI credentials, deploy credentials, and
  the product's license

Do not ask them to judge the ADR. The ADR is the record; the summary is the
decision. When the human answers, run the command the review prints under Next.
`--changes` with their words exits 2: revise, add `--rev 2`, and print the
review again. `--approve` with their name exits 0: add the approval block it
prints to `proposal.md`, then amend the freeze commit, as `AGENTS.md` says.
Silence records nothing, so stop and say you are waiting; never write an
approval the human did not give.

## 6. Apply

After the gate:

- Replace `README.md` with the product README: what it is, who it is for, what
  it is not, how to run it, and where to start.
- Ask which license the product uses and replace `LICENSE` with it. The
  template's MIT covers the template, not the copy. If the human wants no
  license, delete the file and say so in the README.
- Fill **What this is** with the same paragraph.
- Fill Project facts, all of them: product slug, stack, toolchain, trunk branch,
  template source, template version, template revision, template date, lint,
  build, test, run, secrets, environments. Lint, build, test, and run are one
  bare command each,
  with no backticks and nothing after it, because `scripts/verify.sh` runs the
  line as it stands. Notes go in toolchain.
- Write the first `CONVENTIONS.md` entries: formatter, error handling, test
  layout, dependencies, and the ignore policy.
- Add `.gitignore`, `.editorconfig`, the package manager files, and the lockfile
  policy.
- Add the first `CHANGELOG.md` entry under `## Unreleased`.
- Fill the CI and Deploy blocks when the human named a provider. Leave both
  empty otherwise, and say so. A remote the human has not created yet does not
  empty the block: write the commands, and say that the branch run waits for it.
  Write commands this project has run, and remember that `gh workflow run` needs
  the workflow to declare `workflow_dispatch`. A provider that deploys on every
  merge is the continuous model in `AGENTS.md`: the block still gets all four
  lines, with Deploy naming the workflow and the command that watches it.
- When the human chooses GitHub Actions for CI, copy
  `.agents/skills/bootstrap/references/github-actions-verify.yml` to
  `.github/workflows/verify.yml` and fill the CI block with `Trigger: the push`
  and the three `bash scripts/ci-run.sh wait|status|logs` lines. The workflow
  runs `scripts/verify.sh` on Linux, macOS, and Windows and declares
  `workflow_dispatch`. Do not copy it when the human chooses another provider or
  none; another provider gets its own config, and a local-only project keeps
  both blocks empty.
- Remove template wording you have not already replaced, and the framework's
  own demo with it: the scaffold's sample pages and sample data, its About or
  documentation link, and its default product name. A leftover in the scaffolder
  is a leftover in the product, and nobody reads that file again.

## 7. Finish

- `bash scripts/verify.sh`. It fails while Project facts are unfilled, which is
  the point.
- Archive the change and merge it.
- Tell the human two things: the next change is a normal feature change, and each
  gate is read by whoever `review-policy.yaml` names for its level (the human or
  the reviewer agent), and bootstrap never runs again.

## Stop conditions

- A question the human will not answer and cannot default: stop, and say which
  artifact the missing answer blocks.
- No network for an install the chosen stack needs: report the blocker. A
  missing OpenSpec CLI is not a blocker; the repo-owned workflow runs without it.
- The folder already has a product: stop. Do not overwrite it.
