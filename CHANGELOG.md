# Changelog

One entry per user-facing change, newest first, under `## Unreleased`. The rules
are in `AGENTS.md` under **Versions and changelog**.

## Unreleased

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
