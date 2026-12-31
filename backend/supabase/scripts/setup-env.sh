#!/usr/bin/env bash
# Añade a .env.local (ignorado por git) las variables para probar la app contra el proyecto de pruebas de Supabase.
# La clave secreta se pide aquí SIN eco: nunca se muestra ni pasa por argumentos. Las demás líneas de .env.local se conservan.
# Uso: backend/supabase/scripts/setup-env.sh <project-ref> <clave-publicable>
set -euo pipefail
ref="${1:?Indica el project-ref}"; pub="${2:?Indica la clave publicable (sb_publishable_…)}"
case "$pub" in sb_publishable_*) ;; *) echo "ABORTADO: la clave publicable debe empezar por sb_publishable_" >&2; exit 1;; esac
read -rsp "Clave secreta (sb_secret_…, no se muestra): " secret
# Si el portapapeles trae saltos de línea, el resto llega en las lecturas siguientes (si no, cada trozo se ejecutaría como un comando).
while IFS= read -rs -t 1 more; do secret+="$more"; done; echo
secret="$(printf '%s' "$secret" | tr -d '[:space:]')" # espacios o saltos de línea del portapapeles
case "$secret" in sb_secret_*) ;; *) echo "ABORTADO: no empieza por sb_secret_ (recibí ${#secret} caracteres que empiezan por «${secret:0:4}»). Copia la clave de la fila «default» de Secret keys." >&2; exit 1;; esac
file="$(cd "$(dirname "$0")/../../.." && pwd)/.env.local"
touch "$file"; chmod 600 "$file"
set_var() { # reemplaza o añade NOMBRE=valor sin tocar el resto
  local name="$1" value="$2"
  grep -v "^${name}=" "$file" > "$file.tmp" || true
  printf '%s=%s\n' "$name" "$value" >> "$file.tmp"; mv "$file.tmp" "$file"; chmod 600 "$file"
}
set_var SUPABASE_URL "https://${ref}.supabase.co"
set_var SUPABASE_PUBLISHABLE_KEY "$pub"
set_var SUPABASE_SECRET_KEY "$secret"
grep -q '^AUTH_SECURITY_ENCRYPTION_KEY=' "$file" || set_var AUTH_SECURITY_ENCRYPTION_KEY "$(openssl rand -base64 32)"
grep -q '^AUTH_LOGIN_SECRET=' "$file" || set_var AUTH_LOGIN_SECRET "$(openssl rand -base64 32)"
set_var AUTH_SECURITY_ENABLED true
echo "Listo: .env.local actualizado (solo nombres): $(grep -o '^[A-Z_]*=' "$file" | tr -d '=' | tr '\n' ' ')"
