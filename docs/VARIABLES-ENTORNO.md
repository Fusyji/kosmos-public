# Variables de entorno de Kosmos

> **Histórico (nota del 28/12/2026):** ya no hay producción. El Worker de Cloudflare se borró y `kosmos.example.com` no
> sirve Kosmos; lo que aquí se describe como publicado o vigente dejó de estarlo. Hoy se usa en local: `npm run local` (README).

Estado al 01/11/2026, tras la migración a Cloudflare Workers
(MIGRACION-CLOUDFLARE.md). **Sin valores**: los valores
viven solo en el almacén de cada plataforma o en archivos `.env*` ignorados por Git.

## Dónde se define cada una

> **Histórico (28/12/2026):** las filas de Cloudflare ya no aplican. En local manda la última sección.

| Dónde | Qué | Cómo |
|---|---|---|
| Compilación (se incrusta en el JS) | `NEXT_PUBLIC_*` | `.env.production`, versionado (único `.env*` permitido por `.gitignore`) |
| Runtime del Worker (Cloudflare) | todas las demás | `npx wrangler secret bulk <archivo> --name kosmos` o panel del Worker → Configuración |
| Desarrollo local | las del servidor | `.env` / `.env.local`; preview de Workers: `.dev.vars` (ignorado) |

## Inventario

> **Histórico (28/12/2026):** «producción», Worker y proyecto de Supabase en la nube ya no existen; los nombres de variable siguen valiendo en local.

| Variable | Obligatoria | Pública | Secreta | Quién la lee | Notas |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_APP_MODE` | no (por defecto `real`) | sí | no | `auth-config.ts` y 4 componentes | Solo el valor exacto `demo` desactiva la autenticación. Debe existir al compilar. |
| `SUPABASE_URL` | sí | no | no | `auth-config.ts` | URL del proyecto de Supabase (rama `feat/supabase-app`; sustituye a `INSFORGE_URL`). |
| `SUPABASE_PUBLISHABLE_KEY` | sí | no | clave publicable (`sb_publishable_…`) | `auth-config.ts`, `supabase.ts` | Identifica el proyecto; los permisos los dan RLS y el JWT del usuario. Sustituye a `INSFORGE_ANON_KEY`. |
| `SUPABASE_SECRET_KEY` | sí con seguridad activa | no | **sí (`service_role`)** | `security-store.ts`, `fx-admin-store.ts` | Clave secreta `sb_secret_…`; va solo en la cabecera `apikey`. Llama a las RPC `kosmos_*`. Sustituye a `INSFORGE_API_KEY`. |
| `AUTH_SECURITY_ENABLED` | sí en producción | no | no | `security-store.ts` | Solo `true` activa sesiones de app, MFA y el límite de intentos del acceso (si falta, ese límite queda apagado: en producción no demo se emite un `console.warn` una vez por isolate, «el límite de intentos del acceso está DESACTIVADO»). |
| `AUTH_SECURITY_ENCRYPTION_KEY` | sí con seguridad activa | no | **sí** | `security-crypto.ts` | 32 bytes en base64 (AES-256-GCM). Cambiarla deja ilegibles los secretos TOTP ya guardados. |
| `AUTH_LOGIN_SECRET` | sí | no | **sí** | `login-challenge.ts`, `flow-state.ts`, `auth-throttle.ts` | HMAC del desafío de login, de las cookies de estado de recuperación y verificación de registro (`flow-state.ts`) y de las claves del límite de intentos (`auth-throttle.ts`); rotarla invalida desafíos y cookies de estado en curso y reinicia los contadores. |
| `CRON_SECRET` | sí para el cron | no | **sí** | `fx/sync/route.ts`, `worker.ts` | Bearer del cron. Sin ella el endpoint responde 503. |
| `FX_SYNC_EMAIL`, `FX_SYNC_PASSWORD` | sí para el cron | no | **sí** | `fx-sync-store.ts` | Cuenta técnica de mínimo privilegio, autorizada en `public.fx_sync_identity`. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | no | sí | — | `auth-config.ts` | Solo valores de reserva; no se usan hoy. |
| `NODE_ENV` | — | — | — | varios | La fija el build. |

Solo pruebas o QA (no desplegar): `CI`, `E2E_PORT`, `INSFORGE_LOCAL_DIR` (pruebas de integración de `backend/insforge`).

## Dependencias del dominio o de la plataforma

- Sin cabeceras propias del hosting ni de IP o país, y sin dominios fijos en el código web.
- Las cookies de sesión no llevan `Domain`: cada host tiene sus propias sesiones.
- Cron: el Cron Trigger de `wrangler.jsonc`
  y `scheduled()` de `worker.ts`. Ambos envían `Authorization: Bearer $CRON_SECRET`.
- Android: `kosmos.example.com` está fijo en `android/` (TWA).

## Reglas

- Nunca imprimir ni versionar valores. Tras usar archivos con valores (`.env.cloudflare`,
  `.dev.vars`), borrarlos.
- `NEXT_PUBLIC_*` no puede ser secreto de runtime: se resuelve al compilar.
- Si se rota `AUTH_SECURITY_ENCRYPTION_KEY`, reinscribir el TOTP de los usuarios con MFA.

> Rama `feat/supabase-app` (Sprint 2): las cookies de sesión pasan a `kosmos_access_token` / `kosmos_refresh_token`; en el corte, todos los usuarios deberán volver a iniciar sesión (los tokens de InsForge no valen en Supabase).

## Entorno local en Docker (`npm run local`)

`backend/supabase/local/local.sh` genera las claves una vez en `~/.config/kosmos-local/stack.env` (600, fuera del repositorio) y
escribe en `.env.local`: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `AUTH_SECURITY_ENABLED`,
`AUTH_SECURITY_ENCRYPTION_KEY`, `AUTH_LOGIN_SECRET` y `CRON_SECRET`. Las demás líneas se conservan; si `SUPABASE_URL` apuntaba a
otro sitio, antes guarda `.env.local.antes-local-<fecha>`. Al arrancar, esas variables se exportan y mandan sobre la terminal.

Solo de `stack.env` (no llegan a la app): `POSTGRES_PASSWORD`, `JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`.
Opcionales del script: `KOSMOS_LOCAL_PROJECT` (`kosmos-local`; debe empezar así), `KOSMOS_LOCAL_PORT_BASE` (`56420`) y
`KOSMOS_LOCAL_MIGRATIONS_DIR` (pruebas).
