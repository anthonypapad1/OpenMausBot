#!/bin/bash
# Takes pictures of the iPhone app's main screens, light and dark, from its
# built-in demo data (Session.swift, `-store-preview`; Debug builds only).
# Usage: iphone-screens.sh <CorsoPhone.app> <output folder>
set -euo pipefail
app=$1 out=$2
mkdir -p "$out"

# A stuck simulator otherwise holds the Mac until the job's own limit, without a word about where.
say() { echo "$(date +%T) $*"; }
sim() { # seconds allowed, then simctl's arguments
  local limit=$1 status=0; shift
  perl -e 'alarm shift; exec @ARGV' "$limit" xcrun simctl "$@" || status=$?
  [ "$status" -eq 0 ] || echo "::error::simctl $1 failed or took over $limit s (exit $status)" >&2
  return "$status"
}

device=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
phones = [d for r, ds in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in ds if d["name"].startswith("iPhone")]
phones.sort(key=lambda d: ("Pro Max" in d["name"], "Pro" in d["name"], d["name"]))
print(phones[-1]["udid"])')
say "starting $device"
sim 120 boot "$device"
sim 600 bootstatus "$device" -b >/dev/null
say "started"
sim 120 status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
sim 180 install "$device" "$app"

shot() { # name, then launch arguments
  local name=$1-$look; shift
  # GitHub's Intel Macs need over a minute for each one: keep what there is rather than run out of time.
  if [ "$SECONDS" -gt 1500 ]; then echo "::warning::no time left for $name"; return; fi
  say "$name"
  sim 180 launch --terminate-running-process "$device" ai.runcorso.app \
    -AppleLanguages "(en)" -AppleLocale en_US "$@" >/dev/null
  # An empty launch screen makes a file of about 90 KB, and any real screen over 200 KB.
  for _ in 1 2 3 4; do
    sleep 15
    sim 180 io "$device" screenshot "$out/$name.png" >/dev/null
    if [ "$(stat -f %z "$out/$name.png")" -gt 130000 ]; then return; fi
  done
  echo "::warning::$name is still empty after a minute"
}

seen=(-companion.onboarding.welcomeSeen YES -companion.onboarding.notificationsSeen YES -companion.prefs.islandIntro never)
for look in light dark; do
  sim 120 ui "$device" appearance "$look"
  shot 1-welcome
  shot 2-today "${seen[@]}" -store-preview -today-preview
  shot 3-desks "${seen[@]}" -store-preview
  shot 4-threads "${seen[@]}" -store-preview -threads-preview
  shot 5-question "${seen[@]}" -store-preview -question-preview
  shot 6-approval "${seen[@]}" -store-preview -approval-preview
done
ls "$out"
