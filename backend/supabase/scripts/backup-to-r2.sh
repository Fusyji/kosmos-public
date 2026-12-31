#!/usr/bin/env bash
# Respaldo de la base de Supabase a R2: pg_dump de `public` y de auth.users / auth.identities (esquema + datos),
# cifrado con gpg (AES-256) y subido al bucket privado. También sirve de «latido»: la actividad diaria evita la pausa del plan gratis.
# Rotación sin listar el bucket (la API S3 de R2 no es necesaria para eso): supabase/daily/<Mon..Sun>.tar.gz.gpg (se sobrescribe cada
# semana = 7 días) y, el día 1 de cada mes, supabase/monthly/<AAAA-MM>.tar.gz.gpg (se conserva).
#
# Entorno:
#   BACKUP_PASSPHRASE | BACKUP_PASSPHRASE_FILE   clave de cifrado (obligatoria; nunca se imprime)
#   PGHOST/PGPORT/PGUSER/PGDATABASE/PGPASSWORD   conexión por variables (CI; evita codificar la contraseña en una URL). O bien SUPABASE_DB_URL.
#   Si no hay ninguna, se pide en modo local:
#   uso local: backend/supabase/scripts/backup-to-r2.sh <project-ref> <host-del-pooler>   (pide la contraseña sin eco)
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   subida por la API S3 de R2 (CI). Sin ellos usa `wrangler` (local).
#   R2_BUCKET (kosmos-respaldos) · CONTAINER_CLI (docker) · PG_IMAGE (postgres:17-alpine) · DRY_RUN=1 (no sube)
set -euo pipefail
cli="${CONTAINER_CLI:-docker}"; image="${PG_IMAGE:-docker.io/library/postgres:17-alpine}"; bucket="${R2_BUCKET:-kosmos-respaldos}"
work="$(mktemp -d)"; chmod 700 "$work"; trap 'rm -rf "$work"' EXIT

if [ -n "${BACKUP_PASSPHRASE_FILE:-}" ]; then cp "$BACKUP_PASSPHRASE_FILE" "$work/pass"
elif [ -n "${BACKUP_PASSPHRASE:-}" ]; then printf '%s' "$BACKUP_PASSPHRASE" > "$work/pass"
else echo "Falta BACKUP_PASSPHRASE o BACKUP_PASSPHRASE_FILE" >&2; exit 2; fi
chmod 600 "$work/pass"

if [ -z "${SUPABASE_DB_URL:-}" ] && [ -z "${PGPASSWORD:-}" ]; then
  ref="${1:?Indica el project-ref (o define SUPABASE_DB_URL)}"; host="${2:?Indica el host del pooler}"
  read -rsp "Contraseña de la base de datos (no se muestra): " PGPASSWORD; echo; export PGPASSWORD
  export PGHOST="$host" PGPORT=5432 PGUSER="postgres.$ref" PGDATABASE=postgres
fi

# Script que corre DENTRO del contenedor (herramientas de Postgres 17, que también leen servidores 15/16).
cat > "$work/dump.sh" <<'SH'
set -eu
c="${SUPABASE_DB_URL:-}"
pg_dump ${c:+"$c"} -Fc --no-owner --no-privileges --schema=public -f /out/public.dump
# auth con esquema Y datos: así se restaura también en un Postgres limpio; sobre el mismo proyecto de Supabase se usa pg_restore --data-only.
pg_dump ${c:+"$c"} -Fc --no-owner --no-privileges -t auth.users -t auth.identities -f /out/auth.dump
{
  echo "fecha $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  psql ${c:+"$c"} -At -F' ' -c "select 'auth.users', count(*) from auth.users union all select 'auth.identities', count(*) from auth.identities union all select table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1"
} > /out/manifest.txt
n="$(pg_restore -l /out/public.dump | grep -c 'TABLE DATA')"; [ "$n" -gt 0 ] || { echo "El volcado de public no tiene tablas" >&2; exit 1; }
pg_restore -l /out/auth.dump | grep -q 'TABLE DATA public\|TABLE DATA auth' || { echo "El volcado de auth no tiene datos" >&2; exit 1; }
SH
"$cli" run --rm --network host -e SUPABASE_DB_URL -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE -e PGPASSWORD \
  -v "$work:/out:Z" "$image" sh /out/dump.sh
rm -f "$work/dump.sh"

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
tar -C "$work" -czf "$work/bundle.tar.gz" public.dump auth.dump manifest.txt
gpg --batch --yes --quiet --symmetric --cipher-algo AES256 --passphrase-file "$work/pass" -o "$work/bundle.gpg" "$work/bundle.tar.gz"
sum="$(sha256sum "$work/bundle.gpg" | cut -d' ' -f1)"
echo "Respaldo cifrado $stamp: $(stat -c %s "$work/bundle.gpg") bytes, sha256 ${sum:0:16}…"; sed 's/^/  /' "$work/manifest.txt"

keys=("supabase/daily/$(LC_ALL=C date -u +%a).tar.gz.gpg") # LC_ALL=C: el nombre del día no puede depender del idioma
[ "$(date -u +%d)" = "01" ] && keys+=("supabase/monthly/$(date -u +%Y-%m).tar.gz.gpg")
[ "${DRY_RUN:-0}" = "1" ] && { echo "DRY_RUN: no se sube (${keys[*]})"; cp "$work/bundle.gpg" "${DRY_RUN_OUT:-/dev/null}" 2>/dev/null || true; exit 0; }

if [ -n "${R2_ACCESS_KEY_ID:-}" ]; then
  export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" AWS_DEFAULT_REGION=auto
  ep="https://${R2_ACCOUNT_ID:?Falta R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
  put() { aws s3 cp --only-show-errors --endpoint-url "$ep" "$1" "s3://$bucket/$2"; }
  get() { aws s3 cp --only-show-errors --endpoint-url "$ep" "s3://$bucket/$1" "$2"; }
else
  put() { npx --yes wrangler r2 object put "$bucket/$2" --file "$1" --content-type application/octet-stream --remote >/dev/null; }
  get() { npx --yes wrangler r2 object get "$bucket/$1" --file "$2" --remote >/dev/null; }
fi
for k in "${keys[@]}"; do
  put "$work/bundle.gpg" "$k"
  get "$k" "$work/check.gpg"
  [ "$(sha256sum "$work/check.gpg" | cut -d' ' -f1)" = "$sum" ] || { echo "FALLO: lo descargado de R2 ($k) no coincide con lo subido" >&2; exit 1; }
  rm -f "$work/check.gpg"; echo "Subido y verificado en R2: $bucket/$k"
done
