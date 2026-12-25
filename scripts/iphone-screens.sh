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
sim 600 bootstatus "$device" -b
say "started"
sim 60 status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
sim 180 install "$device" "$app"

shot() { # name, then launch arguments
  local name=$1; shift
  for look in light dark; do
    say "$name $look"
    sim 60 ui "$device" appearance "$look"
    sim 120 launch --terminate-running-process "$device" ai.runcorso.app \
      -AppleLanguages "(en)" -AppleLocale en_US "$@" >/dev/null
    sleep 6
    sim 60 io "$device" screenshot "$out/$name-$look.png" >/dev/null
  done
}

seen=(-companion.onboarding.welcomeSeen YES -companion.onboarding.notificationsSeen YES -companion.prefs.islandIntro never)
shot 1-welcome
shot 2-today "${seen[@]}" -store-preview -today-preview
shot 3-desks "${seen[@]}" -store-preview
shot 4-threads "${seen[@]}" -store-preview -threads-preview
shot 5-question "${seen[@]}" -store-preview -question-preview
shot 6-approval "${seen[@]}" -store-preview -approval-preview
ls "$out"
