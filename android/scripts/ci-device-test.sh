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
adb logcat -d -s T17Test:I AndroidRuntime:E TestRunner:* > "$OUT/logcat.txt" || true
adb exec-out run-as "$PKG" tar c files/shots > "$OUT/shots.tar" 2>/dev/null && (cd "$OUT" && tar xf shots.tar && rm shots.tar) || echo "no screenshots"
# instrument exits 0 even when tests fail: read the summary
if grep -q "FAILURES!!!" "$OUT/instrument.txt" || grep -q "INSTRUMENTATION_FAILED\|Process crashed" "$OUT/instrument.txt" || ! grep -q "^OK (" "$OUT/instrument.txt"; then
  echo "device tests failed on $NAME"; exit 1
fi
