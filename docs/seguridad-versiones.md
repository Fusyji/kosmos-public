# Seguridad, versiones e iconos

La web anuncia su versión en `src/lib/releases.ts`. Antes de publicar una versión nueva, añade una entrada al principio con versión única, fecha y notas. `/releases` es público y está enlazado desde el login y la configuración. `/api/version` responde sin caché. Las pestañas comprueban si cambió la versión al recuperar el foco y cada cinco minutos mientras están visibles; el usuario decide cuándo recargar para no perder formularios.

El contenido web se actualiza al recargar. Los iconos de pestañas/favoritos se sirven desde `src/app/favicon.ico` e `icon.svg`, y el de iOS desde `apple-icon.png`, reutilizando la identidad de Kosmos.

## Activación de seguridad

La implementación no cambia automáticamente la configuración ni la base de producción. InsForge no expone en el SDK instalado gestión multisesión ni TOTP; Kosmos los implementa en su BFF y exige la prueba de sesión también en las tablas financieras y las RPC de escritura de PostgreSQL.

1. Valida primero en una rama de InsForge o una instancia local desechable. Aplica, en orden, las migraciones `20261028000100_kosmos-security.sql` y `20261028000200_security-database-gates.sql`, después de las migraciones existentes del proyecto. La segunda añade políticas restrictivas y extiende `_require_user()`; ambas deben viajar juntas.
2. Configura exclusivamente en el servidor `INSFORGE_API_KEY` y `AUTH_SECURITY_ENCRYPTION_KEY`. La segunda es una clave aleatoria de **32 bytes codificada en base64** (por ejemplo, generada con `openssl rand -base64 32`). Conserva su copia segura: perderla impide descifrar los factores y cambiarla sin migrar las claves rompe MFA. No uses prefijos `NEXT_PUBLIC_`, no pegues claves en comandos compartidos ni las registres en Git.
3. Conserva `AUTH_LOGIN_SECRET`, ya requerido por el acceso existente con contraseña y correo. Publica el código con `AUTH_SECURITY_ENABLED=true` en el servidor. Este indicador solo se lee de la configuración del despliegue. Si falta una clave o falla el backend con la seguridad activa, el acceso falla cerrado.
4. Comprueba con dos navegadores: acceso por contraseña + correo; registro de sesiones; configuración manual de TOTP; nuevo acceso con autenticador; código erróneo y código repetido; recuperación de un solo uso; cierre individual y cierre de las demás sesiones. Verifica además que un JWT nativo sin `X-Kosmos-Session` no pueda consultar ni modificar datos de una cuenta que ya adoptó la protección.

El servidor necesita una clave administrativa de InsForge para la RPC privada de seguridad. Tiene acceso amplio al proyecto: debe vivir solo en el entorno del servidor. Los clientes financieros conservan el JWT del usuario y sus RLS; no usan esa clave para consultar datos financieros.

Al activar el indicador, las sesiones web anteriores deben volver a iniciar sesión. Cada cuenta adopta la protección en la base al completar su primer acceso con el nuevo servidor; a partir de entonces los JWT nativos sin la prueba de sesión tampoco permiten acceso a sus datos. Los usuarios aún no migrados mantienen el comportamiento anterior. La identidad técnica de FX conserva sus permisos propios.

**No desactives el indicador como reversión después de que existan perfiles protegidos:** las políticas seguirán exigiendo la prueba y los accesos antiguos fallarán. Revierte de forma coordinada en un entorno de prueba, conservando las tablas, los secretos y las protecciones de los usuarios con MFA.

## Comportamiento

- Configuración → Gestionar seguridad muestra las sesiones de Kosmos, la actual, su agente de navegador y fechas de inicio/actividad. Las sesiones vencen a los 30 días y su actividad se actualiza como máximo cada cinco minutos.
- La prueba de sesión usa un valor aleatorio de 256 bits en cookie HttpOnly; solo su SHA-256 se guarda en la base. Todas las rutas financieras pasan la prueba a PostgreSQL mediante `X-Kosmos-Session`. RLS restringe las lecturas/escrituras directas y `_require_user()` restringe las tres RPC SECURITY DEFINER de escritura. La API nativa de login no puede crear esta prueba.
- Cerrar sesiones rechaza sus solicitudes siguientes. Una pestaña abierta comprueba la sesión cada minuto o al recuperar el foco y vuelve al login. Esto no borra información que el dispositivo ya había recibido.
- MFA conserva contraseña y código de correo, y añade TOTP cuando está activado. Los tokens del SDK quedan apartados en una cookie cifrada de cinco minutos hasta validar el segundo factor. Los secretos TOTP se cifran con AES-256-GCM vinculados al usuario.
- El alta en la app autenticadora permite escanear un QR generado localmente en el navegador o introducir la clave manualmente; se confirma con un código antes de habilitarla. El QR usa `otpauth://totp` con emisor Kosmos, cuenta del usuario, SHA-1, seis dígitos y periodo de 30 segundos. La clave no se envía a generadores externos. Activarla cierra las demás sesiones de forma atómica. Se generan diez códigos de recuperación de 96 bits, mostrados una sola vez; solo se guardan sus hashes.
- TOTP usa SHA-1, seis dígitos, pasos de 30 segundos y tolerancia de un paso de reloj. El consumo atómico impide repetir el mismo paso o código de recuperación. Ocho intentos fallidos bloquean las verificaciones durante 15 minutos por cuenta.
- Desactivar MFA exige contraseña y un código vigente o de recuperación. Recuperar la contraseña por correo no desactiva MFA. Si se pierden el autenticador y todos los códigos, no hay un bypass de recuperación implementado.
- Al generar los códigos de recuperación se pueden descargar como TXT o PDF, junto con la cuenta y la fecha. Ambos archivos se crean en el navegador con los códigos visibles en ese momento; no se añaden copias recuperables en el servidor ni en localStorage.

## Validación local

`npx playwright test --config playwright.security.config.ts` prueba los clics reales de los formularios de MFA y sesiones en escritorio y móvil. Usa Next.js real con un backend HTTP simulado que solo escucha en localhost y credenciales de prueba; no accede a cuentas ni datos de producción.

`npm test`, `npm run typecheck`, `npm run lint` y `npm run build` comprueban el código. `e2e/releases.spec.ts` cubre notas públicas, aviso y recarga voluntaria, iconos y rechazo de estado MFA falso. Las pruebas unitarias contrastan TOTP con RFC 6238 y comprueban cifrado, separación de tokens, vinculación de usuario y transmisión de la prueba a la base.

`backend/insforge/tests/kosmos-security.sql` se ejecuta **solo en una base PostgreSQL nueva y desechable**, como superusuario, con `psql -v ON_ERROR_STOP=1 -f backend/insforge/tests/kosmos-security.sql`. Crea roles y tablas sintéticas y aplica las dos migraciones para comprobar privilegios, aislamiento, caducidad, bloqueo, consumo único, revocación, RLS y acceso mediante funciones SECURITY DEFINER. No debe ejecutarse contra una base existente.
