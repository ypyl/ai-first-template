#!/usr/bin/env bash
# The CI block in AGENTS.md calls this. GitHub can take a few seconds to create
# a run after a push, so wait and status retry before they give up.
#
#   bash scripts/ci-run.sh wait
#   bash scripts/ci-run.sh status
#   bash scripts/ci-run.sh logs
#
# It reports the run for HEAD on the current branch, which is the one the push
# started; an older run on the same branch would otherwise answer first. It
# needs gh, authenticated for the repository's remote.

set -uo pipefail

command -v gh >/dev/null 2>&1 || { printf 'gh is not on PATH\n' >&2; exit 1; }

branch=$(git branch --show-current 2>/dev/null)
[[ -n $branch ]] || { printf 'not on a branch\n' >&2; exit 1; }

newest() {
  gh run list --branch "$branch" --commit "$(git rev-parse HEAD)" --limit 1 \
    --json databaseId --jq '.[0].databaseId' 2>/dev/null
}

wait_for_run() {
  local tries=0 id
  while :; do
    id=$(newest)
    if [[ -n $id && $id != null ]]; then
      printf '%s\n' "$id"
      return 0
    fi
    tries=$((tries + 1))
    if (( tries >= 24 )); then
      printf 'no run appeared on %s after two minutes\n' "$branch" >&2
      return 1
    fi
    sleep 5
  done
}

case ${1:-} in
  wait)
    id=$(wait_for_run) || exit 1
    exec gh run watch "$id" --exit-status
    ;;
  status)
    id=$(wait_for_run) || exit 1
    gh run view "$id" --json status,conclusion,url \
      --jq '"\(.status) \(.conclusion // "") \(.url)"'
    ;;
  logs)
    id=$(wait_for_run) || exit 1
    gh run view "$id" --log-failed
    ;;
  *)
    printf 'usage: bash scripts/ci-run.sh wait|status|logs\n' >&2
    exit 2
    ;;
esac
