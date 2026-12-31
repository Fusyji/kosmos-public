#!/usr/bin/env bash
# Kosmos 100 % local: Supabase mínimo en Docker + la app. Guía: README.md de esta carpeta.
# Uso: local.sh [start|up|down|status|user <correo>]   (npm run local, local:up, local:down, local:status, local:user)
# Nunca borra datos: `down` solo detiene contenedores y el volumen de la base es externo a compose.
set -euo pipefail
umask 077

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
migrations="${KOSMOS_LOCAL_MIGRATIONS_DIR:-$root/backend/supabase/migrations}"

export KOSMOS_LOCAL_PROJECT="${KOSMOS_LOCAL_PROJECT:-kosmos-local}"
base="${KOSMOS_LOCAL_PORT_BASE:-56420}"
die() { echo "ERROR: $*" >&2; exit 1; }
[[ "$KOSMOS_LOCAL_PROJECT" =~ ^kosmos-local[a-z0-9-]*$ ]] || die "KOSMOS_LOCAL_PROJECT debe empezar por kosmos-local (solo a-z, 0-9 y guiones)"
[[ "$base" =~ ^[0-9]{4,5}$ ]] && [ "$base" -ge 1024 ] && [ "$base" -le 65000 ] || die "KOSMOS_LOCAL_PORT_BASE no válido"
export APP_PORT="$base" KONG_PORT="$((base + 1))" MAIL_PORT="$((base + 4))"

volume="$KOSMOS_LOCAL_PROJECT-db"
conf="${XDG_CONFIG_HOME:-$HOME/.config}/$KOSMOS_LOCAL_PROJECT"
secrets="$conf/stack.env"
dumps="${XDG_DATA_HOME:-$HOME/.local/share}/$KOSMOS_LOCAL_PROJECT/dumps"

dc() { docker compose -f "$here/compose.yml" "$@"; }
psql_db() { local user="$1"; shift; dc exec -T db psql -h 127.0.0.1 -U "$user" -d postgres -v ON_ERROR_STOP=1 -X -q "$@"; }
query() { psql_db postgres -At -c "$1"; }

load_secrets() {
  [ -f "$secrets" ] || die "No existe $secrets: ejecuta antes «npm run local»"
  set -a; . "$secrets"; set +a
}

# 0 = libre en 127.0.0.1 y ::1
port_free() {
  node -e 'const net=require("net");const p=+process.argv[1];
    const probe=h=>new Promise(r=>{const s=net.createServer().once("error",e=>r(e.code!=="EADDRINUSE")).once("listening",()=>s.close(()=>r(true))).listen(p,h)});
    Promise.all(["127.0.0.1","::1"].map(probe)).then(a=>process.exit(a.every(Boolean)?0:1))' "$1"
}
port_is_ours() { docker ps --filter "label=com.docker.compose.project=$KOSMOS_LOCAL_PROJECT" --format '{{.Ports}}' | grep -q "127\.0\.0\.1:$1->"; }

