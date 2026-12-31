#!/usr/bin/env bash
# Prueba de restauración de un respaldo de Supabase (backup-to-r2.sh) en un Postgres DESECHABLE con la imagen real de Supabase
# (roles, auth.users, auth.uid(), extensions). No toca ningún servicio remoto. Compara los conteos con el manifest del respaldo.
# Uso: backend/supabase/scripts/restore-test.sh <respaldo.tar.gz.gpg> <archivo-de-clave>
#   (CONTAINER_CLI=docker · SUPABASE_PG_IMAGE=public.ecr.aws/supabase/postgres:17.11.0.011)
set -euo pipefail
[ $# -eq 2 ] || { sed -n 4,5p "$0"; exit 2; }
backup="$1"; keyfile="$2"
cli="${CONTAINER_CLI:-docker}"; image="${SUPABASE_PG_IMAGE:-public.ecr.aws/supabase/postgres:17.11.0.011}"
work="$(mktemp -d)"; chmod 700 "$work"; name="kosmos-sb-restore-$$"
trap '"$cli" rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

gpg --batch --quiet --passphrase-file "$keyfile" -d "$backup" | tar -xz -C "$work"
"$cli" run -d --rm --name "$name" -e POSTGRES_PASSWORD="$(openssl rand -hex 12)" -v "$work:/r:Z" "$image" >/dev/null
for _ in $(seq 1 90); do "$cli" exec "$name" pg_isready -U postgres -q 2>/dev/null && break; sleep 1; done
sleep 4 # la imagen reinicia una vez tras initdb
sql() { "$cli" exec -i "$name" psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
# El Postgres alojado de Supabase escribe `ALTER COLUMN ... SET (pg_attver=N)` (opción propia que la imagen local no conoce): se descarta al restaurar.
restore() { "$cli" exec "$name" sh -c 'pg_restore -f - --no-owner --no-privileges --disable-triggers "$@" | sed "/SET (pg_attver=/d" | psql -U supabase_admin -d postgres -X -q -o /dev/null' _ "$@"; }

# 1) auth primero (accounts/categories/... tienen claves foráneas a auth.users). Esquema + datos, reemplazando lo de la imagen.
#    Sobre un proyecto de Supabase real NO se hace así: allí se restauraría solo `--data-only`.
restore --clean --if-exists /r/auth.dump 2> "$work/auth.err" || true
echo "auth: $(grep -Ec 'ERROR:' "$work/auth.err" || true) errores (informativo)"
grep -m3 'ERROR:' "$work/auth.err" | cut -c1-300 || true
# 2) public: esquema + datos. --disable-triggers evita que los triggers de integridad reescriban o dupliquen filas al cargar.
sql -c "drop schema if exists public cascade; create schema public;"
restore /r/public.dump 2> "$work/public.err" || true
echo "public: $(grep -Ec 'ERROR:' "$work/public.err" || true) errores"
grep -m5 'ERROR:' "$work/public.err" | cut -c1-300 || true

sql -At -F' ' -c "select 'auth.users', count(*) from auth.users union all select 'auth.identities', count(*) from auth.identities union all select table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1" > "$work/restored.txt"
grep -v '^fecha ' "$work/manifest.txt" | sort > "$work/expected.txt"; sort "$work/restored.txt" > "$work/got.txt"
bad=0
while read -r t n; do
  got="$(awk -v t="$t" '$1==t{print $2}' "$work/got.txt")"
  if [ "${got:-?}" = "$n" ]; then s=IGUAL; elif [[ "$t" == auth.* ]]; then s="DIFERENTE (informativo)"; else s=DIFERENTE; bad=1; fi
  printf '  %-28s respaldo=%-5s restaurado=%-5s %s\n' "$t" "$n" "${got:-?}" "$s"
done < "$work/expected.txt"
[ "$bad" = 0 ] && echo "RESTAURACIÓN OK: las tablas de public coinciden con el respaldo" || { echo "RESTAURACIÓN CON DIFERENCIAS" >&2; exit 1; }
