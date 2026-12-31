# Histórico

[Volver al README](../README.md)

> Describe el despliegue que se borró el 28/12/2026. Nada de esto está activo. Esta copia pública no incluye `.github/`, `docs/MEMORIA-OPERATIVA.md`, `KOSMOS_PROYECTO.md` ni los informes por fase que algunos textos antiguos citan.

## Referencia USD/VES

> **Histórico (28/12/2026):** el cron diario y la activación descritos aquí pertenecían al despliegue borrado. En local no hay
> cron.

La referencia se muestra en Resumen y Configuración. Es informativa: no convierte
los saldos ni mezcla USD, VES, USDT, ARS y BTC. Las inversiones siguen siendo estimaciones manuales.

La ejecución diaria de `/api/finance/fx/sync` a las 23:00 UTC (19:00 en Caracas) la
declara el Cron Trigger de `wrangler.jsonc` (Cloudflare Workers). El servidor exige `CRON_SECRET`, `FX_SYNC_EMAIL` y
`FX_SYNC_PASSWORD`; la identidad técnica debe estar autorizada en `fx_sync_identity`.
La clave administrativa no se utiliza en el cron y nunca debe publicarse.

El sincronizador valida fecha, igualdad exacta entre proveedores, variación de tasa
e integridad del histórico. No sobrescribe tasas ni acepta cotizaciones fuera de
la ventana `[hoy, hoy + 3 días]`; durante sábado y domingo admite también
la fecha valor del viernes en Caracas. Desde el lunes vuelve a exigir fecha
valor del día o futura. No se infieren feriados. Que el cron esté declarado no demuestra
que las variables estén configuradas ni que esté insertando registros.

Activación comprobada el **25/10/2026, hora de Caracas**: el propietario corrigió
las credenciales de Production y autorizó la cuenta encargada en
`fx_sync_identity`. Dos ejecuciones del cron, a las 20:48:18 y 20:48:45,
respondieron HTTP 200. La primera insertó **886,2271 VES por USD**, con fecha
valor **23/10/2026**, fuente `bcv.today` y método `automatico-tercero`.
La segunda conservó un único registro para esa fecha; la referencia manual
del 13/10/2026 permaneció intacta. El propietario confirmó la tasa en la aplicación.
No se concedió administración general a la cuenta ni se modificaron las políticas
de datos personales. HTTP 200 por sí solo no acredita inserción: comprobar también
el resultado funcional y `fx_rates`.

La conexión predeterminada al BCV falló durante la comprobación por la ausencia
de un certificado intermedio en la cadena del sitio. No se desactivó TLS.
El proveedor directo sigue siendo un stub y no está integrado en el cron;
la procedencia operativa es de intermediarios, no verificación directa del BCV.

## Despliegue en Cloudflare

[Variables de entorno](VARIABLES-ENTORNO.md). Cloudflare instalaba con Bun 1.4.4 (`BUN_VERSION`).

## Seguridad de dependencias (al 27/12/2026)

Next.js 16.4.6; Zod 4.6.7. `bun audit` mostraba 4 avisos (1 alto, 3 moderados), todos de herramientas de desarrollo o build. El lockfile único es `bun.lock` (incluye las dependencias del escáner OCR); sin `package-lock.json`, `npm audit` no funciona: usa `bun audit`.
