#!/usr/bin/env bash
# Genera backend/supabase/migrations a partir de backend/insforge/migrations (la fuente de verdad regla heredada de cuando InsForge estaba en producción; histórico).
# Diferencias InsForge → Supabase: rol administrador (project_admin → postgres/service_role), pgcrypto vive en el esquema
# «extensions» y la columna de la contraseña de auth.users se llama encrypted_password.
# Uso: backend/supabase/scripts/port-migrations.sh   (idempotente; sobrescribe la carpeta de destino)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
src="$here/../insforge/migrations"
out="$here/migrations"
rm -f "$out"/*.sql
for f in "$src"/*.sql; do
  sed -E \
    -e '/^[[:space:]]*--/ s/project_admin/postgres/g' \
    -e 's/for role project_admin/for role postgres/g' \
    -e 's/project_admin/service_role/g' \
    -e 's/public\.(crypt|gen_salt)\(/extensions.\1(/g' \
    -e 's/after update of password on auth\.users/after update of encrypted_password on auth.users/' \
    -e 's/new\.password is distinct from old\.password/new.encrypted_password is distinct from old.encrypted_password/' \
    "$f" > "$out/$(basename "$f")"
done
echo "Portadas $(ls "$out" | wc -l) migraciones a $out"
# Supabase concede por defecto EXECUTE de las funciones nuevas de postgres a anon/authenticated/service_role (InsForge no).
cat >> "$out/20261011000100_harden-default-privileges.sql" <<'SQL'

-- Solo Supabase: sus privilegios por defecto también cubren las funciones; se retiran igual que las tablas.
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
SQL
if grep -rn "project_admin\|public\.crypt\|public\.gen_salt" "$out"; then echo "ERROR: quedan referencias de InsForge" >&2; exit 1; fi

# Pruebas SQL: mismas aserciones, con roles de Supabase. Hasta el primer «set role project_admin» se migra como postgres
# (dueño de los objetos, BYPASSRLS, sin superusuario); después se opera como service_role (el rol que usa el backend).
for t in kosmos-security estimated-expenses; do
  awk '
    /^create role project_admin/ {
      print "create role postgres bypassrls createrole; create role service_role bypassrls;"
      print "create schema extensions; create extension pgcrypto schema extensions;"
      print "grant usage on schema extensions to postgres, service_role, anon, authenticated;"; next }
    /^create extension pgcrypto;/ { next }
    { line = $0
      # Dueño (postgres): migraciones y el bloque que crea la función auxiliar. Después, el backend opera como service_role.
      who = (!seen || owner_block) ? "postgres" : "service_role"
      if (line ~ /^grant authenticated to project_admin/) { who = "postgres"; owner_block = 1 }
      gsub(/project_admin/, who, line)
      gsub(/password text/, "encrypted_password text", line); gsub(/set password =/, "set encrypted_password =", line)
      print line }
    /^grant select on auth\.users to project_admin;/ {
      print "grant usage on schema auth to service_role; grant select, update on auth.users to service_role; -- el test simula el cambio de contraseña del servicio de autenticación" }
    /^set role project_admin/ { if (seen) owner_block = 0; seen = 1 }
  ' "$here/../insforge/tests/$t.sql" > "$here/tests/$t.sql"
done
echo "Pruebas SQL portadas a $here/tests"
