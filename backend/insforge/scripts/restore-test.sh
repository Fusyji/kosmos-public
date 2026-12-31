#!/usr/bin/env bash
# Prueba de restauración de un respaldo de InsForge en un Postgres desechable (Docker). No toca ningún servicio remoto.
# Uso: backend/insforge/scripts/restore-test.sh <respaldo.tar.gz.gpg> <archivo-de-clave>
#
# Por qué no se carga el volcado entero: `insforge db export` NO se restaura tal cual (probado el 20/11/2026):
#   - pone políticas, triggers y claves foráneas antes de las funciones y tablas que usan;
#   - no entrecomilla la columna `limit` de `budgets` (error de sintaxis);
#   - escribe los arrays como JSON ('[]') y las columnas de identidad sin OVERRIDING SYSTEM VALUE;
#   - recorta los timestamps a milisegundos (se pierden los microsegundos).
# Receta que sí funciona: esquema = migraciones del repo; datos = solo las secciones «Data for table» del volcado
# (con esos arreglos) + auth.users del JSON, cargados con los triggers desactivados.
set -euo pipefail
[ $# -eq 2 ] || { sed -n 2,3p "$0"; exit 2; }
backup="$1"; keyfile="$2"
here="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"; chmod 700 "$work"
name="kosmos-restore-test-$$"
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

gpg --batch --quiet --passphrase-file "$keyfile" -d "$backup" | tar -xz -C "$work"
docker run -d --rm --name "$name" -e POSTGRES_PASSWORD="$(openssl rand -hex 12)" -e POSTGRES_DB=restore postgres:17-alpine >/dev/null
for _ in $(seq 1 40); do docker exec "$name" pg_isready -U postgres -d restore -q && break; sleep 1; done
psqlx() { docker exec -i "$name" psql -U postgres -d restore -v ON_ERROR_STOP=1 -q "$@"; }

# Stub de InsForge: roles, pgcrypto y auth.users con sus columnas reales.
psqlx <<'SQL'
create role project_admin nologin; create role anon nologin; create role authenticated nologin; create role service_role nologin;
create extension if not exists pgcrypto;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, password text, email_verified boolean, created_at timestamptz, updated_at timestamptz, profile jsonb, metadata jsonb, is_project_admin boolean, is_anonymous boolean);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
SQL
for f in "$here"/migrations/*.sql; do psqlx -f - < "$f" >/dev/null || { echo "FALLA la migración $(basename "$f")" >&2; exit 1; }; done

python3 - "$work" <<'PY'
import glob, json, re, sys
w = sys.argv[1]
sql = open(glob.glob(w + "/public-*.sql")[0]).read()
users = json.load(open(glob.glob(w + "/auth-users-*.json")[0]))
data = [re.split(r"^-- ", p, maxsplit=1, flags=re.M)[0].strip() for p in re.split(r"^-- Data for table: \w+\n", sql, flags=re.M)[1:]]
q = lambda x: "NULL" if x is None else "'" + str(x).replace("'", "''") + "'"
out = ["set session_replication_role = replica;"]
for u in users:
    out.append("insert into auth.users(id,email,password,email_verified,created_at,updated_at,profile,metadata,is_project_admin,is_anonymous) values (%s,%s,%s,%s,%s,%s,%s::jsonb,%s::jsonb,%s,%s);" % (
        q(u["id"]), q(u["email"]), q(u["password"]), str(bool(u["email_verified"])).lower(), q(u["created_at"]), q(u["updated_at"]),
        q(json.dumps(u["profile"])), q(json.dumps(u["metadata"])), str(bool(u["is_project_admin"])).lower(), str(bool(u["is_anonymous"])).lower()))
body = "\n".join(data)
def arr(m):  # '["a","b"]' -> '{"a","b"}' (solo hay arrays JSON completos como valor; las columnas jsonb son objetos)
    return "'{" + ",".join('"' + str(x).replace("\\", "\\\\").replace('"', '\\"') + '"' for x in json.loads(m.group(1).replace("''", "'"))) + "}'"
body = re.sub(r"'(\[[^']*\])'", arr, body)
body = re.sub(r"^(INSERT INTO ledger_revisions \([^)]*\)) VALUES", r"\1 OVERRIDING SYSTEM VALUE VALUES", body, flags=re.M)
open(w + "/data-only.sql", "w").write("\n".join(out) + "\n" + body + "\n")
PY
psqlx -f - < "$work/data-only.sql"
psqlx -Atc "select setval(pg_get_serial_sequence('ledger_revisions','id'), coalesce(max(id),1)) from ledger_revisions" >/dev/null

echo "Restauración OK. Filas por tabla (conteo exacto):"
psqlx -At -F' ' -c "select 'auth.users', count(*) from auth.users union all select table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1" | sed 's/^/  /'
