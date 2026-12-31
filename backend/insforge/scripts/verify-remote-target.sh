#!/usr/bin/env bash
# Verificación de SOLO LECTURA del proyecto remoto de destino, antes de cualquier operación real.
# No basta el hostname: exige que el project_id del enlace local Y el que devuelve la API coincidan con el esperado,
# que no sea una rama, que esté activo, sin operación en curso y con la versión de backend validada.
# Uso: backend/insforge/scripts/verify-remote-target.sh <directorio-vinculado> <project-id-esperado> [versión-esperada]
set -euo pipefail

DIR="${1:?directorio vinculado al proyecto remoto}"
EXPECTED_ID="${2:?project_id esperado (UUID completo)}"
EXPECTED_VERSION="${3:-2.3.3}"

if [ -n "${INSFORGE_PROJECT_ID:-}" ] && [ "$INSFORGE_PROJECT_ID" != "$EXPECTED_ID" ]; then
  echo "ABORTADO: INSFORGE_PROJECT_ID apunta a otro proyecto" >&2; exit 1
fi

cd "$DIR"
LINKED_ID="$(python3 -c "import json;print(json.load(open('.insforge/project.json'))['project_id'])")"
[ "$LINKED_ID" = "$EXPECTED_ID" ] || { echo "ABORTADO: el enlace local apunta a $LINKED_ID" >&2; exit 1; }

npx -y @insforge/cli projects get --project "$EXPECTED_ID" --json | python3 -c "
import json, sys
d = json.load(sys.stdin)
expected_id, expected_version = sys.argv[1], sys.argv[2]
checks = {
  'id coincide': d.get('id') == expected_id,
  'no es una rama': d.get('parent_project_id') is None,
  'activo': d.get('status') == 'active',
  'sin operación en curso': d.get('operation_status') is None,
  'versión de backend ' + expected_version: d.get('service_version') == expected_version,
}
for name, ok in checks.items():
    print(('OK   ' if ok else 'FALLO') + ' ' + name)
print('Destino:', d.get('name'), d.get('id'), d.get('region'))
sys.exit(0 if all(checks.values()) else 1)
" "$EXPECTED_ID" "$EXPECTED_VERSION"
