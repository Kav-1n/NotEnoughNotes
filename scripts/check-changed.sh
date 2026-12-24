#!/usr/bin/env bash
# Changed-file checks while building (owner CPU plan, rule 3, 2026-12-07 21:42 UTC). It works on the git checkout in
# $PWD, so a worktree with an older copy (or none) calls the main checkout's script by absolute path. Light work only:
#   1. Prettier --check and ESLint --cache (max warnings 0) on the files changed since the merge base with the
#      integration branch, including uncommitted and untracked files;
#   2. incremental `tsc --noEmit` for the four TypeScript projects (build info in node_modules/.cache/nen-tsc);
#   3. `vitest related --run` on the changed code files (vitest.config.ts keeps one worker), plus every test listed in
#      scripts/scan-tests.txt whose pattern matches a changed or deleted file: those tests read files from disk, which
#      `related` cannot follow.
# All three run under `nice -n 10`. Full lint, typecheck and CI run once, at the pre-review or pre-merge gate,
# through scripts/ci-slot.sh.
# Usage: check-changed.sh [-b <base ref>] [-T] [-V]   (-T: skip tsc; -V: skip Vitest). Exits 1 if a check fails.
set -u
base='origin/Kav1n/feat-notenoughnotes-ipad-app'; run_tsc=1; run_vitest=1
while getopts 'b:TV' o; do case $o in b) base=$OPTARG;; T) run_tsc=0;; V) run_vitest=0;; *) exit 2;; esac; done
root=$(git rev-parse --show-toplevel) || exit 2
cd "$root" || exit 2
. scripts/env.sh >/dev/null
mb=$(git merge-base HEAD "$base") || { echo "check-changed: no merge base with $base" >&2; exit 2; }
mapfile -t files < <({ git diff --name-only --diff-filter=ACMR "$mb"; git ls-files --others --exclude-standard; } |
  sort -u)
mapfile -t code < <(printf '%s\n' "${files[@]}" | grep -E '\.(ts|tsx|js|mjs|cjs)$')
echo "check-changed: ${#files[@]} changed files since $(git rev-parse --short "$mb"), ${#code[@]} of them code"
fail=0
# Worktrees whose node_modules came from `cp -al` share these cache files by hard link, and tsc and ESLint rewrite
# their caches in place, so one tree's run would change another tree's cache. Give this tree its own copies first.
own_copies() {
  find "$1" -type f -links +1 -print0 2>/dev/null | while IFS= read -r -d '' f; do
    cp -p "$f" "$f.own.$$" && mv -f "$f.own.$$" "$f"
  done
}
if [ "${#files[@]}" -gt 0 ]; then
  echo "check-changed: prettier --check"
  nice -n 10 npx prettier --check --ignore-unknown "${files[@]}" || fail=1
fi
if [ "${#code[@]}" -gt 0 ]; then
  echo "check-changed: eslint --cache"
  mkdir -p node_modules/.cache/nen-eslint
  own_copies node_modules/.cache/nen-eslint
  nice -n 10 npx eslint --max-warnings 0 --no-warn-ignored --cache --cache-strategy content \
    --cache-location node_modules/.cache/nen-eslint/ "${code[@]}" || fail=1
fi
if [ "$run_tsc" = 1 ]; then
  mkdir -p node_modules/.cache/nen-tsc
  own_copies node_modules/.cache/nen-tsc
  for p in tsconfig.ink.json tsconfig.worker.json tsconfig.app.json tsconfig.node.json; do
    echo "check-changed: tsc --incremental -p $p"
    nice -n 10 node node_modules/typescript/bin/tsc --noEmit --incremental \
      --tsBuildInfoFile "node_modules/.cache/nen-tsc/${p%.json}.tsbuildinfo" -p "$p" || fail=1
  done
fi
if [ "$run_vitest" = 1 ]; then
  # Deleted and renamed-away paths count too: a scanning test can fail because a file is gone.
  mapfile -t touched < <({ git -c core.quotePath=false diff --name-only --no-renames "$mb";
    git -c core.quotePath=false ls-files --others --exclude-standard; } |
    sort -u)
  scans=()
  if [ -f scripts/scan-tests.txt ] && [ "${#touched[@]}" -gt 0 ]; then
    while read -r test pattern || [ -n "$test" ]; do
      case $test in '' | '#'*) continue ;; esac
      [ "$pattern" != - ] && [ -f "$test" ] || continue
      if printf '%s\n' "${touched[@]}" | grep -qE -- "$pattern"; then scans+=("$test"); fi
    done <scripts/scan-tests.txt
  fi
  # `related` counts a test file as related to itself, so one run covers both lists without running a test twice.
  if [ $((${#code[@]} + ${#scans[@]})) -gt 0 ]; then
    echo "check-changed: vitest related (${#scans[@]} disk-reading tests added)"
    nice -n 10 npx vitest related --run --passWithNoTests "${code[@]}" "${scans[@]}" || fail=1
  fi
fi
if [ "$fail" = 0 ]; then echo "check-changed: PASS"; else echo "check-changed: FAIL" >&2; fi
exit "$fail"
