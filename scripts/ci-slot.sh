#!/usr/bin/env bash
# NotEnoughNotes front end of the shared server heavy-run queue (Linux port of ci-slot.ps1).
# Owner CPU plan (Kavin, 2026-12-07 21:42 UTC): every heavy run on the server waits in one queue shared by both
# projects, /home/kav1nraavii/orca/shared/heavy.sh: at most 2 heavy runs server-wide, first come first served, run
# under nice -n 10, exit 75 without running when /home has under 10 GB free. Heavy means full CI (the default
# command), full or multi-spec Playwright suites, coverage runs and repeat or flake loops; unit tests, lint,
# typecheck, build and single-spec Playwright runs skip the queue. This script adds the project parts:
# scripts/env.sh, E2E_PORT=<port>, E2E_WORKERS capped at 2 (Playwright --workers; Vitest keeps maxWorkers 1 from
# vitest.config.ts) and a log in ~/.local/state/NotEnoughNotes/ci-logs. Put the time limit inside the command
# (-c 'timeout 2700 npm run ci') so the wait in line does not count against it. Worktrees call the main checkout's
# copy by absolute path with -r "$PWD". Never wrap this script in heavy.sh: it already queues there.
# Before a full CI (a command with `npm run ci` and no `--from`) joins the queue, a pre-flight runs Prettier and
# ESLint on the changed files (scripts/check-changed.sh -T -V), so a format or lint error fails in a minute instead
# of after the wait in line; -F skips it.
# Usage: ci-slot.sh -p <port> [-r <root>] [-c '<command>'] [-l <log>] [-F] | -s (status)
# Exits with the command's exit code (75: too little free disk, the command did not run; 1 from the pre-flight).
set -u
heavy=/home/kav1nraavii/orca/shared/heavy.sh
state="${XDG_STATE_HOME:-$HOME/.local/state}/NotEnoughNotes"
port=0; root="$PWD"; cmd='timeout 2700 npm run ci'; log=''; status=0; preflight=1
while getopts 'p:r:c:l:sF' o; do case $o in
  p) port=$OPTARG;; r) root=$OPTARG;; c) cmd=$OPTARG;; l) log=$OPTARG;; s) status=1;; F) preflight=0;;
  *) exit 2;; esac; done
[ -x "$heavy" ] || { echo "ci-slot: $heavy is missing; tell the coordinator" >&2; exit 2; }
mkdir -p "$state/ci-logs"
if [ "$status" = 1 ]; then
  "$heavy" --status
  for i in 1 2; do # held only by runs that older copies of this script started before the shared queue
    f="$state/ci-slots/slot-$i.lock"
    [ -e "$f" ] && ! flock -n "$f" true && echo "old project lock slot-$i: busy (a run from an older ci-slot.sh)"
  done
  echo "load: $(cut -d' ' -f1-3 /proc/loadavg)"; exit 0
fi
case $port in ''|*[!0-9]*|0) echo "ci-slot: -p <port> is required" >&2; exit 2;; esac
{ cd "$root" 2>/dev/null && [ -f package.json ]; } || { echo "ci-slot: no package.json in $root" >&2; exit 2; }
root=$PWD
[ -n "$log" ] || log="$state/ci-logs/$(basename "$root")-$(date +%Y%m%d-%H%M%S).log"
workers="${E2E_WORKERS:-2}"
case $workers in ''|*[!0-9]*|0) workers=2;; esac
[ "$workers" -gt 2 ] && workers=2
. scripts/env.sh
export E2E_WORKERS="$workers" E2E_PORT="$port"
case $cmd in *'npm run ci'*) case $cmd in *--from*) preflight=0;; esac;; *) preflight=0;; esac
if [ "$preflight" = 1 ]; then
  echo "ci-slot: pre-flight (Prettier and ESLint on changed files) before joining the queue" >&2
  "$(dirname "$(readlink -f "$0")")/check-changed.sh" -T -V ||
    { echo "ci-slot: pre-flight failed; fix the errors above and run again (nothing was queued)" >&2; exit 1; }
fi
echo "ci-slot: joining the shared queue $heavy (port $port, log $log)" >&2
"$heavy" bash -c "$cmd" 2>&1 | tee "$log"
exit "${PIPESTATUS[0]}"
