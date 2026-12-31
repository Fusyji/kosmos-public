#!/usr/bin/env bash
# Ráfaga concurrente REAL contra kosmos_auth_gate: 20 sesiones psql simultáneas sobre la misma clave con max=5
# deben dejar pasar EXACTAMENTE 5. Se ejecuta dentro del contenedor desechable, tras auth-throttle.sql (que crea la función).
set -euo pipefail
psql_gate() { psql -X -q -At -U supabase_admin -v ON_ERROR_STOP=1 -c "set role service_role" -c "$1"; }
out="$(mktemp -d)"; trap 'rm -rf "$out"' EXIT
burst() { # $1 = clave, $2 = máximo, $3 = sesiones
  for i in $(seq 1 "$3"); do
    psql_gate "select kosmos_auth_gate('hit', null, '{\"buckets\":[{\"key\":\"$1\",\"max\":$2,\"window_s\":900,\"block_s\":900,\"cap_s\":3600}]}')->>'blocked'" > "$out/$1.$i" &
  done
  wait
  cat "$out"/"$1".* | grep -c '^false$' || true
}
passed="$(burst conc:single 5 20)"
[ "$passed" = "5" ] || { echo "ráfaga simple: pasaron $passed (esperado 5)"; exit 1; }
# Dos claves a la vez en orden opuesto (IP→cuenta y cuenta→IP): sin interbloqueos ni intentos de más.
for i in $(seq 1 10); do
  a='{"key":"conc:a","max":5,"window_s":900,"block_s":900,"cap_s":3600}'; b='{"key":"conc:b","max":5,"window_s":900,"block_s":900,"cap_s":3600}'
  psql_gate "select kosmos_auth_gate('hit', null, '{\"buckets\":[$a,$b]}')->>'blocked'" > "$out/ab.$i" &
  psql_gate "select kosmos_auth_gate('hit', null, '{\"buckets\":[$b,$a]}')->>'blocked'" > "$out/ba.$i" &
done
wait
passed="$(cat "$out"/ab.* "$out"/ba.* | grep -c '^false$' || true)"
[ "$passed" = "5" ] || { echo "ráfaga doble: pasaron $passed (esperado 5)"; exit 1; }
# Interbloqueos: 60 sesiones con tres claves compartidas en órdenes distintos. Con el orden de bloqueo por clave no hay ni un error;
# si se pidieran las filas en el orden recibido, PostgreSQL abortaría alguna con «deadlock detected».
orders=('a,b,c' 'c,b,a' 'b,c,a' 'a,c,b' 'c,a,b' 'b,a,c')
bucket() { printf '{"key":"conc:dl:%s","max":1000,"window_s":900,"block_s":900,"cap_s":3600}' "$1"; }
for round in 1 2 3; do
  for i in $(seq 1 20); do
    IFS=, read -r x y z <<< "${orders[$(( (i + round) % 6 ))]}"
    ( psql_gate "select kosmos_auth_gate('hit', null, '{\"buckets\":[$(bucket "$x"),$(bucket "$y"),$(bucket "$z")]}')->>'blocked'" > "$out/dl.$round.$i" 2> "$out/dl.$round.$i.err" || echo ERR > "$out/dl.$round.$i" ) &
  done
  wait
done
if grep -l ERR "$out"/dl.*  >/dev/null 2>&1 || [ "$(cat "$out"/dl.*.err | wc -c)" != 0 ]; then echo "interbloqueo o error en la ráfaga cruzada:"; cat "$out"/dl.*.err | head -3; exit 1; fi
[ "$(cat "$out"/dl.[0-9]*.[0-9]* 2>/dev/null | grep -c '^false$')" = 60 ] || { echo "faltan respuestas en la ráfaga cruzada"; exit 1; }
# Limpieza con `skip locked`: otra sesión tiene bloqueada una fila vieja y la limpieza NO debe esperarla (3 s) ni borrarla.
psql -X -q -At -U supabase_admin -c "insert into kosmos_auth_throttle(key, window_start, updated_at) values ('conc:viejo', now() - interval '3 days', now() - interval '3 days')"
psql -X -q -At -U supabase_admin -c "begin; select 1 from kosmos_auth_throttle where key = 'conc:viejo' for update; select pg_sleep(4); commit" > /dev/null &
holder=$!
sleep 1
started=$(date +%s%N)
psql -X -q -At -U supabase_admin -v ON_ERROR_STOP=1 -c "set role service_role" -c "set statement_timeout = '2000ms'" -c "select kosmos_auth_gate('cleanup')" > /dev/null \
  || { echo "la limpieza esperó a una fila bloqueada (falta skip locked)"; exit 1; }
[ $(( ($(date +%s%N) - started) / 1000000 )) -lt 2000 ] || { echo "la limpieza tardó demasiado"; exit 1; }
wait "$holder"
[ "$(psql_gate "select count(*) from kosmos_auth_throttle where key = 'conc:viejo'")" = 1 ] || { echo "la limpieza borró una fila bloqueada"; exit 1; }
echo "OK ráfaga concurrente: 5 de 20, 5 de 20 cruzadas y 60 sesiones sin interbloqueos y limpieza sin esperas"
