# Cripto (BTC) y tutorial guiado

> **Histórico (nota del 28/12/2026):** ya no hay producción. El Worker de Cloudflare se borró y `kosmos.example.com` no
> sirve Kosmos; lo que aquí se describe como publicado o vigente dejó de estarlo. Hoy se usa en local: `npm run local` (README).

Fecha: 01/11/2026 · Estado a esa fecha (histórico): en producción (`main`).

## Bitcoin como moneda

| Aspecto | Decisión |
| --- | --- |
| Código / decimales | `BTC`, 8 (`CURRENCY_DECIMALS` en `src/domain/money.ts`); 1 BTC = 10⁸ unidades menores |
| Tope por importe | `MAX_MINOR` = 10¹² unidades menores = 10.000 BTC |
| Base de datos | Migración aditiva `backend/insforge/migrations/20261101000100_add-btc-currency.sql`: amplía los 4 checks de moneda (`accounts`, `investments`, `budgets`, `user_settings`). **Aplicada en producción el 01/11/2026.** |
| Gráficos | `formatCompact(minor, currency)` usa los decimales de cada moneda (antes dividía siempre por 100) |

Sigue valiendo la regla: las monedas **no se suman entre sí**. No hay tasas FX inventadas.

## Sección Cripto (`/cripto`)

- `src/modules/crypto/use-btc-price.ts`: WebSocket `wss://data-stream.binance.vision/ws/btcusdt@miniTicker`; al cortarse, REST `data-api.binance.vision/api/v3/ticker/24hr` cada 10 s y reintento del WebSocket cada 5 s. Estados: conectando, en vivo, actualizando cada 10 s, sin conexión.
- Equivalencia: `positionValue(satoshis, precioEnCentavosUSDT)` — los satoshis comparten escala con la cantidad atómica (10⁻⁸), así que el valor es cantidad × precio con un único redondeo (mitad hacia fuera de cero).
- El precio llega **directo al navegador**: no pasa por el servidor ni se guarda. Si Binance estuviera bloqueado en la red del usuario, se muestra «Sin conexión con el mercado».
- Solo es informativo; no modifica saldos ni crea movimientos.
- **Gráfico del precio**: `use-btc-history.ts` pide velas a `data-api.binance.vision/api/v3/klines` y las refresca cada minuto. Rangos (`btc-history.ts`): Día = 5 min × 288, Semana = 1 h × 168, Mes = 4 h × 180, Año = 1 d × 365. `rangeStats` calcula máximo, mínimo y variación (la variación solo es de presentación).
- **«Ver valor de mis BTC»**: valora tu saldo **actual** en BTC a cada precio histórico. No reconstruye tus compras pasadas (la app no guarda el precio de compra); el valor sí respeta «ocultar importes», el precio de mercado no.
- Máx./mín./volumen de 24 h salen del mismo WebSocket (`h`, `l`, `v`); si no se pueden leer, no invalidan el precio.
- Pruebas: `tests/money.test.ts` (BTC), `tests/crypto-history.test.ts` (velas y estadísticas), `e2e/cripto.spec.ts`. **Toda la suite e2e simula Binance** (`e2e/fixtures.ts`): es el único tercero permitido y ningún test depende de la red.

## Tutorial guiado

- Pasos: `src/modules/onboarding/tour-steps.ts` (`title`, `text`, `href`, `target` opcional). `target` es el valor de un atributo `data-tour` de la interfaz; sin objetivo, o si no aparece en 3 s (p. ej. lista vacía), el paso se muestra centrado.
- Componente: `src/modules/onboarding/onboarding-tour.tsx` (foco con `box-shadow`, tarjeta posicionada arriba/abajo, navegación con `router.push`, Escape omite, flechas navegan).
- «/» y el resto de pantallas tienen layouts distintos y el menú se remonta al cambiar entre ellas: el paso en curso se guarda en `sessionStorage` (`finanzas-tutorial-paso`) y se reanuda.
- Estado «visto/omitido» por usuario en `localStorage` (`onboarding-storage.ts`). Reabrir: Configuración → **Realizar tutorial**.
- **Al añadir una función visible**, añade su `data-tour` y un paso; `tests/onboarding.test.ts` falla si un paso apunta a un `data-tour` que ya no existe.
- Pruebas: `e2e/tour.spec.ts`, `tests/onboarding.test.ts`.

## Corrección: editar cuentas, categorías, inversiones y presupuestos (01/11/2026)

El `GRANT UPDATE` de `authenticated` no cubre `id` (ni `category_id`/`currency` en presupuestos) y PostgREST incluye todas las claves del cuerpo en el `SET`: cada edición devolvía 403 y la app mostraba «El servicio no está disponible». Ahora los `PATCH` envían el cuerpo sin `id` (`withoutId`) y los presupuestos solo `limit`; en la interfaz, al editar un presupuesto la categoría y la moneda están bloqueadas (para cambiarlas se crea otro).

## Ideas futuras (no implementadas)

- Calculadora BTC ↔ USDT/USD.
- Otras criptomonedas (ETH, SOL…), que exigirían una moneda más por cada una.
- Alertas de precio (requieren backend y notificaciones).
- Ganancia/pérdida real: exige guardar el precio de compra de cada operación.
- Índice de miedo y codicia / dominancia (APIs de terceros adicionales).

## Pendiente

- Primer uso real con una cuenta en BTC en producción.
- Binance depende de la red del usuario; si hiciera falta, un proxy en el Worker (sin WebSocket) sería la alternativa.
