#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 or 21 installation}"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
export PATH="$JAVA_HOME/bin:$PATH"
signing_dir="${KOSMOS_SIGNING_DIR:-$HOME/.local/share/kosmos-android/signing}"
test -f "$signing_dir/release.keystore"
test -f "$signing_dir/password"
tools="$ANDROID_HOME/build-tools/35.0.0"
bash ./gradlew --no-daemon assembleRelease
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT
"$tools/zipalign" -p -f 4 app/build/outputs/apk/release/app-release-unsigned.apk "$work_dir/aligned.apk"
"$tools/apksigner" sign --ks "$signing_dir/release.keystore" --ks-key-alias kosmos \
  --ks-pass "file:$signing_dir/password" \
  --out "$work_dir/kosmos.apk" "$work_dir/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$work_dir/kosmos.apk"
node verify-release.cjs "$work_dir/kosmos.apk"
version=$(node -p "require('./twa-manifest.json').appVersion")
mkdir -p ../public/downloads
cp "$work_dir/kosmos.apk" "../public/downloads/kosmos-$version.apk"
(cd ../public/downloads && sha256sum "kosmos-$version.apk" > "kosmos-$version.apk.sha256")
echo "Release ready: public/downloads/kosmos-$version.apk"
