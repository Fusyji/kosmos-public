<div align="center">

# Kosmos

**Tus finanzas personales, en tu propio equipo: cuentas, movimientos, presupuestos e inversiones sin mezclar monedas.**

![licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue) ![estado: archivado](https://img.shields.io/badge/estado-archivado-lightgrey) ![Next.js: 16](https://img.shields.io/badge/Next.js-16-black) ![TypeScript: estricto](https://img.shields.io/badge/TypeScript-estricto-3178c6) ![uso: solo local](https://img.shields.io/badge/uso-solo_local-2f9e44)

[Qué hace](#qué-hace) · [Cómo funciona](#cómo-funciona) · [Ejecutar](#ejecutar) · [Pruebas](#pruebas) · [Licencia](#licencia)

</div>

> [!NOTE]
> **Proyecto archivado (28/12/2026)**, publicado con fines educativos y de portafolio. No hay producción ni mantenimiento, y se ofrece «tal cual», sin garantías. Se usa en local.

## Qué hace

- **Cuentas, movimientos y transferencias** en USD, VES, USDT, ARS y BTC; las monedas nunca se suman entre sí.
- **Presupuestos, gastos estimados e ingresos pendientes** de cobro.
- **Inversiones** con valoración manual (estimada) y **estadísticas** con gráficos.
- **Sección Cripto**: precio BTC/USDT de Binance frente a tus cuentas en BTC (necesita internet).
- **Asistente por reglas** que responde sobre tus datos y prepara movimientos; nada se guarda sin confirmar.
- **Exportación** a PDF y Excel, tema claro/oscuro, paletas y tutorial guiado de 23 pasos.
- **Vista previa sin cuenta** en `/explorar`, con datos ficticios.

Más detalle y límites en [docs/FUNCIONES.md](docs/FUNCIONES.md).

## Cómo funciona

### Arquitectura local

El navegador nunca habla con la base de datos: los datos financieros pasan por la API de Next.js, que consulta con el token del usuario para que PostgreSQL aplique el aislamiento por fila (RLS).

![Arquitectura local de Kosmos: navegador, Next.js, y Supabase mínimo en Docker](docs/diagramas/arquitectura.png)

### Guardar un movimiento

![Flujo al guardar un movimiento: formulario, validación, API, función SQL y recarga](docs/diagramas/flujo-movimiento.png)

### Cómo se calcula tu dinero

![Qué afecta cada tipo de movimiento: saldo disponible, resultado, portafolio y patrimonio](docs/diagramas/modelo-dinero.png)

<sub>Las fuentes editables de los diagramas (`.excalidraw`) están en [docs/diagramas](docs/diagramas/); ábrelas en Excalidraw.</sub>

## Ejecutar

### Kosmos en tu equipo, sin nube (recomendado)

La base de datos, el inicio de sesión y el correo corren en Docker; la app, con `next dev`.

**Requisitos:** Linux con Docker y Docker Compose v2, Node 22 o superior (con `npm`; Bun no hace falta) y 5 GB libres.
La primera vez necesita internet (imágenes Docker y dependencias).

```bash
git clone https://github.com/Fusyji/kosmos-public.git && cd kosmos-public
npm run local
```

Ese comando comprueba el equipo, levanta Postgres, Auth (GoTrue), PostgREST, Kong y un buzón de correo, aplica las
migraciones, escribe `.env.local`, instala dependencias si faltan y arranca la app. Empieza sin datos; repetirlo es seguro.

| Dirección | Qué es |
|---|---|
| `http://localhost:56420` | La app. Usa `localhost`, no `127.0.0.1` (guardar respondería 403). |
| `http://127.0.0.1:56424` | El buzón: **aquí llegan todos los códigos**. No conserva correos al reiniciarse. |
| `127.0.0.1:56421` | API local (Auth y datos). |

**Primer usuario:** abre `http://localhost:56420/registro`, regístrate con cualquier correo (no se envía nada fuera) y copia el
código del buzón. Cada inicio de sesión pide después otro código, que llega al mismo buzón (salvo en un dispositivo de confianza).
Alternativa por terminal: `npm run local:user -- tu@correo.com` (pide la contraseña sin mostrarla).
Una cuenta nueva empieza **sin categorías**: créalas en Configuración antes de registrar el primer ingreso o gasto.
Para ver la app con datos de ejemplo y sin cuenta: `http://localhost:56420/explorar`.

**Parar:** `Ctrl+C` detiene la app; `npm run local:down` detiene los contenedores. **Los datos se conservan.**
Otras órdenes: `npm run local:status` y `npm run local:up` (solo los servicios, sin la app).

**Dónde quedan los datos:** en el volumen Docker `kosmos-local-db`; ningún script lo borra. Las claves generadas están en
`~/.config/kosmos-local/stack.env`: **guarda una copia**, sin ellas no se abre lo cifrado (p. ej. el segundo factor).
No uses `docker volume prune --all` con los contenedores borrados: se llevaría la base. No hay respaldo automático.

<details>
<summary><b>Otros puertos, límites sin nube y solución de problemas</b></summary>

**Otros puertos:** `KOSMOS_LOCAL_PORT_BASE=56500 npm run local` (app = base, API = base+1, buzón = base+4). Con
`KOSMOS_LOCAL_PROJECT=kosmos-local-otro` se crea una instalación aparte, con su propio volumen y claves. Usa las mismas
variables en `local:down` y `local:status`.

**Qué no funciona sin nube o sin internet:**

- No sale correo real: todo va al buzón local.
- La referencia USD/VES no se actualiza (ni con internet: la cargaba un cron que aquí no existe) y la app no permite cargarla a
  mano. En una transferencia USD↔VES sí puedes escribir una «Tasa manual» para esa operación.
- El dictado por voz depende del navegador y puede necesitar internet.
- El precio y la gráfica de BTC (Binance) necesitan internet; las fuentes de Google también (sin él se usan las del sistema).
- El clasificador local del asistente y el «Chat con IA» no cargan (sus pesos se servían desde Cloudflare R2). El asistente
  por reglas sí funciona.
- No hay respaldo nocturno ni dominio público contra esta instalación; solo se entra desde este equipo.

**Si algo falla:** `docker compose -p kosmos-local logs`. Un puerto ocupado se indica por número. Los logs pueden incluir
correos y direcciones: revísalos antes de pegarlos en un reporte.

**Limitación conocida:** la API local de Auth (`127.0.0.1:56421`, puerto base+1) responde con CORS abierto y sin `apikey`; no
abras sitios no confiables en el mismo navegador mientras la pila local esté en marcha con datos reales.

**No uses `npm run dev` con la base local:** escucha en `0.0.0.0` (visible en tu red). Usa siempre `npm run local`.

</details>

<details>
<summary><b>Solo la app, contra un Supabase ya configurado</b></summary>

`npm run dev` escucha en todas las interfaces (`0.0.0.0`); no lo uses con la base local.

```bash
bun install --frozen-lockfile   # sin Bun local: npx bun@1.4.4 install --frozen-lockfile
npm run dev                     # http://localhost:3000
```

`npm run <script>` ejecuta los scripts. Para regenerar el lockfile: `npx bun@1.4.4 install --lockfile-only`.

`predev` y `prebuild` generan `public/ocr/` desde las dependencias instaladas; esa carpeta se ignora en Git y debe existir antes de ejecutar `next dev` directamente.

</details>

## Datos: sin ORM, migraciones y dónde quedan

<details>
<summary>Dónde viven tus datos y cómo respaldarlos</summary>

- **No hay ORM.** La app accede con `@supabase/supabase-js` (y algunas llamadas HTTP directas a la misma API).
- **El esquema** son las migraciones SQL versionadas de `backend/supabase/migrations/`.
- **Los datos** viven en el volumen Docker `kosmos-local-db` de cada equipo, **nunca en el repositorio**.
  - Ver el volumen (no modifica nada): `docker volume inspect kosmos-local-db`.
  - Respaldar la base sin borrar nada, con los servicios arriba (`npm run local` o `npm run local:up`):

    ```bash
    (umask 077; docker exec kosmos-local-db-1 pg_dump -h 127.0.0.1 -U supabase_admin -d postgres -Fc > ~/kosmos-respaldo.dump)
    ```

  - Guarda junto a él `~/.config/kosmos-local/stack.env` (claves). Los dos archivos son privados: no los subas al repositorio.
    No hay script de restauración.

</details>

## Stack

| Capa | Tecnología |
|---|---|
| Interfaz | Next.js (App Router), React, TypeScript estricto, Tailwind CSS 4, shadcn/ui (Base UI), Lucide, Recharts |
| Formularios y validación | React Hook Form, Zod |
| Datos | Supabase (GoTrue, PostgREST, Kong) y PostgreSQL 17 en Docker; `@supabase/supabase-js` |
| Pruebas | Vitest, Playwright |

## Estructura

```
src/
  app/            rutas y API (/api/finance/*)
  components/     UI compartida y ui/ (shadcn)
  modules/        funcionalidades: dashboard, transactions, accounts, investments, budgets…
  domain/         tipos, dinero en enteros, cálculos y reglas, sin React
  validation/     esquemas Zod
  repositories/   contrato FinanceRepository: BFF real y localStorage (demo)
  lib/            sesión, seguridad, exportación, tasas
  demo/           datos ficticios
backend/supabase/ migraciones SQL, pila local, scripts y pruebas
tests/  e2e/  e2e-security/
docs/             guías y diagramas
```

**Reglas del dominio:**

- Importes en **unidades menores enteras** (centavos); el texto se parsea sin floating point.
- Una transferencia es **un único registro** (origen → destino): mueve saldo sin ser ingreso ni gasto.
- Una compra de inversión baja el saldo pero **no es gasto**; una venta lo sube pero **no es ingreso**. Coste medio, resultado realizado / no realizado (o «No disponible» si faltan cantidades).
- Cantidades de activos en unidades atómicas de 10⁻⁸ (no son dinero); el valor de una posición = última valoración manual (valor absoluto) + los movimientos que esa valoración no incluye; un movimiento retroactivo no suma dinero nuevo.
- **Saldo disponible** = cuentas · **Resultado** = ingresos − gastos · **Patrimonio** = cuentas + portafolio estimado.
- Las monedas (USD, VES, USDT, ARS, BTC) **nunca se suman entre sí** y no hay tasas de conversión inventadas.
- Valoraciones de inversiones: manuales, etiquetadas como *estimadas*.
- La UI usa `FinanceRepository`: el BFF real y el repositorio demo comparten el mismo contrato.

## Pruebas

```bash
npm run typecheck && npm run lint
npm test                          # unitarias (Vitest)
npx playwright install chromium   # una sola vez
npm run test:e2e                  # E2E (Playwright): compila y usa datos demo en :3210
npm run test:all                  # todo lo anterior
npm run test:backend              # integración contra Postgres y PostgREST desechables (Docker)
```

Si `typecheck` falla con `Cannot find name 'LayoutProps'`, ejecuta antes `npx next typegen`. Los E2E usan un contexto limpio por prueba, reloj fijo y fallan ante errores de consola o peticiones fuera de localhost.

## Más documentación

[Funciones](docs/FUNCIONES.md) · [Cripto y tutorial](docs/cripto-y-tutorial.md) · [Modelo local opcional](docs/MODELO-LOCAL.md) · [Versiones y seguridad](docs/seguridad-versiones.md) · [Histórico](docs/HISTORICO.md)

## Licencia

[MIT](LICENSE).
