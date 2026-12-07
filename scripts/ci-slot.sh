#!/usr/bin/env bash
# Machine-wide queue (Linux port of ci-slot.ps1) for full CI and multi-project E2E runs on the shared server.
# Owner rule (2026-12-07): there is no fixed worker count; a full CI or E2E run starts only while the 1-minute load
# average is at most NEN_CI_MAX_LOAD (default 12; 8 cores shared with another project). At most NEN_CI_SLOTS
# (default 2) runs at once. A waiter takes a slot, then waits for the load gate while holding the queue lock, so runs
# start one at a time, at least 120 s apart (the 1-minute average needs that long to show the previous run).
# Usage: scripts/ci-slot.sh -p <port> [-r <root>] [-c '<command>'] [-l <log>] | -s (status)
# Runs the command with E2E_WORKERS=${E2E_WORKERS:-2} and E2E_PORT=<port>, tees output to a log, frees the slot
# and exits with the command's exit code. flock releases when the process dies, so a crash never blocks the queue.
set -u
slots="${NEN_CI_SLOTS:-2}"; maxload="${NEN_CI_MAX_LOAD:-12}"
state="${XDG_STATE_HOME:-$HOME/.local/state}/NotEnoughNotes"
port=0; root="$PWD"; cmd='npm run ci'; log=''; status=0
while getopts 'p:r:c:l:s' o; do case $o in
  p) port=$OPTARG;; r) root=$OPTARG;; c) cmd=$OPTARG;; l) log=$OPTARG;; s) status=1;; *) exit 2;; esac; done
mkdir -p "$state/ci-slots" "$state/ci-logs"
if [ "$status" = 1 ]; then
  for i in $(seq 1 "$slots"); do
    if flock -n "$state/ci-slots/slot-$i.lock" true; then echo "slot-$i: free"; else echo "slot-$i: busy"; fi
  done
  echo "load: $(cut -d' ' -f1 /proc/loadavg) (runs start at or below $maxload)"; exit 0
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
last="$state/ci-slots/last-start"; waited=0
while :; do   # load gate; the queue lock stays held, so the next waiter cannot start in the same minute
  load=$(cut -d' ' -f1 /proc/loadavg); now=$(date +%s); prev=$(cat "$last" 2>/dev/null)
  case $prev in ''|*[!0-9]*) prev=0;; esac
  if awk -v l="$load" -v m="$maxload" 'BEGIN { exit !(l <= m) }' && [ $((now - prev)) -ge 120 ]; then break; fi
  if [ $((waited % 300)) -eq 0 ]; then
    echo "ci-slot: waiting for the load gate (1-minute load $load, limit $maxload; waited ${waited}s)" >&2
  fi
  sleep 30; waited=$((waited + 30))
done
date +%s > "$last"
exec 9>&-   # run starting: let the next waiter queue
echo "ci-slot: slot acquired at load $load; log $log" >&2
cd "$root" || exit 2
. scripts/env.sh
E2E_WORKERS="${E2E_WORKERS:-2}" E2E_PORT="$port" bash -c "$cmd" 2>&1 | tee "$log"
exit "${PIPESTATUS[0]}"
