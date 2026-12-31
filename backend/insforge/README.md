# Backend InsForge (PostgreSQL)

> **Histórico (nota del 28/12/2026):** ya no hay producción. El Worker de Cloudflare se borró y `kosmos.example.com` no
> sirve Kosmos; lo que aquí se describe como publicado o vigente dejó de estarlo. Hoy se usa en local: `npm run local` (README).

- `migrations/` — esquema, triggers, privilegios/RLS y RPC (formato `insforge db migrations`).
- `scripts/apply-local.sh` — aplica las migraciones a una instancia **local** (aborta con cualquier otro destino).
- `scripts/catalog-checks.sh` — comprobaciones de catálogo de solo lectura (permisos, RLS, funciones) tras migrar.
- `scripts/verify-remote-target.sh` — verificación de solo lectura del proyecto remoto por `project_id` exacto antes de cualquier operación real.
- `tests/` — pruebas de integración con sesiones reales (seguridad, integridad financiera, concurrencia). No forman parte de `npm test`.

El repositorio contiene las migraciones de la aplicación. Los informes siguientes documentan validaciones históricas; para conocer qué migraciones están aplicadas en `appfinanzas`, consulta el catálogo y el historial del proyecto vinculado por lectura antes de desplegar cambios. No reapliques migraciones a ciegas. Detalles y reproducción:
`docs/fase-02.1-validacion-backend.md`; procedimiento de despliegue: `docs/fase-02.1.1-despliegue-controlado.md`.

Aplicada el 19/11/2026 (19:29 Caracas, con autorización del usuario): `20261119000100_login-trusted-devices.sql` («confiar en este dispositivo»: tabla, RPC `kosmos_login_device` y trigger de contraseña). Aplicada sola, desde una carpeta temporal y sin `--all`. Comprobado en el catálogo remoto: RLS activo, sin acceso para `anon` ni `authenticated`, trigger `clear_login_devices_on_password_change` presente.

Aplicada el 14/11/2026: `20261114000100_pin-lock-5-minutes.sql` (inactividad de 5 minutos y operación `lock` del candado).

Al 05/11/2026 estaban aplicadas las migraciones `20261028000300`–`20261028000800`:
ingresos pendientes, gastos estimados, ajustes de saldo, dispositivos de confianza,
PIN por inactividad y exigencia de sesión. La migración BTC `20261101000100`
estaba pendiente en la última comprobación. El historial remoto debe verificarse
de nuevo antes de cualquier cambio. Las pruebas SQL de seguridad están en
`tests/kosmos-security.sql`; las pruebas financieras y de concurrencia asociadas
en `tests/estimated-expenses.sql` y `tests/estimated-expenses-concurrency.sh`.
Ejecutarlas únicamente en una base o contenedor desechable, nunca en producción.
Ver memoria operativa e
implementaciones.

## Operación FX comprobada

El 25/10/2026 (Caracas) se autorizó, por indicación del propietario, la cuenta
configurada en el hosting mediante una fila de `public.fx_sync_identity`. No se
cambiaron grants ni RLS. `fx_insert_rate` insertó 886,2271 para el 23/10/2026,
con fuente `bcv.today` y método `automatico-tercero`; repetir el cron no duplicó
la fila ni sobrescribió la tasa manual previa. Las identidades anteriores se
conservaron. No se almacenan credenciales operativas en esta documentación.

Consultar el manual técnico
y el anexo de verificación.
