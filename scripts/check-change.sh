#!/usr/bin/env bash
# Checks the rules this repository claims a machine enforces. It needs bash, git,
# and the text tools Git for Windows and any Unix-like shell ship, including the
# bash 3.2 that macOS still runs: grep, sed, awk, sort, tr, head, cat, cut, find,
# and dirname. `git config core.hooksPath .githooks` installs the
# pre-commit hook that runs it, once per clone.
#
#   bash scripts/check-change.sh
#
# Exit status: 0 when every check passes, 1 when any check fails. Warnings
# never change the exit status.

set -uo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root" || exit 1

failures=()
warnings=()

section() { printf '\n==> %s\n' "$*"; }
bad() { failures+=("$1"); printf '  FAIL %s\n' "$1"; }
warn() { warnings+=("$1"); printf '  WARN %s\n' "$1"; }
ok() { printf '  ok   %s\n' "$*"; }

# A build artifact is not source, and two things make one: it is a binary, which
# carries the words its source used, or it is a generated text file, which git
# ignores and so nobody commits. Both are filtered here rather than by naming
# each language's build directory: the ignore file already names them, and a
# directory list would go stale the next time a project changes stack.
ignored_paths=$(git ls-files --others --ignored --exclude-standard --directory 2>/dev/null)

source_grep() {
  grep "$@" 2>/dev/null | while IFS= read -r hit; do
    path=${hit%%:*}
    path=${path#./}
    skip=0
    while IFS= read -r dir; do
      dir=${dir%/}
      [[ -z "$dir" ]] && continue
      case "$path" in
        "$dir" | "$dir"/*) skip=1; break ;;
      esac
    done <<< "$ignored_paths"
    [[ $skip -eq 0 ]] && printf '%s\n' "$hit"
  done
}

# --- changelog --------------------------------------------------------------

section "Changelog"
if [[ ! -f CHANGELOG.md ]]; then
  bad "CHANGELOG.md is missing"
elif ! grep -qx '## Unreleased' CHANGELOG.md; then
  bad "CHANGELOG.md has no '## Unreleased' heading, so there is nowhere to record what the next release carries"
else
  ok "CHANGELOG.md carries an Unreleased heading; the release renames it"
fi

# --- contract documents ----------------------------------------------------

section "Contract documents"
for doc in AGENTS.md REPO-FACTS.md CONVENTIONS.md adr/README.md; do
  if [[ -f "$doc" ]]; then
    ok "$doc"
  else
    bad "$doc is referenced by AGENTS.md but missing"
  fi
done

# --- change metadata -------------------------------------------------------

section "Change metadata"
shopt -s nullglob
changefiles=(openspec/changes/*/.openspec.yaml openspec/changes/archive/*/.openspec.yaml)
if [[ ${#changefiles[@]} -eq 0 ]]; then
  ok "no change folders yet"
fi
# Read every metadata file in one awk pass, then use bash builtins inside the
# loop. A copy with hundreds of archived changes would otherwise start thousands
# of sed/grep processes on every commit; on Git Bash each one costs about 30 ms.
meta_rows=$(awk '
  BEGIN { q = sprintf("%c", 39); strip = "[\"" q "[:space:]]" }
  FNR == 1 {
    if (NR > 1) print prev "\t" (lvl == "" ? "-" : lvl) "\t" (skp == "" ? "-" : skp)
    prev = FILENAME; lvl = ""; skp = ""
  }
  /^x-level:/ {
    v = $0; sub(/^x-level:[[:space:]]*/, "", v); gsub(strip, "", v); lvl = v
  }
  /^skip_specs:/ {
    v = $0; sub(/^skip_specs:[[:space:]]*/, "", v); gsub(strip, "", v); skp = v
  }
  END { if (NR > 0) print prev "\t" (lvl == "" ? "-" : lvl) "\t" (skp == "" ? "-" : skp) }
