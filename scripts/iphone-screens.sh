#!/bin/bash
# Takes pictures of the iPhone app's main screens, light and dark, from its
# built-in demo data (Session.swift, `-store-preview`; Debug builds only).
# Usage: iphone-screens.sh <CorsoPhone.app> <output folder>
set -euo pipefail
app=$1 out=$2
mkdir -p "$out"

device=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
phones = [d for r, ds in json.load(sys.stdin)["devices"].items() if "iOS" in r for d in ds if d["name"].startswith("iPhone")]
phones.sort(key=lambda d: ("Pro Max" in d["name"], "Pro" in d["name"], d["name"]))
print(phones[-1]["udid"])')
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b >/dev/null
xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
xcrun simctl install "$device" "$app"

shot() { # name, then launch arguments
  local name=$1; shift
  for look in light dark; do
    xcrun simctl ui "$device" appearance "$look"
    xcrun simctl launch --terminate-running-process "$device" ai.runcorso.app \
      -AppleLanguages "(en)" -AppleLocale en_US "$@" >/dev/null
    sleep 6
    xcrun simctl io "$device" screenshot "$out/$name-$look.png" >/dev/null 2>&1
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
