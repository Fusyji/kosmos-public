#!/usr/bin/env bash
# Carga en Supabase los DATOS de `public` de un respaldo de InsForge (el mismo paquete .tar.gz.gpg). Los usuarios van aparte
# (import-users.mjs, ANTES de esto). Aborta si alguna tabla de public ya tiene filas. Todo en UNA transacción: o entra todo o nada.
# Uso: backend/supabase/scripts/import-data.sh <respaldo.tar.gz.gpg> <archivo-de-clave> <project-ref> <host-del-pooler>
#   (o con SUPABASE_DB_URL en vez de los dos últimos; pide la contraseña sin eco · CONTAINER_CLI=docker · DRY_RUN=1 solo genera el SQL)
# Por qué no se carga el volcado tal cual: ver backend/insforge/scripts/restore-test.sh (orden, `limit`, arrays JSON, identidad).
set -euo pipefail
[ $# -ge 2 ] || { sed -n 5,6p "$0"; exit 2; }
backup="$1"; keyfile="$2"; cli="${CONTAINER_CLI:-docker}"
work="$(mktemp -d)"; chmod 700 "$work"; trap 'rm -rf "$work"' EXIT
gpg --batch --quiet --passphrase-file "$keyfile" -d "$backup" | tar -xz -C "$work"

python3 - "$work" <<'PY'
import glob, json, re, sys
w = sys.argv[1]
sql = open(glob.glob(w + "/public-*.sql")[0]).read()
data = [re.split(r"^-- ", p, maxsplit=1, flags=re.M)[0].strip() for p in re.split(r"^-- Data for table: \w+\n", sql, flags=re.M)[1:]]
body = "\n".join(data)
def arr(m):  # '["a","b"]' -> '{"a","b"}' (las columnas jsonb son objetos, así que solo hay arrays JSON completos como valor)
    return "'{" + ",".join('"' + str(x).replace("\\", "\\\\").replace('"', '\\"') + '"' for x in json.loads(m.group(1).replace("''", "'"))) + "}'"
body = re.sub(r"'(\[[^']*\])'", arr, body)
body = re.sub(r"^(INSERT INTO ledger_revisions \([^)]*\)) VALUES", r"\1 OVERRIDING SYSTEM VALUE VALUES", body, flags=re.M)
body = re.sub(r"^INSERT INTO (\w+) ", r"INSERT INTO public.\1 ", body, flags=re.M)
open(w + "/data.sql", "w").write("begin;\nset local session_replication_role = replica;\n" + body + "\n"
  "select setval(pg_get_serial_sequence('public.ledger_revisions','id'), coalesce(max(id),1)) from public.ledger_revisions;\ncommit;\n")
exp = {}
for m in re.finditer(r"^INSERT INTO public\.(\w+) ", body, flags=re.M): exp[m.group(1)] = exp.get(m.group(1), 0) + 1
open(w + "/expected.txt", "w").write("".join(f"{t} {n}\n" for t, n in sorted(exp.items())))
PY
echo "SQL generado: $(grep -c '^INSERT' "$work/data.sql") filas en $(wc -l < "$work/expected.txt") tablas"
[ "${DRY_RUN:-0}" = "1" ] && { cat "$work/expected.txt"; exit 0; }

if [ -z "${SUPABASE_DB_URL:-}" ]; then
  ref="${3:?Indica el project-ref (o define SUPABASE_DB_URL)}"; host="${4:?Indica el host del pooler}"
  read -rsp "Contraseña de la base de datos (no se muestra): " PGPASSWORD; echo; export PGPASSWORD
  export PGHOST="$host" PGPORT=5432 PGUSER="postgres.$ref" PGDATABASE=postgres
fi
cat > "$work/run.sh" <<'SH'
set -eu
c="${SUPABASE_DB_URL:-}"
q() { psql ${c:+"$c"} -X -At -v ON_ERROR_STOP=1 "$@"; }
tot="$(q -c "select coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int),0) from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and table_name not in ('fx_sync_identity')")"
[ "$tot" = "0" ] || { echo "ABORTADO: public ya tiene $tot filas; no se importa encima" >&2; exit 1; }
q -f /out/data.sql >/dev/null
echo "== conteos tras la carga =="
q -F' ' -c "select table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::int from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1" > /out/got.txt
echo "== filas cuyo usuario no existe en auth.users (debe ser 0) =="
q -c "select 'accounts', count(*) from public.accounts a where not exists (select 1 from auth.users u where u.id=a.user_id)"
SH
"$cli" run --rm --network host -e SUPABASE_DB_URL -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE -e PGPASSWORD \
  -v "$work:/out:Z" docker.io/library/postgres:17-alpine sh /out/run.sh
bad=0
while read -r t n; do
  got="$(awk -v t="$t" '$1==t{print $2}' "$work/got.txt")"
  if [ "${got:-?}" = "$n" ]; then s=IGUAL; else s=DIFERENTE; bad=1; fi
  printf '  %-28s respaldo=%-5s cargado=%-5s %s\n' "$t" "$n" "${got:-?}" "$s"
done < "$work/expected.txt"
[ "$bad" = 0 ] && echo "IMPORTACIÓN OK" || { echo "IMPORTACIÓN CON DIFERENCIAS" >&2; exit 1; }
