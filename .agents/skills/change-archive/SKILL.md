---
name: change-archive
description: Merge an OpenSpec change's delta specs into the durable specs, move the change to the archive with its date prefix, and clean up the gate scratch. Use when a change is implemented and verified, before the archive commit, or when the user says archive.
---

# Archive a change

`AGENTS.md` owns gates, the archive commit, and cleanup. This skill changes the
files and moves the folder.

## 1. Check the change is ready

Select the active change under `openspec/changes/<name>/`. Confirm:

- every box in `tasks.md` is `- [x]` (if not, report the count and ask before
  going on)
- every required artifact exists, and for L1+ the approval block is in
  `proposal.md`
- `bash scripts/verify.sh` passed on the `feat` commit and its exact commands
  and results are ready for the archive commit

A `skip_specs: true` change has no delta specs, so there is nothing to merge;
it still archives.

## 2. Merge the delta specs and move the folder

**When `openspec` is on `PATH` (primary path):**

```bash
openspec archive "<name>" --yes
# add --skip-specs when .openspec.yaml sets skip_specs: true
openspec validate --specs
```

**Without the CLI (fallback):**

```bash
node scripts/archive.mjs "<name>"
# --date YYYY-MM-DD only when backdating
```

The fallback follows the same contract as the CLI merge:

- only `ADDED` requirements create a new capability; `## Purpose` seeds its main
  spec, and an existing main spec keeps its `## Purpose` untouched
- `MODIFIED` replaces the requirement and refuses one that drops an existing
  scenario
- `REMOVED` removes the requirement; removing the last one needs
  `retire_capabilities: true` in `.openspec.yaml`, otherwise it is refused
- `RENAMED` changes the requirement heading in place
- content the delta does not mention stays untouched
- the folder moves to `openspec/changes/archive/<YYYY-MM-DD>-<name>`, and an
  already dated name is not dated twice

Both paths check every merge before writing. If either refuses, nothing has
moved; report the reason and fix the delta or the main spec before trying again.
Never copy a delta spec over a main spec by hand.

## 3. Verify and commit

- The archive commit changes only specs and the change folder, so do not rerun
  the full `scripts/verify.sh`; the verified `feat` commit already proved lint,
  build, and tests. The merged specs still need `scripts/check-change.sh` to
  pass: the pre-commit hook runs it on the archive commit, and you can run it
  yourself first. It checks durable specs for rendering detail, duplicate
  scenario titles, and scenario tests.
- Delete the change's review and submission files under `.tmp/gate/`; the record
  lives in `proposal.md` and git, not in scratch.
- Commit `chore: archive <change-name>` as `AGENTS.md` says, recording the
  commands run and their results in the message. The message also records, in
  plain text that reads in a terminal:
  - `What this change does:` in one or two sentences, in the user's terms,
    taken from the `review-change` report.
  - A read-order list: the changed files a reviewer opens, entry point first
    and then down the layers, followed by the mechanical files that need no
    reading (lockfiles, snapshots, generated code). Skip the list for a
    one-file or two-file diff. No fence or special syntax.
- With the CI block filled, run CI on the pushed branch after the archive commit
  and before the merge.
