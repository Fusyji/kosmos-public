# Backend Supabase

> **Histórico (nota del 28/12/2026):** ya no hay producción. El Worker de Cloudflare se borró y `kosmos.example.com` no
> sirve Kosmos; lo que aquí se describe como publicado o vigente dejó de estarlo. Hoy se usa en local: `npm run local` (README).

Migraciones, pruebas SQL y scripts que fueron de la base de producción (proyecto `tu-proyecto-ref`, us-west-2) desde el corte
del 21/11/2026.

Para levantar Kosmos entero en tu equipo (`npm run local`, carpeta `local/`), ver «Ejecutar» en el [README principal](../../README.md).

## Cómo añadir una migración

1. Escribirla en `backend/insforge/migrations/`: la carpeta conserva el nombre antiguo, pero **sigue siendo la fuente**.
   No editar a mano `migrations/` ni los `.sql` de `tests/` (no `tests/integration/`, que sí se edita): `scripts/port-migrations.sh` los borra y regenera.
2. `scripts/port-migrations.sh` y después `scripts/run-sql-tests.sh` (Postgres 16 desechable; podman por defecto,
   `CONTAINER_CLI=docker` para docker). El superusuario del contenedor es `supabase_admin`, de modo que `postgres` es un
   rol normal con `BYPASSRLS`, como en Supabase.
3. Histórico (ese proyecto ya no existe; en local basta `npm run local:up`). Con autorización del PO: `scripts/apply-remote.sh tu-proyecto-ref aws-0-us-west-2.pooler.supabase.com`
   (aplica solo las que faltan; la contraseña la teclea quien lo ejecuta). **Antes** de fusionar el código que la necesita.

## Límite de intentos del acceso (K6, `20261227000100_auth-throttle.sql`)

Tabla `kosmos_auth_throttle` y RPC `kosmos_auth_gate` (solo `service_role`): la app cuenta intentos por IP, cuenta y par
cuenta+IP con claves HMAC (`src/lib/auth-throttle.ts`; los umbrales viven allí, no en SQL). Prueba: `tests/auth-throttle.sql`
y la ráfaga de 20 sesiones `tests/auth-throttle-concurrency.sh`; `SQL_TESTS=auth-throttle SQL_TEST_PREFIX=kosmos-k6
CONTAINER_CLI=docker scripts/run-sql-tests.sh` corre solo esa (el contenedor usa `--memory 1g --network none`). La prueba simula las ACL por defecto de Supabase, revisa el catálogo y los límites de entrada, y la ráfaga cubre interbloqueos y la limpieza con `skip locked`; `reset` acepta `force` (solo tras demostrar control del correo). Principio: ningún cubo que bloquee a una víctima sin depender de su IP. El login con contraseña no tiene cubo por cuenta (solo par e IP); los códigos de recuperación y de verificación de registro se cuentan por cuenta+nonce de una cookie de estado firmada (`src/lib/flow-state.ts`); los correos, por cuenta (máx. 1 h). Detalle y cifras en `src/lib/auth-throttle.ts`.
**Histórico. Orden de despliegue obligatorio: aplicar la migración ANTES de desplegar el código.** Sin ella, el acceso, el registro y la
recuperación fallan cerrado para todos. Esta migración se creó solo en `backend/supabase/migrations/`: `port-migrations.sh`
(heredado de InsForge) borra esa carpeta y la regenera desde `backend/insforge/migrations/`, así que no lo ejecutes sin portarla antes.
## Pruebas de integración RLS/RPC (`npm run test:backend`)

Ejecutan las suites `security`, `finance`, `concurrency`, `fx` y `fx-sync-identity`, un contrato del catálogo (`catalog`: RLS, política de sesión y EXECUTE de todas las tablas/funciones de `public`) y el aislamiento A/B más la puerta de sesión Kosmos en todas las tablas y RPC (`isolation`), contra las
**30 migraciones reales** aplicadas en un Postgres desechable (`public.ecr.aws/supabase/postgres`) con PostgREST delante
(`public.ecr.aws/supabase/postgrest`), por HTTP, igual que la aplicación. No forman parte de `npm test`. Requieren `docker`
(`CONTAINER_CLI` para cambiarlo) y las dos imágenes ya descargadas; no hay CI que las ejecute.

- `tests/integration/global-setup.ts` levanta y destruye todo en cada ejecución: red y contenedores `kosmos-it-<pid>-*` con la etiqueta
  `kosmos-it`, Postgres 1 GB, PostgREST 256 MB, puerto aleatorio solo en `127.0.0.1`. Aborta antes de abrir nada si hay `SUPABASE_URL`.
  Nunca lee `.env*` ni habla con un proyecto remoto; el secreto JWT (HS256) es aleatorio y solo vive en memoria.
- `local-env.ts` firma los JWT con `node:crypto` y siembra usuarios (`auth.users`, perfil y sesión Kosmos) por `docker exec psql`; cada
  llamada lleva `Authorization` y `X-Kosmos-Session`. `ADMIN` (rol `kosmos_it_admin`, BYPASSRLS) sustituye al `project_admin` de InsForge.
- El arnés corrige dos diferencias de la imagen frente a Supabase alojado (GoTrue no corre): añade `auth.users.is_anonymous` y hace que
  `auth.uid()` lea también `request.jwt.claims`.
- La configuración de vitest redirige `TMPDIR` y la caché de Vite a `~/.cache/kosmos-it-tmp` (o `KOSMOS_IT_TMPDIR`): nada va a `/tmp`.
- `KOSMOS_IT_MIGRATIONS_DIR` apunta a otra carpeta de migraciones (para mutaciones negativas fuera del repositorio).
- No cubren: firma asimétrica (ES256) de las claves nuevas, Supavisor, GoTrue/OTP real, el BFF ni la latencia de red de producción.

## Qué cambia respecto a InsForge

| InsForge | Supabase |
|---|---|
| Rol administrador `project_admin` | `postgres` (dueño de los objetos y de las funciones `SECURITY DEFINER`) y `service_role` (el que usa el backend con la clave de servicio) |
| `public.crypt` / `public.gen_salt` | `extensions.crypt` / `extensions.gen_salt` (pgcrypto vive en el esquema `extensions`) |
| `auth.users.password` | `auth.users.encrypted_password` (el trigger que borra los dispositivos de confianza al cambiar la contraseña) |
| `alter default privileges for role project_admin` | `for role postgres` |

Sin cambios: `auth.uid()`, `auth.users(id)`, `request.headers` (cabecera `X-Kosmos-Session`), RLS y las firmas de las RPC.
