#!/usr/bin/env bash
# Machine-wide CI queue (Linux port of ci-slot.ps1). At most NEN_CI_SLOTS (default 1) full CI/E2E runs at once.
# Usage: scripts/ci-slot.sh -p <port> [-r <root>] [-c '<command>'] [-l <log>] | -s (status)
# Runs the command with E2E_WORKERS=${E2E_WORKERS:-2} and E2E_PORT=<port>, tees output to a log, frees the slot
# and exits with the command's exit code. flock releases when the process dies, so a crash never blocks the queue.
set -u
slots="${NEN_CI_SLOTS:-1}"; state="${XDG_STATE_HOME:-$HOME/.local/state}/NotEnoughNotes"
port=0; root="$PWD"; cmd='npm run ci'; log=''; status=0
while getopts 'p:r:c:l:s' o; do case $o in
  p) port=$OPTARG;; r) root=$OPTARG;; c) cmd=$OPTARG;; l) log=$OPTARG;; s) status=1;; *) exit 2;; esac; done
mkdir -p "$state/ci-slots" "$state/ci-logs"
if [ "$status" = 1 ]; then
  for i in $(seq 1 "$slots"); do
    if flock -n "$state/ci-slots/slot-$i.lock" true; then echo "slot-$i: free"; else echo "slot-$i: busy"; fi
  done; exit 0
fi
[ "$port" -gt 0 ] || { echo "ci-slot: -p <port> is required" >&2; exit 2; }
[ -f "$root/package.json" ] || { echo "ci-slot: no package.json in $root" >&2; exit 2; }
[ -n "$log" ] || log="$state/ci-logs/$(basename "$root")-$(date +%Y%m%d-%H%M%S).log"
exec 9>"$state/ci-slots/queue.lock"; flock 9   # waiters take the queue lock first, so order is fair
while :; do
  for i in $(seq 1 "$slots"); do
    exec 8>"$state/ci-slots/slot-$i.lock"
    if flock -n 8; then break 2; fi
  done
  sleep 15
done
exec 9>&-   # slot held: let the next waiter queue
echo "ci-slot: slot acquired; log $log" >&2
cd "$root" || exit 2
. scripts/env.sh
E2E_WORKERS="${E2E_WORKERS:-2}" E2E_PORT="$port" bash -c "$cmd" 2>&1 | tee "$log"
exit "${PIPESTATUS[0]}"
