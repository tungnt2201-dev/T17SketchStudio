#!/usr/bin/env bash
# Runs the instrumented tests on a booted emulator with a given display cutout and navigation mode,
# then pulls screenshots and logs into device-out/. Used by .github/workflows/android.yml.
set -u
NAME="$1"; CUTOUT="$2"; NAV="$3"
OUT=device-out; mkdir -p "$OUT"
PKG=vn.t17.smartscan.debug
adb wait-for-device
adb shell cmd overlay enable "com.android.internal.display.cutout.emulation.$CUTOUT" || echo "no cutout overlay $CUTOUT"
adb shell cmd overlay enable "com.android.internal.systemui.navbar.$NAV" || echo "no nav overlay $NAV"
sleep 8
adb shell wm size > "$OUT/display.txt"; adb shell wm density >> "$OUT/display.txt"
adb shell cmd overlay list | grep -E "cutout|navbar" >> "$OUT/display.txt" || true
adb install -r -g out/test-app-x86_64-debug.apk
adb install -r out/test-androidTest.apk
adb logcat -c
adb shell am instrument -w -r -e device "$NAME" -e clearPackageData false "$PKG.test/androidx.test.runner.AndroidJUnitRunner" | tee "$OUT/instrument.txt"
adb logcat -d > "$OUT/logcat-all.txt" || true
adb logcat -d -s T17Test:I T17:W T17Camera:W AndroidRuntime:E TestRunner:* CameraX:* Camera2CameraImpl:* ImageCapture:* > "$OUT/logcat.txt" || true
adb exec-out run-as "$PKG" tar c files/shots > "$OUT/shots.tar" 2>/dev/null && (cd "$OUT" && tar xf shots.tar && rm shots.tar) || echo "no screenshots"
# release build (R8-minified): installs, starts, shows the library without crashing
REL=vn.t17.smartscan
if [ -f out/T17SmartScan-1.1.0-x86_64.apk ]; then
  adb install -r -g out/T17SmartScan-1.1.0-x86_64.apk
  adb logcat -b all -c
  adb shell am start -W -n "$REL/.MainActivity" | tee "$OUT/release-start.txt"
  sleep 8
  adb exec-out screencap -p > "$OUT/release_library.png"
  adb logcat -d -b crash > "$OUT/release-crash.txt" || true
  # only crashes of this app count (the emulator's own System UI may crash with some cut-out overlays)
  if [ -z "$(adb shell pidof $REL)" ] || grep -q "Process: $REL," "$OUT/release-crash.txt"; then echo "release build crashed on $NAME"; cat "$OUT/release-crash.txt"; RELFAIL=1; fi
fi
# instrument exits 0 even when tests fail: read the summary
if grep -q "FAILURES!!!" "$OUT/instrument.txt" || grep -q "INSTRUMENTATION_FAILED\|Process crashed" "$OUT/instrument.txt" || ! grep -q "^OK (" "$OUT/instrument.txt"; then
  echo "device tests failed on $NAME"; exit 1
fi
[ -z "${RELFAIL:-}" ] || exit 1
