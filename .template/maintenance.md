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

## History is one commit, and stays one commit

`master` carries exactly one commit, `chore: initialize the AI-first template`.
It is the template. There is no second commit to add.

- Edit, then `git commit --amend --no-edit --no-verify`. Never make a second
  commit, never branch, never merge. `--no-edit` matters: without it Git opens
  an editor, and the commit waits there.
- `--no-verify` is right here and only here: `.githooks/commit-msg` wants an
  `OpenSpec-Change` trailer, which would have to name a change folder this
  repository does not have. Run `scripts/verify.sh` yourself instead.
- Push with `git push --force-with-lease origin master`. Rewriting `master` is
  the intended workflow in this one repository, and the human owns it.
- An amend changes the hash, and every copy records the template revision. Say
  the new hash in the reply.

## Warnings that are correct here

`scripts/check-change.sh` reports unfilled Project facts and a missing
`- Template:` line. That is the template working as designed. Do not fill them
in to silence it: filled Project facts and a recorded template source are what
make a copy stop being a template.

## Keep this note out of every copy

`bootstrap` deletes `.template/` and `AGENTS.override.md` before it does
anything else. If you are reading this in a project that is not the template,
delete it and follow that project's `AGENTS.md`.
