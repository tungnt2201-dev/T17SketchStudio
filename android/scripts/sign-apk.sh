#!/usr/bin/env bash
# Signs the unsigned release APKs from CI with your own keystore.
#   scripts/sign-apk.sh my-release.jks <password> T17SmartScan-1.0.0-arm64-v8a-unsigned.apk [...]
# Each X-unsigned.apk becomes X.apk (the "-unsigned" removed). Needs Java 17+.
set -euo pipefail
KS="$1"; PW="$2"; shift 2
DIR="$(cd "$(dirname "$0")" && pwd)"
JAR="$DIR/../.cache/sign/apksig-2.3.0.jar"
if [ ! -f "$JAR" ]; then
  mkdir -p "$(dirname "$JAR")"
  for i in 1 2 3 4 5 6; do   # Maven Central sometimes answers 429: wait and retry
    curl -fsSL -o "$JAR" https://repo1.maven.org/maven2/com/android/tools/build/apksig/2.3.0/apksig-2.3.0.jar && break
    sleep $((i * 15))
  done
fi
echo "6ef7a58375aa68fb492b58edd97607bee8ee5c5c  $JAR" | sha1sum -c - >/dev/null
ARGS=()
for f in "$@"; do ARGS+=("$f" "${f/-unsigned/}"); done
java --add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED --add-exports java.base/sun.security.util=ALL-UNNAMED -cp "$JAR" "$DIR/SignApk.java" "$KS" "$PW" t17smartscan "${ARGS[@]}"
