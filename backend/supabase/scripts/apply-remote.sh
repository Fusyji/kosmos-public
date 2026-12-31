#!/usr/bin/env bash
# Aplica backend/supabase/migrations a un proyecto de Supabase, una migración por transacción, y registra el historial
# en supabase_migrations.schema_migrations (el mismo que usa la CLI de Supabase).
# Un proyecto sin historial debe estar VACÍO; uno con historial recibe solo las migraciones que le faltan.
# La contraseña de la base de datos se pide aquí, sin eco: nunca se guarda ni se pasa como argumento.
# Uso: backend/supabase/scripts/apply-remote.sh <project-ref> <host-del-pooler>
#   ej.: apply-remote.sh tu-proyecto-ref aws-0-us-west-2.pooler.supabase.com   (pooler de sesión, puerto 5432, IPv4)
set -euo pipefail
ref="${1:?Indica el project-ref}"; host="${2:?Indica el host del pooler}"
cli="${CONTAINER_CLI:-podman}"
root="$(cd "$(dirname "$0")/.." && pwd)"
read -rp "Se revisarán $(ls "$root/migrations" | wc -l) migraciones (solo se aplican las que falten) al proyecto «$ref». Escribe el project-ref para confirmar: " check
[ "$check" = "$ref" ] || { echo "ABORTADO: no coincide." >&2; exit 1; }
read -rsp "Contraseña de la base de datos (no se muestra): " PGPASSWORD; echo; export PGPASSWORD
psql() { "$cli" run --rm -i -e PGPASSWORD -v "$root/migrations:/m:ro,Z" docker.io/library/postgres:16 \
  psql -h "$host" -p 5432 -U "postgres.$ref" -d postgres -v ON_ERROR_STOP=1 -X "$@"; }
applied="$(psql -Atc "select case when to_regclass('supabase_migrations.schema_migrations') is null then 0 else (select count(*) from supabase_migrations.schema_migrations) end")"
tables="$(psql -Atc "select count(*) from information_schema.tables where table_schema='public'")"
[ "$applied" != "0" ] || [ "$tables" = "0" ] || { echo "ABORTADO: public tiene $tables tablas y no hay historial de migraciones; este script no adopta bases existentes." >&2; exit 1; }
psql -q -c "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text);"
for f in "$root"/migrations/*.sql; do
  b="$(basename "$f" .sql)"; v="${b%%_*}"; n="${b#*_}"
  if [ "$(psql -Atc "select count(*) from supabase_migrations.schema_migrations where version='$v'")" != "0" ]; then echo "ya aplicada  $b"; continue; fi
  psql -q --single-transaction -f "/m/$(basename "$f")" -c "insert into supabase_migrations.schema_migrations(version, name) values ('$v', '$n')" >/dev/null
  echo "aplicada     $b"
done
echo "Listo. Comprueba el historial con: select version, name from supabase_migrations.schema_migrations order by 1;"
