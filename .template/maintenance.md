# Working on the template repository

`AGENTS.md` in this folder is the product. It states how a *project* runs a
change: routing, levels, gates, branches, archives. None of that is the job in
this repository, because the job here is editing those files. Read `AGENTS.md`
as the thing you are writing, not as instructions to follow.

This note is tracked so a fresh clone keeps it. It is inert: it is not named
`AGENTS.md`, so no agent loads it by accident, and `bootstrap` deletes it from a
copy. In a clone that also carries an untracked `AGENTS.override.md`, that file
points here so an agent which loads a per-directory override sees the pointer.

## What does not bind here

- Routing a change at L0 to L3, and the gate vocabulary that goes with it.
- The explore, propose, apply, archive loop, and `openspec/changes` folders.
- Gates: do not run `node scripts/gate.mjs`, and do not record an approval.
  Nobody approves the template's own edit on a page.
- One change per branch, the `plan`/`feat`/`archive` commits, and merges. Work
  on `master` directly.
- The ADR-first rule and the rule that adding or changing a skill waits for the
  human. Edit `.agents/skills/`, `scripts/`, and `AGENTS.md` when the template
  needs it.
- The changelog filter that keeps refactors out. This changelog records changes
  to the template, which is what a copy needs to read.

## What still binds, because it is not process

- File hygiene. Scratch files go in `.tmp/` and are deleted when the task ends.
- No secrets, no credentials, no rewriting another repository's history or data.
- Ask before a global install, a new external dependency, or anything under
  **Never without the human** that is not process.
- `bash scripts/verify.sh` before every commit. The hook is bypassed below, so
  that run is the only proof anything passed.

## History is kept on the NAS, and GitHub gets one snapshot

`master` is the template's full history. Every edit is a normal commit on top
of the last one, with a subject that says what changed. Never amend, rebase, or
force-push `master`.

- Edit, run `bash scripts/verify.sh`, then commit. The commit message says what
  changed; the template has no change folder, so there are no trailers.
- `--no-verify` is right here and only here: `.githooks/commit-msg` wants an
  `OpenSpec-Change` trailer, which would have to name a change folder this
  repository does not have. Run `scripts/verify.sh` yourself instead.
- Push the full history to the NAS: `git push nas master`. The `nas` remote is
  `ssh://ypyl@192.168.0.100/volume1/git/ai-first-template.git`; never rewrite
  its `master`.
- GitHub (`origin`) holds one commit, the latest tree of `master`, and no
  history. After the NAS push, replace it with a snapshot root commit:

  ```bash
  git push --force origin "$(git commit-tree 'master^{tree}' -m 'chore: template snapshot')":refs/heads/master
  ```

  That force-push is intended for `origin/master` only. GitHub then shows
  exactly one commit and the latest code on every publish.
- Every commit on `master` is a revision a copy can record and fetch, because
  the NAS keeps the history. A copy records the NAS `master` commit as
  `- Template revision:`, not the GitHub snapshot hash, which changes on every
  publish. Say the new `master` hash in the reply.

## The template carries a version

`.template/VERSION` holds the template's semver, a single line such as `1.0.0`.
It travels with the template tree, including the GitHub snapshot, and `bootstrap`
deletes `.template/` from a copy after reading it into Project facts.

- Bump it in the same commit when a change is one a copy would notice: patch for
  a fix or wording, minor for a new or changed workflow capability, major for a
  change a copy cannot take without editing its own files.
- Tag that commit on the NAS as `template-v<version>` and push the tag:
  `git tag template-v<version> && git push nas template-v<version>`. Tags live
  on the NAS with the history; do not push them to the single-commit GitHub
  snapshot.
- A copy records `- Template version:` beside `- Template revision:`. The version
  says which release a human means; the revision stays the exact commit.

## Warnings that are correct here

`scripts/check-change.sh` reports unfilled Project facts and a missing
`- Template:` line. That is the template working as designed. It also warns
about a missing `- Template version:` on a product copy, after bootstrap has
turned it into one. Do not fill them in here to silence it: filled Project
facts and a recorded template source are what make a copy stop being a template.

## Keep this note out of every copy

`bootstrap` deletes `.template/` and `AGENTS.override.md` before it does
anything else. If you are reading this in a project that is not the template,
delete it and follow that project's `AGENTS.md`.
