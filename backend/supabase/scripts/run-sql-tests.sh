#!/usr/bin/env bash
# Ejecuta las pruebas SQL de backend/supabase/tests en un Postgres 16 DESECHABLE (contenedor nuevo por prueba; nunca toca Supabase).
# Superusuario del contenedor: supabase_admin, para que «postgres» sea un rol normal con BYPASSRLS como en Supabase.
# Uso: backend/supabase/scripts/run-sql-tests.sh        (CONTAINER_CLI=docker para usar docker en vez de podman;
#      SQL_TESTS="auth-throttle" para correr solo algunas; SQL_TEST_PREFIX=kosmos-k6 para cambiar el prefijo del contenedor)
set -euo pipefail
cli="${CONTAINER_CLI:-podman}"
root="$(cd "$(dirname "$0")/.." && pwd)"
status=0
for t in ${SQL_TESTS:-kosmos-security estimated-expenses auth-throttle}; do
  name="${SQL_TEST_PREFIX:-kosmos-supabase-test}-$t-$$"
  # Sin red y con tope de memoria: la base es desechable y solo se usa por «exec».
  "$cli" run -d --rm --memory 1g --network none --name "$name" -e POSTGRES_USER=supabase_admin -e POSTGRES_PASSWORD=test-only docker.io/library/postgres:16 >/dev/null
  trap '"$cli" rm -f "$name" >/dev/null 2>&1 || true' EXIT
  # El contenedor arranca un servidor temporal para initdb y luego otro definitivo: hay que esperar al SEGUNDO «ready to accept connections».
  for _ in {1..90}; do [ "$("$cli" logs "$name" 2>&1 | grep -c 'ready to accept connections')" -ge 2 ] && break; sleep 1; done
  for _ in {1..40}; do "$cli" exec "$name" pg_isready -U supabase_admin >/dev/null 2>&1 && break; sleep 1; done
  "$cli" cp "$root" "$name":/test
  ok=0
  if "$cli" exec "$name" psql -U supabase_admin -v ON_ERROR_STOP=1 -q -f "/test/tests/$t.sql" >/dev/null; then echo "OK   $t"; ok=1; else echo "FALLA $t"; status=1; fi
  # La ráfaga concurrente corre en el mismo contenedor, sobre la función ya creada por la prueba SQL.
  if [ "$t" = auth-throttle ] && [ "$ok" = 1 ]; then
    if "$cli" exec "$name" bash /test/tests/auth-throttle-concurrency.sh; then echo "OK   $t (concurrencia)"; else echo "FALLA $t (concurrencia)"; status=1; fi
  fi
  "$cli" rm -f "$name" >/dev/null 2>&1 || true
done
exit $status
