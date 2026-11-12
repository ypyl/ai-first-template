# Changelog

One entry per user-facing change, newest first, under `## Unreleased`. The rules
are in `AGENTS.md` under **Versions and changelog**.

## Unreleased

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
