# Changelog

One entry per user-facing change, newest first, under `## Unreleased`. The rules
are in `AGENTS.md` under **Versions and changelog**.

## Unreleased

- **The template carries a readable version.** `.template/VERSION` holds the
  template's semver, starting at `1.0.0`. Project facts gain `- Template
  version:` beside `- Template revision:`: `bootstrap` reads `.template/VERSION`
  before deleting `.template/`, `scripts/template-diff.sh` prints the recorded
  version next to the version at the compared commit, and
  `scripts/check-change.sh` warns when a product copy does not record one. The
  template maintainer bumps `.template/VERSION` with each change a copy would
  notice and tags that commit `template-v<version>` on the NAS; product copies
  keep no version file, and product releases still use product tags.
- **The commit gate is fast on a long-lived project.** `scripts/check-change.sh`
  reads every change's metadata in one `awk` pass, uses bash builtins for the
  per-change proposal checks, looks up every durable scenario title with one
  `awk` pass over the corpus, and verifies all recorded approvals through one
  `node scripts/gate.mjs --verify-all` process instead of one process per
  change. A copy with hundreds of archived changes no longer starts thousands
  of processes on every commit, which cost about 90 seconds each on Git Bash.
- **Mechanical spec defects are caught before a reviewer round.** The new
  `node scripts/gate.mjs --check-specs` preflight, also run by
  `scripts/check-change.sh`, checks active delta specs against the archive
  merge rules and the spec rules: exact durable titles for `MODIFIED`,
  `REMOVED`, and `RENAMED`, no dropped existing scenarios, one `SHALL`/`MUST`
  per requirement, at least one scenario, and unique scenario titles.
  `scripts/gate.mjs` refuses to print a review while the preflight fails, so a
  mismatched title or a second `SHALL` no longer costs a reviewer round.
- **The archive commit no longer reruns the full verify.** The `feat` commit
  already passed `scripts/verify.sh`; the archive commit changes only specs and
  moves the change folder, so it relies on `scripts/check-change.sh` (run by
  the pre-commit hook) for the merged specs. `change-apply` now says to run
  targeted checks while working and the full verify once before the `feat`
  commit, and `change-propose` keeps unrelated wording cleanups out of a
  behavior delta so one small change does not restate several capabilities.
- **The reviewer round limit is configurable, including staying with the
  reviewer.** `review-policy.yaml` gains `on-max-rounds: human | reviewer`.
  `reviewer` keeps the reviewer deciding past `max-rounds` instead of returning
  the next gate to the human, and it is the template's default;
  `on-max-rounds: human` restores the escalation. `scripts/gate.mjs` allows the
  further reviewer decision under `reviewer`, still refuses it under `human`,
  and says which rule is in effect in the review text.
- **A gate can be delegated to a reviewer agent.** `review-policy.yaml` names
  who approves each level, the human or a fresh reviewer agent, and ships all
  three with the human; `bootstrap` asks which levels to delegate and writes the
  answer. A `reviewer` gate runs through the new `autonomous-review` skill: the
  reviewer starts with no author context, reads the artifact and rules from
  disk, and returns approve or changes in its own words, which are recorded
  verbatim. `scripts/gate.mjs` enforces the policy, records the actor, model,
  and policy hash, refuses a reviewer under a `human` line or an uncommitted
  policy, and returns the next decision to the human after `max-rounds` change
  requests when `on-max-rounds` is `human`. Editing the policy itself and
  rewriting published history stay human-only; everything else follows the
  policy.
- **The human-facing artifacts borrow productdoc's authoring approach, not its
  tool.** `write-for-humans` now states the rules for gate artifacts: write for
  a reader who saw only their own messages, show current and proposed behavior
  as a two-column table, keep decisions across revisions, and prefer tables or
  lists over diagrams because the gate prints as text. `change-propose` adds
  the `Today | Proposed` table to a proposal that replaces behavior and lists
  the expected children on the first goal proposal. `change-archive` records a
  reading order in the archive commit message: what the change does, the files
  to read in review order, and the mechanical files to skip. The idea comes
  from [productdoc's authoring guide](https://github.com/tanishqkancharla/productdoc/blob/main/guide.md);
  its viewer, previews, and document format are not included.
- **OpenSpec is optional; the workflow skills are repo-owned.** The seven
  CLI-generated `openspec-*` skills are gone, replaced by `change-explore`,
  `change-propose`, `change-apply`, and `change-archive` in `.agents/skills/`.
  When the CLI is installed the skills use it for scaffolding, status, and
  archive; without it they operate on the same `openspec/` files, and the new
  `scripts/archive.mjs` merges delta specs and moves the change to the dated
  archive. `scripts/check-change.sh` no longer warns about stale generated
  skills and instead points at any generated skill folder the CLI leaves behind.
  `bootstrap` no longer requires a global OpenSpec install, and
  `openspec/config.yaml` keeps only settings and context because artifact rules
  now live in the skills and `AGENTS.md`.
- **The template keeps its history on the NAS, and GitHub shows one snapshot.**
  Template edits are ordinary commits on `master` with full history, pushed to
  the `nas` remote. `origin` (GitHub) is force-updated to a single root commit
  carrying the latest tree, so GitHub shows one commit and the latest code. A
  copy records the NAS `master` commit as its template revision; the GitHub
  snapshot hash changes with every publish and is not a durable revision.
- **The security review borrows from Cloudflare's audit skill.**
  `review-change` reads a security-sensitive diff hunk by hunk, follows changed
  input into helpers outside the diff, and asks whether a new entry point has
  its siblings' controls. The security checklist now defines what counts as a
  finding (attacker, input, path, missing control, result), moves checklist
  deviations and defense-in-depth gaps to hardening notes, records outside facts
  as `Holds if: ...`, and adds business logic, state, SSRF, and feature-leak
  questions. `threat-model` adds `Wanted`, `Not wanted`, and `Validation`
  sections and lets the code override a wrong statement. The idea comes from
  [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill);
  its full multi-agent audit harness is not included.
- **Completion claims need a fresh run, not a memory.** `AGENTS.md` states the
  rule before any success claim: run the command that proves it in this turn,
  read the full output, and quote the command and result. A previous run, a
  passing linter, and a subagent's report are claims, not evidence; inspect the
  diff and run the check yourself. The idea comes from superpowers'
  `verification-before-completion` skill, carried as one contract rule instead
  of a ninth skill.
- **The template itself runs no CI, but copies can still get GitHub Actions.**
  The `.github/` folder is gone, so verification of the template stays local
  through `scripts/verify.sh`. Bootstrap now installs
  `.agents/skills/bootstrap/references/github-actions-verify.yml` as the new
  project's `.github/workflows/verify.yml` and fills the CI block when the human
  chooses GitHub Actions, and leaves both empty otherwise.
- **The bug-fix and review skills carry the oracle method.**
  `.agents/skills/review-change/references/oracle-method.md` states the
  dependency-free method: laws with an authority, an independent model,
  generated histories, shrinking, an optional gap check, and fixing after the
  failing law. `fix-bug` and `review-change` point to it, with no new skill or
  package.
- **The gate lives in the conversation.** `scripts/gate.mjs` no longer starts a
  local server or opens a browser. It prints the artifact, its guide, and its
  sha256; the agent shows that text and records the reply with `--approve` or
  `--changes`. A review manifest under `.tmp/gate/` refuses a decision when a
  file moved after it was printed, and `--approve` prints the approval block.
  `--static`, `--timeout`, `--port`, and the HTML page are gone, so the code
  agent is the only channel.
- **The template ships under MIT.** `LICENSE` covers the template itself.
  `bootstrap` now asks which license the product uses and replaces the file, so
  the template's name does not end up on someone else's work.
- **CI runs verify on every push.** `.github/workflows/verify.yml` runs
  `scripts/verify.sh` on Linux, macOS, and Windows with Node 22.20 and the
  OpenSpec CLI, and enables the commit gate first. The CI block in `AGENTS.md`
  now names the `gh` commands that wait for the run, print its state and URL,
  and read a failed log. The first hosted run caught what the local shells
  could not: `check-change.sh` expanded an empty array under `set -u`, which
  bash 3.2 rejects, so the approval loop now uses the same guard as the change
  loop. There is nothing to deploy from a template, so the Deploy block stays
  empty and `check-change.sh` says releases are manual.
- **The CI block waits for the run itself.** `scripts/ci-run.sh` retries until
  GitHub has created the run, then watches it, prints its state and URL, or
  reads its failed log. The three CI lines are that script, not a repeated
  `gh run list` that raced the push.
- **The maintenance note is tracked.** `.template/maintenance.md` holds the
  instructions for editing the template itself, so a fresh clone keeps them.
  `AGENTS.override.md` is now only an untracked pointer for agents that load a
  directory override, and `bootstrap` deletes both from a copy.
- **Actions are pinned by commit.** `checkout` and `setup-node` run a SHA with
  the release in a comment, and Dependabot opens the weekly bump.
- **The checks cover an active change.** A fixture with an L1 change and a
  delta spec proves the level line and the scenario-test warning, paths the
  empty template never exercised.
- **The tests find Git Bash on Windows.** The `bash` on `PATH` is often WSL's,
  which cannot see the Windows temp directory the fixtures use, so six tests
  failed on a clean Windows checkout even though the scripts were fine. The
  test helper now prefers Git for Windows' `bash`, `verify.sh` names WSL when
  it finds it without `node`, and the checks that need `node` or `openspec` say
  which one is missing instead of one combined warning.
- **No OpenSpec version is named.** The template used to write one into
  Project facts, the README, and the bootstrap skill, and the three went out of
  step with each other and with the installed CLI, so a copy could pass its
  check carrying skills the CLI would rewrite. The pin is gone. `openspec
  --version` reports the truth, `openspec update` brings the generated skills to
  it, and `scripts/check-change.sh` compares the skills with the installed CLI
  instead of with a number. An upgrade is now one command, not an edit in three
  files.
- **A seventh generated skill.** The CLI installs `openspec` beside the six
  `openspec-*` workflows: a router that says which workflow a request belongs
  to. It names workflows the core profile does not install, so treat the names
  it lists as the CLI's vocabulary rather than as skills this repository has.
  The paragraph `AGENTS.md` writes over the propose skill still matches the text
  the CLI installs.
- **A maintenance note for this repository.** The template is its own target,
  so `AGENTS.override.md` at the root replaces `AGENTS.md` for an agent working
  here and says what does not bind: routing, gates, branches, the loop. It stays
  untracked, and `bootstrap` deletes it if a folder copy carries it, because a
  project must never inherit "ignore your own contract".
- **The check reads source, not build output.** `scripts/check-change.sh`
  scanned the whole working tree for `shortcut:` markers, so the first build in
  a Rust, .NET, or JavaScript project made every commit fail on strings inside
  `target/`, `obj/`, or `dist/`. The scan now skips binaries and every path git
  ignores, which is where a stack puts its build output, so no project has to
  name its build directory or write a decision to work around the check. A copy
  that patched this locally can take the template version and drop the patch.