preflight() { # $1=app si además se va a arrancar la app. No crea nada.
  command -v docker >/dev/null || die "Falta Docker"
  docker info >/dev/null 2>&1 || die "Docker no responde (¿está arrancado y tu usuario tiene permiso?)"
  docker compose version >/dev/null 2>&1 || die "Falta Docker Compose v2"
  command -v node >/dev/null || die "Falta Node 22 o superior"
  [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || die "Se necesita Node 22 o superior"
  local free; free="$(df -Pk "$root" | awk 'NR==2{print $4}')"
  [ "$free" -ge $((3 * 1024 * 1024)) ] || die "Hacen falta al menos 3 GB libres en disco"
  local p
  for p in "$KONG_PORT" "$MAIL_PORT"; do
    port_free "$p" || port_is_ours "$p" || die "El puerto $p está ocupado por otro programa (cambia KOSMOS_LOCAL_PORT_BASE)"
  done
  [ "${1:-}" != app ] || port_free "$APP_PORT" || die "El puerto $APP_PORT está ocupado (¿ya hay un «npm run local» abierto?)"
  if docker volume inspect "$volume" >/dev/null 2>&1; then
    [ "$(docker volume inspect -f '{{index .Labels "app"}}' "$volume")" = kosmos-local ] || die "El volumen $volume existe y no es de Kosmos: no lo toco"
    [ -f "$secrets" ] || die "Existe el volumen $volume pero falta $secrets: restaura ese archivo; no genero claves nuevas sobre datos existentes"
    local c
    for c in $(docker ps -a --filter "volume=$volume" -q); do
      [ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$c")" = "$KOSMOS_LOCAL_PROJECT" ] || die "El volumen $volume lo usa un contenedor ajeno"
    done
  fi
}

create_secrets() {
  [ -f "$secrets" ] && return
  node -e '
    const c=require("crypto");const hex=()=>c.randomBytes(32).toString("hex");const b64=()=>c.randomBytes(32).toString("base64");
    const jwt=hex();const u=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
    const sign=role=>{const b=u({alg:"HS256",typ:"JWT"})+"."+u({role,iss:"kosmos-local",iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+10*365*86400});
      return b+"."+c.createHmac("sha256",jwt).update(b).digest("base64url")};
    for(const [k,v] of Object.entries({POSTGRES_PASSWORD:hex(),JWT_SECRET:jwt,ANON_KEY:sign("anon"),SERVICE_ROLE_KEY:sign("service_role"),
      AUTH_SECURITY_ENCRYPTION_KEY:b64(),AUTH_LOGIN_SECRET:b64(),CRON_SECRET:hex()}))console.log(k+"="+v)' > "$secrets.tmp"
  mv "$secrets.tmp" "$secrets"
  echo "Claves locales nuevas en $secrets (guárdalo: sin él no se abren los datos cifrados)"
}

wait_db() {
  local ok=0 i
  for i in $(seq 1 90); do
    if query "select 1" >/dev/null 2>&1; then ok=$((ok + 1)); else ok=0; fi
    [ "$ok" -ge 2 ] && return # la imagen reinicia una vez al inicializarse: dos respuestas seguidas
    sleep 2
  done
  die "Postgres no arrancó (docker compose -p $KOSMOS_LOCAL_PROJECT logs db)"
}

wait_http() { # $1=url $2=nombre. Usa la clave anónima del entorno, nunca como argumento.
  local i
  for i in $(seq 1 90); do
    node -e 'fetch(process.argv[1],{headers:{apikey:process.env.ANON_KEY}}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))' "$1" && return
    sleep 1
  done
  die "$2 no responde (docker compose -p $KOSMOS_LOCAL_PROJECT logs)"
}

migrate() {
  local history tables f b v n applied=0 pending=() known=" "
  history="$(query "select to_regclass('supabase_migrations.schema_migrations') is not null")"
  tables="$(query "select count(*) from pg_tables where schemaname = 'public'")"
  [ "$history" = t ] && [ "$(query "select count(*) from supabase_migrations.schema_migrations")" != 0 ] || [ "$tables" = 0 ] \
    || die "public tiene tablas pero no hay historial de migraciones: no adopto esta base"
  query "set client_min_messages = warning; create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text)" >/dev/null
  local done_list; done_list=" $(query "select coalesce(string_agg(version, ' '), '') from supabase_migrations.schema_migrations") "
  for f in "$migrations"/*.sql; do
    b="$(basename "$f" .sql)"; [[ "$b" =~ ^[0-9]{14}_[a-z0-9-]+$ ]] || die "Nombre de migración inesperado: $b"
    known+="${b%%_*} "
    [[ "$done_list" == *" ${b%%_*} "* ]] || pending+=("$f")
  done
  for v in $done_list; do [[ "$known" == *" $v "* ]] || echo "AVISO: la base tiene la migración $v, que no está en esta copia del repositorio"; done
  if [ ${#pending[@]} -gt 0 ] && [ "$(query "select count(*) from auth.users")" != 0 ]; then
    mkdir -p "$dumps"
    local dump="$dumps/antes-de-migrar-$(date +%Y%m%d-%H%M%S).dump"
    dc exec -T db pg_dump -h 127.0.0.1 -U supabase_admin -d postgres -Fc -n public -n auth -n supabase_migrations > "$dump"
    echo "Copia previa de la base: $dump"
  fi
  for f in "${pending[@]}"; do
    b="$(basename "$f" .sql)"; v="${b%%_*}"; n="${b#*_}"
    { echo "set client_min_messages = warning;"; cat "$f"; printf "\ninsert into supabase_migrations.schema_migrations(version, name) values ('%s', '%s');\n" "$v" "$n"; } \
      | psql_db postgres --single-transaction >/dev/null || die "La migración $b falló y se revirtió"
    applied=$((applied + 1))
  done
  echo "Migraciones aplicadas ahora: $applied (registradas: $(query "select count(*) from supabase_migrations.schema_migrations"))"
}

up() {
  preflight "${1:-}"
  mkdir -p "$conf"
  create_secrets
  load_secrets
  docker volume inspect "$volume" >/dev/null 2>&1 || docker volume create --label app=kosmos-local "$volume" >/dev/null
  chmod a+r "$here/kong.yml" # Kong lo lee con otro usuario
  dc up -d db
  wait_db
  # Por la entrada estándar, nunca como argumento. La contraseña es hexadecimal (generada aquí).
  printf "alter role authenticator with password '%s';\nalter role supabase_auth_admin with password '%s';\n" "$POSTGRES_PASSWORD" "$POSTGRES_PASSWORD" \
    | psql_db supabase_admin >/dev/null
  dc up -d kong mail auth
  wait_http "http://127.0.0.1:$KONG_PORT/auth/v1/health" Auth
  migrate
  dc up -d rest
  query "notify pgrst, 'reload schema'" >/dev/null
  wait_http "http://127.0.0.1:$KONG_PORT/rest/v1/" PostgREST
}

set_var() { # reemplaza o añade NOMBRE=valor en .env.local sin tocar el resto
  local file="$root/.env.local"
  { grep -v "^$1=" "$file" || true; printf '%s=%s\n' "$1" "$2"; } > "$file.tmp"
  mv "$file.tmp" "$file"
}

write_env() {
  local file="$root/.env.local" url="http://127.0.0.1:$KONG_PORT" old=""
  touch "$file"; chmod 600 "$file"
  old="$(sed -n 's/^SUPABASE_URL=//p' "$file" | tail -1)"
  if [ -n "$old" ] && [ "$old" != "$url" ]; then
    cp "$file" "$file.antes-local-$(date +%Y%m%d-%H%M%S)"
    echo "Tu .env.local apuntaba a otro sitio: guardé una copia (.env.local.antes-local-*)"
  fi
  set_var SUPABASE_URL "$url"
  set_var SUPABASE_PUBLISHABLE_KEY "$ANON_KEY"
  set_var SUPABASE_SECRET_KEY "$SERVICE_ROLE_KEY"
  set_var AUTH_SECURITY_ENABLED true
  set_var AUTH_SECURITY_ENCRYPTION_KEY "$AUTH_SECURITY_ENCRYPTION_KEY"
  set_var AUTH_LOGIN_SECRET "$AUTH_LOGIN_SECRET"
  set_var CRON_SECRET "$CRON_SECRET"
}

install_deps() {
  local mark="$root/node_modules/.kosmos-installed"
  [ -x "$root/node_modules/.bin/next" ] && [ ! "$root/bun.lock" -nt "$mark" ] && return
  echo "Instalando dependencias (necesita internet)…"
  (cd "$root" && umask 022 && npx --yes bun@1.4.4 install --frozen-lockfile)
  touch "$mark"
}

urls() {
  echo "App:    http://localhost:$APP_PORT   (usa «localhost», no 127.0.0.1: si no, guardar da error 403)"
  echo "Buzón:  http://127.0.0.1:$MAIL_PORT   (aquí llegan los códigos de correo)"
}

start_app() {
  cd "$root"
  node scripts/prepare-ocr.mjs
  node scripts/prepare-ort.mjs
  # Exportadas para que mande esto aunque la terminal traiga otra SUPABASE_URL (el entorno gana a .env.local).
  export SUPABASE_URL="http://127.0.0.1:$KONG_PORT" SUPABASE_PUBLISHABLE_KEY="$ANON_KEY" SUPABASE_SECRET_KEY="$SERVICE_ROLE_KEY"
  export AUTH_SECURITY_ENABLED=true NEXT_PUBLIC_APP_MODE=real NEXT_TELEMETRY_DISABLED=1
  unset POSTGRES_PASSWORD JWT_SECRET ANON_KEY SERVICE_ROLE_KEY NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  urls
  echo "Ctrl+C detiene la app; «npm run local:down» detiene la base (los datos se conservan)."
  exec 9>&- # el candado no debe quedarse con la app
  exec node_modules/.bin/next dev -H 127.0.0.1 -p "$APP_PORT"
}

lock() {
  command -v flock >/dev/null || return 0 # ponytail: sin flock (macOS) no hay candado entre dos arranques a la vez
  exec 9>"${XDG_RUNTIME_DIR:-$HOME/.cache}/$KOSMOS_LOCAL_PROJECT.lock"
  flock -n 9 || die "Ya hay otra orden de Kosmos local en marcha"
}

create_user() {
  local email="${1:-}" password
  [[ "$email" == *@*.* ]] || die "Uso: npm run local:user -- correo@ejemplo.com"
  load_secrets
  read -rsp "Contraseña (mínimo 12 caracteres, no se muestra): " password; echo
  [ ${#password} -ge 12 ] || die "Mínimo 12 caracteres"
  EMAIL="$email" PASSWORD="$password" BASE="http://127.0.0.1:$KONG_PORT" node -e '
    const {EMAIL:email,PASSWORD:password,BASE,SERVICE_ROLE_KEY:k}=process.env;
    fetch(BASE+"/auth/v1/admin/users",{method:"POST",headers:{apikey:k,Authorization:"Bearer "+k,"Content-Type":"application/json"},
      body:JSON.stringify({email,password,email_confirm:true})})
    .then(async r=>{if(r.ok)return console.log("Usuario creado. Entra en la app; el código de acceso llega al buzón.");
      const b=await r.json().catch(()=>({}));console.error("No se pudo crear: "+r.status+" "+(b.error_code||b.msg||""));process.exit(1)},
      e=>{console.error("Auth no responde ("+(e.cause?.code||e.name)+"): ¿está arrancado? (npm run local:up)");process.exit(1)})'
}

mkdir -p "$HOME/.cache"
case "${1:-start}" in
  start) lock; up app; write_env; install_deps; start_app ;;
  up) lock; up; urls ;;
  down)
    if [ -f "$secrets" ]; then lock; load_secrets; dc stop; echo "Detenido. Los datos siguen en el volumen $volume."; else echo "No hay nada que detener."; fi ;;
  status)
    load_secrets
    dc ps -a --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
    if query "select 1" >/dev/null 2>&1; then
      echo "Migraciones registradas: $(query "select count(*) from supabase_migrations.schema_migrations" 2>/dev/null || echo 0) de $(ls "$migrations"/*.sql | wc -l)"
    fi
    urls ;;
  user) create_user "${2:-}" ;;
  *) die "Uso: local.sh [start|up|down|status|user <correo>]" ;;
esac
