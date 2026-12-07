#!/usr/bin/env bash
# Heavy-run queue for NotEnoughNotes on the shared server (Linux port of ci-slot.ps1).
# Owner CPU plan (Kavin, 2026-12-07 21:42 UTC; it replaces the old load-12 gate): heavy runs wait in a flock queue
# and run one at a time for this project until the shared server queue (/home/kav1nraavii/orca/shared/heavy.sh) is
# ready. Heavy means full CI (`npm run ci`, the default command), full or multi-spec Playwright suites, coverage runs
# and 10x/20x repeat or flake loops. Each run gets `nice -n 10`, E2E_WORKERS capped at 2 (Playwright --workers) and
# E2E_PORT=<port>; Vitest keeps maxWorkers 1 from vitest.config.ts.
# A run holds both slot lock files, so it also excludes runs started by older copies of this script (they take
# slot-1 or slot-2). Worktrees with an older copy call this one by absolute path with -r "$PWD".
# Usage: ci-slot.sh -p <port> [-r <root>] [-c '<command>'] [-l <log>] | -s (status)
# Tees output to a log, frees the slot and exits with the command's exit code. The command does not inherit the lock
# descriptors, so the slot frees when this script exits, even if a stray child (a hung Playwright worker) lingers.
set -u
state="${XDG_STATE_HOME:-$HOME/.local/state}/NotEnoughNotes"
port=0; root="$PWD"; cmd='npm run ci'; log=''; status=0
while getopts 'p:r:c:l:s' o; do case $o in
  p) port=$OPTARG;; r) root=$OPTARG;; c) cmd=$OPTARG;; l) log=$OPTARG;; s) status=1;; *) exit 2;; esac; done
mkdir -p "$state/ci-slots" "$state/ci-logs"
if [ "$status" = 1 ]; then
  for i in 1 2; do
    if flock -n "$state/ci-slots/slot-$i.lock" true; then echo "slot-$i: free"; else echo "slot-$i: busy"; fi
  done
  echo "one heavy run at a time; load: $(cut -d' ' -f1 /proc/loadavg)"; exit 0
fi
[ "$port" -gt 0 ] || { echo "ci-slot: -p <port> is required" >&2; exit 2; }
[ -f "$root/package.json" ] || { echo "ci-slot: no package.json in $root" >&2; exit 2; }
[ -n "$log" ] || log="$state/ci-logs/$(basename "$root")-$(date +%Y%m%d-%H%M%S).log"
workers="${E2E_WORKERS:-2}"
case $workers in ''|*[!0-9]*|0) workers=2;; esac
[ "$workers" -gt 2 ] && workers=2
exec 9>"$state/ci-slots/queue.lock"; flock 9   # waiters queue here first; locks are always taken in this order
exec 8>"$state/ci-slots/slot-1.lock"; exec 7>"$state/ci-slots/slot-2.lock"
if ! flock -n 8 || ! flock -n 7; then
  echo "ci-slot: another heavy run is in progress; waiting in line" >&2
  flock 8; flock 7
fi
exec 9>&-   # run starting: let the next waiter queue
echo "ci-slot: slot acquired; log $log" >&2
cd "$root" || exit 2
. scripts/env.sh
E2E_WORKERS="$workers" E2E_PORT="$port" nice -n 10 bash -c "$cmd" 2>&1 7>&- 8>&- | tee "$log" 7>&- 8>&-
exit "${PIPESTATUS[0]}"
