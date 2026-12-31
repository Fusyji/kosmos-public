#!/usr/bin/env bash
# Aplica las migraciones de backend/insforge/migrations a una instancia LOCAL y desechable de InsForge.
# Se niega a continuar si el directorio de destino no está vinculado a localhost (nunca al proyecto principal).
# Uso: backend/insforge/scripts/apply-local.sh /ruta/a/instancia-local
set -euo pipefail

LOCAL_DIR="${1:?Indica el directorio de la instancia local (creado con: npx -y @insforge/cli local start)}"
REPO_MIGRATIONS="$(cd "$(dirname "$0")/../migrations" && pwd)"

case "$(cd "$LOCAL_DIR" && pwd)" in
  "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"*) echo "ABORTADO: el destino está dentro del repositorio" >&2; exit 1 ;;
esac

host="$(python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(d.get('oss_host',''),d.get('project_name',''))" "$LOCAL_DIR/.insforge/project.json")"
case "$host" in
  "http://localhost:"*" local" | "http://127.0.0.1:"*" local") ;;
  *) echo "ABORTADO: $LOCAL_DIR no está vinculado a una instancia local (destino: ${host%% *})" >&2; exit 1 ;;
esac
echo "Destino verificado: ${host%% *} (proyecto local)"

mkdir -p "$LOCAL_DIR/migrations"
cp "$REPO_MIGRATIONS"/*.sql "$LOCAL_DIR/migrations/"
cd "$LOCAL_DIR"
npx -y @insforge/cli db migrations up --all
npx -y @insforge/cli db migrations list