' ${changefiles[@]+"${changefiles[@]}"} 2>/dev/null)
archived_spec_files=$(find openspec/changes/archive -type f -path '*/specs/*' -name '*.md' -print 2>/dev/null)
adr_artifact_re='^- Artifact: adr/[0-9]{4}-.* sha256:'
spec_artifact_re='^- Artifact: .*/specs/.*\.md sha256:'
# Bash 3.2, which macOS still ships, treats an empty array as unset under
# `set -u`, so the expansion is guarded instead of bare.
while IFS=$'\t' read -r meta level skip; do
  [[ -z "$meta" ]] && continue
  # Empty fields print as "-" because tab is a whitespace IFS character and
  # adjacent tabs collapse, which would shift skip_specs into level.
  [[ "$level" == "-" ]] && level=""
  [[ "$skip" == "-" ]] && skip=""
  dir=${meta%/*}
  case "$level" in
    L0|L1|L2|L3) ;;
    "") bad "$dir: no x-level in .openspec.yaml" ; continue ;;
    *) bad "$dir: x-level '$level' is not L0, L1, L2, or L3" ; continue ;;
  esac
  active=0
  [[ "$dir" != *"/archive/"* ]] && active=1
  proposal_exists=0
  content=""
  if [[ -f "$dir/proposal.md" ]]; then
    proposal_exists=1
    content=$(<"$dir/proposal.md")
    content=${content//$'\r'/}
  fi
  if [[ $active -eq 1 && $proposal_exists -eq 1 ]]; then
    firstline=${content%%$'\n'*}
    if ! [[ "$firstline" =~ (^|[^[:alnum:]])L[0-3]([^[:alnum:]]|$) ]]; then
      bad "$dir: the first line of proposal.md names no level (L0-L3), so the record and .openspec.yaml can drift"
    fi
  fi
  if [[ "$level" == "L0" && "$skip" != "true" ]]; then
    bad "$dir: L0 must set skip_specs: true"
  fi
  if [[ "$level" =~ ^L[23]$ && $proposal_exists -eq 1 ]]; then
    if ! [[ "$content" == *[Aa][Dd][Rr]/* ]]; then
      bad "$dir: $level proposal does not link an ADR"
    fi
  fi
  if [[ $active -eq 1 && $proposal_exists -eq 1 ]]; then
    with_newlines=$'\n'$content$'\n'
    for heading in '## Why' '## What Changes'; do
      [[ "$with_newlines" == *$'\n'"$heading"$'\n'* ]] \
        || bad "$dir: proposal.md has no '$heading' section; openspec accepts it, archive then fails"
    done
    [[ "$with_newlines" == *$'\n## Routing\n'* ]] \
      || bad "$dir: proposal.md has no '## Routing' section, so the four routing answers have no home"
  fi
  if [[ $active -eq 0 && "$level" != "L0" && -f "$dir/proposal.md" ]]; then
    has_approval=0
    has_artifact=0
    adr_artifact=0
    spec_artifact=0
    while IFS= read -r line || [[ -n "$line" ]]; do
      case "$line" in
        '## Approval') has_approval=1 ;;
        '- Artifact: '*)
          has_artifact=1
          [[ "$line" =~ $adr_artifact_re ]] && adr_artifact=1
          [[ "$line" =~ $spec_artifact_re ]] && spec_artifact=1
          ;;
      esac
    done <<< "$content"
    if [[ $has_approval -eq 0 || $has_artifact -eq 0 ]]; then
      bad "$dir: archived $level change has no recorded approval; gate it and record the hashes before archiving"
    fi
    if [[ "$level" == "L2" || "$level" == "L3" ]]; then
      [[ $adr_artifact -eq 1 ]] \
        || bad "$dir: archived $level change has no approved ADR; the decision gate was not recorded"
      if [[ -n "$archived_spec_files" && "$archived_spec_files" == *"$dir/specs/"* ]]; then
        [[ $spec_artifact -eq 1 ]] \
          || bad "$dir: archived $level change has no approved delta spec; gate the spec after the ADR"
      fi
    fi
  fi
  if [[ "$level" == "L3" && $active -eq 0 ]]; then
    for artifact in rehearsal.md rollback.md reconciliation.md; do
      [[ -f "$dir/$artifact" ]] || bad "$dir: L3 archive is missing $artifact"
    done
  fi
  ok "$dir: $level"
done <<< "$meta_rows"

# --- approval record --------------------------------------------------------

section "Approval"
if ! command -v node >/dev/null 2>&1; then
  warn "node is not on PATH, so approved artifacts were not compared with their hashes"
elif [[ ! -f scripts/gate.mjs ]]; then
  warn "scripts/gate.mjs is missing, so approved artifacts were not compared with their hashes"
else
  if out=$(node scripts/gate.mjs --verify-all 2>&1); then
    while IFS= read -r line; do
      [[ -n "$line" ]] && ok "$line"
    done <<< "$out"
  else
    while IFS= read -r line; do
      [[ -n "$line" ]] && bad "${line#FAIL }"
    done <<< "$out"
  fi
fi

# --- specs -----------------------------------------------------------------

# A scenario's test is a line in the project's own code that contains the title.
# Documentation, specs, and the process files the template owns do not count: the
# gate's fixtures carry example scenario titles, and a title that only appears in
# a fixture has no test behind it. One pass over the tree collects every code
# line that carries any known title, and each title is then looked up in that
# corpus: a walk of the tree per commit, not a walk per title.
section "Specs"
corpus=.tmp/check-change-corpus
patterns=.tmp/check-change-titles
durable_all=.tmp/check-change-durable
durable_pairs=.tmp/check-change-durable-pairs
removed_reqs=.tmp/check-change-removed-reqs
removed_titles=.tmp/check-change-removed-titles
to_test=.tmp/check-change-to-test
mkdir -p .tmp
# A requirement an active change removes still sits in the durable spec until
# the archive merges the delta, so its scenario titles outlive the tests the
# change deletes. The delta's `## REMOVED Requirements` heading is what says so.
: > "$removed_reqs"
: > "$removed_titles"

durable_titles=""
if [[ ! -d openspec/specs ]]; then
  ok "openspec/specs does not exist yet"
else
  rendering=$(grep -rEn '(^|[^[:alnum:]_])[0-9]+px([^[:alnum:]_]|$)|class=|fill=|var\(' openspec/specs 2>/dev/null)
  if [[ -n "$rendering" ]]; then
    while IFS= read -r hit; do bad "spec describes rendering, not behavior: $hit"; done <<< "$rendering"
  else
    ok "no rendering detail in the durable specs"
  fi

  durable_titles=$(grep -rh '^#### Scenario:' openspec/specs 2>/dev/null | sed 's/^#### Scenario:[[:space:]]*//')
  printf '%s\n' "$durable_titles" | sed '/^[[:space:]]*$/d' | sort -u > "$durable_all"
  # Each durable scenario paired with the requirement it sits under, so a
  # removal can name the requirement and take its scenarios with it.
  while IFS= read -r specfile; do
    awk '
      /^### Requirement:/ { r = $0; sub(/^### Requirement:[[:space:]]*/, "", r) }
      /^#### Scenario:/ { t = $0; sub(/^#### Scenario:[[:space:]]*/, "", t); printf "%s\t%s\n", r, t }
    ' "$specfile"
  done < <(find openspec/specs -type f -name 'spec.md' -print 2>/dev/null) > "$durable_pairs"
  if [[ -n "$durable_titles" ]]; then
    duplicates=$(printf '%s\n' "$durable_titles" | sort | uniq -d)
    if [[ -n "$duplicates" ]]; then
      while IFS= read -r title; do bad "duplicate scenario title: $title"; done <<< "$duplicates"
    fi
  else
    ok "no scenarios yet"
  fi
fi

# A change's delta spec becomes the durable spec at archive. Rendering detail in
# it is wrong the moment it is written, and after the gate the only honest repair
# is a re-gate, so it fails here. A missing test is expected until apply writes
# one: that is a warning while the change is active, and a failure once the spec
# is durable, which is the block above.
deltas=0
delta_files=()
delta_titles=""
while IFS= read -r specfile; do
  deltas=$((deltas + 1))
  delta_files+=("$specfile")
  hits=$(grep -En '(^|[^[:alnum:]_])[0-9]+px([^[:alnum:]_]|$)|class=|fill=|var\(' "$specfile" 2>/dev/null)
  if [[ -n "$hits" ]]; then
    while IFS= read -r hit; do bad "$specfile describes rendering, not behavior: $hit"; done <<< "$hits"
  fi
  awk -v reqs="$removed_reqs" -v titles="$removed_titles" '
    /^## / { removed = ($0 ~ /^## REMOVED/); next }
    !removed { next }
    /^### Requirement:/ { s = $0; sub(/^### Requirement:[[:space:]]*/, "", s); print s >> reqs }
    /^#### Scenario:/ { s = $0; sub(/^#### Scenario:[[:space:]]*/, "", s); print s >> titles }
  ' "$specfile"
  delta_titles="$delta_titles
$(grep '^#### Scenario:' "$specfile" 2>/dev/null | sed 's/^#### Scenario:[[:space:]]*//')"
done < <(find openspec/changes -path 'openspec/changes/archive' -prune -o -type f -path '*/specs/*' -name 'spec.md' -print 2>/dev/null)
if [[ $deltas -eq 0 ]]; then
  ok "no active change carries a delta spec"
elif command -v node >/dev/null 2>&1 && [[ -f scripts/gate.mjs ]]; then
  # Archive rules (exact requirement titles, dropped scenarios, one SHALL/MUST,
  # a scenario per requirement) run once per commit in one Node process. Catch
  # them here so a reviewer never spends a round on a mechanical defect.
  if out=$(node scripts/gate.mjs --check-specs 2>&1); then
    ok "active delta specs pass the archive preflight"
  else
    while IFS= read -r line; do
      [[ -n "$line" ]] && bad "$line"
    done <<< "$out"
  fi
else
  warn "node or scripts/gate.mjs is missing, so active delta specs were not checked against the archive preflight"
fi

if [[ -n "$durable_titles" || -n "$delta_titles" ]]; then
  printf '%s\n%s\n' "$durable_titles" "$delta_titles" | sed '/^[[:space:]]*$/d' | sort -u > "$patterns"
  source_grep -rhiF --binary-files=without-match \
    --exclude-dir=.git --exclude-dir=.tmp --exclude-dir=node_modules \
    --exclude-dir=openspec --exclude-dir=.agents --exclude-dir=.githooks \
    --exclude-dir=.github --exclude-dir=scripts --exclude='*.md' \
    -f "$patterns" . > "$corpus"
else
  : > "$corpus"
fi
rm -f "$patterns"

# The corpus holds code lines only, so a lookup is a read of a small file.
title_has_test() { grep -qiF -- "$1" "$corpus"; }

if [[ -n "$durable_titles" ]]; then
  # A durable scenario a removal names needs no test: the change deletes the
  # test in apply, and the requirement only leaves the durable spec at archive.
  # Without this, a change that deletes a requirement cannot pass verify.sh
  # before its own archive, and its only way through is to archive first.
  if [[ -s "$removed_reqs" ]]; then
    awk -F'\t' 'NR == FNR { req[$0] = 1; next } ($1 in req) { print $2 }' \
      "$removed_reqs" "$durable_pairs" >> "$removed_titles"
  fi
  grep -vxF -f "$removed_titles" "$durable_all" > "$to_test" || :
  # One awk pass over the corpus, not one grep per title: a project with hundreds
  # of durable scenarios spends minutes in process startup on Windows otherwise.
  if [[ -s "$to_test" ]]; then
    if [[ -s "$corpus" ]]; then
      missing_titles=$(awk '
        NR == FNR { line[NR] = tolower($0); n = NR; next }
        {
          title = tolower($0)
          found = 0
          for (i = 1; i <= n; i++) if (index(line[i], title)) { found = 1; break }
          if (!found) print $0
        }
      ' "$corpus" "$to_test")
    else
      missing_titles=$(<"$to_test")
    fi
    if [[ -n "$missing_titles" ]]; then
      while IFS= read -r title; do
        bad "no test contains the scenario title: $title"
      done <<< "$missing_titles"
    fi
  fi
  if ! printf '%s\n' "${failures[@]:-}" | grep -q 'scenario title'; then
    removed_count=$(grep -c . "$removed_titles")
    if [[ $removed_count -gt 0 ]]; then
      ok "$(grep -c . "$to_test") scenario titles have a test; $removed_count belong to a requirement an active change removes, so they need none until the archive deletes it"
    else
      ok "$(grep -c . "$to_test") scenario titles have a test"
    fi
  fi
fi

if [[ ${#delta_files[@]} -gt 0 ]]; then
  for specfile in "${delta_files[@]}"; do
    untested=0
    while IFS= read -r title; do
      [[ -z "$title" ]] && continue
      title_has_test "$title" || untested=$((untested + 1))
    done < <(grep '^#### Scenario:' "$specfile" 2>/dev/null | sed 's/^#### Scenario:[[:space:]]*//' | grep -vxF -f "$removed_titles")
    if [[ $untested -gt 0 ]]; then
      warn "$specfile: $untested scenario title(s) have no test yet, which is expected until apply writes them; the archive fails without them"
    fi
  done
fi
rm -f "$corpus" "$durable_all" "$durable_pairs" "$removed_reqs" "$removed_titles" "$to_test"

# --- deferred limits -------------------------------------------------------

section "Shortcut markers"
markers=$(source_grep -rn --binary-files=without-match \
  --exclude-dir=.git --exclude-dir=.tmp --exclude-dir=node_modules \
  --exclude-dir=.agents --exclude-dir=scripts --exclude-dir=.githooks \
  --exclude-dir=.github --exclude='*.md' 'shortcut:' .)
if [[ -z "$markers" ]]; then
  ok "no shortcut markers"
else
  missing=0
  while IFS= read -r hit; do
    body=${hit#*shortcut:}
    case "$body" in
      *,*) ;;
      *) bad "shortcut marker with no upgrade trigger: $hit" ; missing=1 ;;
    esac
  done <<< "$markers"
  [[ "$missing" -eq 0 ]] && ok "$(printf '%s\n' "$markers" | grep -c .) shortcut markers carry a trigger"
fi

# --- project facts ---------------------------------------------------------

section "Project facts"
unfilled_count=0
unfilled_list=""
fields=("Product slug" "Stack" "Toolchain" "Trunk branch" "Lint" "Build" \
        "Test" "Run" "Secrets" "Environments")
for field in "${fields[@]}"; do
  if grep -q "^- ${field}:[[:space:]]*$" AGENTS.md 2>/dev/null; then
    unfilled_count=$((unfilled_count + 1))
    unfilled_list="$unfilled_list $field"
  fi
done
if [[ $unfilled_count -gt 0 ]]; then
  warn "Project facts are unfilled:${unfilled_list}"
else
  ok "Project facts are filled in"
fi

# verify.sh runs a command fact through bash -c, which makes two shapes fail
# quietly: a backtick pair, which bash reads as a command substitution, and a
# wrapped continuation, which the reader drops after the first line. A command
# fact is one bare command on one line; notes belong in Toolchain.
for field in Lint Build Test Run; do
  value=$(sed -n "s/^- ${field}:[[:space:]]*//p" AGENTS.md 2>/dev/null | head -1)
  [[ -z "$value" ]] && continue
  if [[ "$value" == *'`'* ]]; then
    bad "$field: the command carries a backtick, so bash runs it as a substitution; write the command bare"
    continue
  fi
  extra=$(awk -v key="- ${field}:" '
    index($0, key) == 1 { seen = 1; next }
    !seen { next }
    /^[[:space:]]*$/ { exit }
    /^[[:space:]]/ { n++; next }
    { exit }
    END { print n + 0 }
  ' AGENTS.md 2>/dev/null)
  case "${extra:-0}" in
    0) ;;
    1) bad "$field: the command is wrapped onto a following line and only the first is run; keep the notes in Toolchain" ;;
    *) bad "$field: the command is wrapped onto ${extra} following lines and only the first is run; keep the notes in Toolchain" ;;
  esac
done

# --- bootstrap -------------------------------------------------------------

section "Bootstrap"
if grep -q '^A repository template for projects where a coding agent writes all the code' README.md 2>/dev/null; then
  if [[ -f adr/0001-*.md ]] || [[ $unfilled_count -gt 0 && $unfilled_count -lt ${#fields[@]} ]]; then
    warn "half bootstrapped: an ADR or Project facts say project, README is still the template's"
  else
    ok "fresh copy: bootstrap has not run yet"
  fi
else
  ok "README is the product's, so bootstrap ran"
  if [[ -z "$(sed -n 's/^- Template:[[:space:]]*//p' AGENTS.md 2>/dev/null | head -1)" ]]; then
    warn "no '- Template:' line in Project facts, so scripts/template-diff.sh cannot compare this copy with the template; record the source, the version, the revision, and the date"
  fi
  if [[ -z "$(sed -n 's/^- Template version:[[:space:]]*//p' AGENTS.md 2>/dev/null | head -1)" ]]; then
    warn "no '- Template version:' line in Project facts; record the template version from the template's .template/VERSION at the recorded revision"
  fi
fi

# --- local gate ------------------------------------------------------------

section "Local gate"
[[ "$(git config --get core.hooksPath 2>/dev/null)" == ".githooks" ]] \
  && ok "core.hooksPath is .githooks" \
  || warn "hooks are off in this clone: git config core.hooksPath .githooks"
# Git runs a hook only when its mode in the index is 100755. Linux and macOS say
# so as a hint and commit anyway; Git for Windows runs the file regardless, so a
# copy that dropped the bit looks healthy on the machine that made it and has no
# gate anywhere else. Every file a hook or a human runs directly is checked.
while IFS= read -r entry; do
  if [[ ! -f "$entry" ]]; then
    bad "$entry is missing"
    continue
  fi
  case "$(git ls-files -s -- "$entry" | cut -d' ' -f1)" in
    100755) ok "$entry" ;;
    "") bad "$entry is not tracked, so the commit gate cannot run it" ;;
    *) bad "$entry is not executable in the index, so git skips it: git update-index --chmod=+x $entry" ;;
  esac
done < <(git ls-files -- '.githooks/pre-commit' '.githooks/commit-msg' 'scripts/*.sh')

# --- declared pipeline -----------------------------------------------------

check_pipeline() {
  local heading=$1 fields=$2 empty=$3
  local field value filled=0 missing=""
  section "$heading"
  if ! grep -Eq "^#{2,3} ${heading}$" AGENTS.md 2>/dev/null; then
    warn "AGENTS.md has no '${heading}' section, so it cannot be declared here"
    return
  fi
  for field in $fields; do
    value=$(sed -n "s/^- ${field}:[[:space:]]*//p" AGENTS.md | head -1)
    if [[ -z "$value" || "$value" == "<"* ]]; then
      missing="$missing $field"
    else
      filled=$((filled + 1))
    fi
  done
  if [[ $filled -eq 0 ]]; then
    ok "$empty"
  elif [[ -z "$missing" ]]; then
    ok "$heading is declared: $fields"
  else
    bad "$heading is half filled, missing${missing}: fill all four or none"
  fi
}

# A Trigger that starts a workflow by hand has to name one that exists and
# declares workflow_dispatch, because gh refuses the rest. A Trigger that pushes
# is the push itself and needs no check.
check_trigger() {
  local value wf base file
  value=$(sed -n 's/^- Trigger:[[:space:]]*//p' AGENTS.md 2>/dev/null | head -1)
  [[ $value =~ gh[[:space:]]+workflow[[:space:]]+run[[:space:]]+([^[:space:]]+) ]] || return 0
  wf=${BASH_REMATCH[1]}
  wf=${wf%\"}
  wf=${wf#\"}
  wf=${wf%\'}
  wf=${wf#\'}
  if [[ "$wf" == .github/workflows/* ]]; then
    file=$wf
  else
    base=${wf%.yml}
    base=${base%.yaml}
    for file in ".github/workflows/$base" ".github/workflows/$base.yml" ".github/workflows/$base.yaml"; do
      [[ -f "$file" ]] && break
    done
  fi
  if [[ ! -f "$file" ]]; then
    bad "the Trigger runs $wf, and no workflow file under .github/workflows/ matches it"
    return
  fi
  if ! grep -Eq '^[[:space:]]*workflow_dispatch[[:space:]]*:' "$file" &&
    ! grep -Eq '^on:[[:space:]]*\[.*workflow_dispatch' "$file"; then
    bad "the Trigger runs $wf by hand and $file declares no workflow_dispatch, so gh refuses it: add the trigger or write the push that starts the run"
  fi
}

check_pipeline CI "Trigger Wait Status Logs" \
  "no CI declared, so the gate is local only"
check_trigger
check_pipeline Deploy "Release Deploy Smoke Rollback" "no Deploy declared"
# A repository that ships on every push and records nothing has no written
# rollback, which is the one thing an incident needs first.
if [[ -z "$(sed -n 's/^- Deploy:[[:space:]]*//p' AGENTS.md 2>/dev/null | head -1)" ]]; then
  if compgen -G '.github/workflows/*deploy*' >/dev/null; then
    warn "a deploy workflow exists under .github/workflows/, so a merge ships; with no block, nothing records how a release is cut or rolled back"
  else
    ok "no deploy workflow either, so releases stay manual"
  fi
fi

# --- remote ----------------------------------------------------------------

section "Remote"
# The push and merge steps of the loop need somewhere to push. A project with no
# remote has not failed: it is local only until the human adds one, and then the
# first push verifies every change that already merged.
trigger=$(sed -n 's/^- Trigger:[[:space:]]*//p' AGENTS.md 2>/dev/null | head -1)
if [[ -n "$(git remote 2>/dev/null)" ]]; then
  ok "a remote is configured, so a pushed branch can get a run"
elif [[ -n "$trigger" ]]; then
  warn "the CI block is filled and this clone has no remote: the loop's push and merge steps wait until one exists, and the first push then runs CI over everything already merged"
else
  ok "no remote and no CI, so this project is local only"
fi

# --- openspec config -------------------------------------------------------

section "OpenSpec config"
if [[ -f openspec/config.yaml ]]; then
  if command -v openspec >/dev/null 2>&1; then
    doctor=$(openspec doctor 2>&1)
    if grep -Eq 'could not parse|could not be read as YAML' <<< "$doctor"; then
      bad "openspec/config.yaml does not parse; the CLI ignores it"
    else
      ok "config.yaml parses and the root is healthy"
    fi
  else
    ok "config.yaml present; OpenSpec CLI not installed, so the repo-owned workflow runs natively"
  fi
else
  ok "no openspec/config.yaml; the files still follow the OpenSpec layout"
fi

# The CLI is optional and the workflow skills are repo-owned. `openspec update`
# rewrites generated skills, so if it was run, point at the clutter rather than
# comparing generated text with an installed version.
generated=$(find .agents/skills -mindepth 1 -maxdepth 1 -type d \( -name openspec -o -name 'openspec-*' \) -print 2>/dev/null | sort)
if [[ -n "$generated" ]]; then
  while IFS= read -r dir; do
    warn "generated OpenSpec skill present: $dir; the repo-owned change-* skills are the workflow, so remove it"
  done <<< "$generated"
else
  ok "no generated OpenSpec skills; change-* skills are repo-owned"
fi

# --- summary ---------------------------------------------------------------

printf '\n'
if [[ ${#failures[@]} -gt 0 ]]; then
  printf '%s check(s) failed, %s warning(s).\n' "${#failures[@]}" "${#warnings[@]}"
  exit 1
fi
printf 'All checks passed, %s warning(s).\n' "${#warnings[@]}"
