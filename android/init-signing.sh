#!/usr/bin/env bash
set -euo pipefail
umask 077
signing_dir="${KOSMOS_SIGNING_DIR:-$HOME/.local/share/kosmos-android/signing}"
mkdir -p "$signing_dir"
chmod 700 "$signing_dir"
if [[ -e "$signing_dir/release.keystore" || -e "$signing_dir/password" ]]; then
  echo 'Signing material already exists; restore it instead of replacing it.' >&2
  exit 1
fi
openssl rand -hex 32 > "$signing_dir/password"
keytool -genkeypair -keystore "$signing_dir/release.keystore" \
  -storepass:file "$signing_dir/password" -keypass:file "$signing_dir/password" \
  -alias kosmos -keyalg RSA -keysize 3072 -validity 10000 \
  -dname 'CN=Kosmos, OU=Android, O=Kosmos' -storetype PKCS12
chmod 600 "$signing_dir/release.keystore" "$signing_dir/password"
echo "Signing material created in $signing_dir. Back up both files privately."
