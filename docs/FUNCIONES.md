# Funciones de Kosmos en detalle

[Volver al README](../README.md)

## Modos y persistencia

- **Real (predeterminado):** requiere sesión de Supabase; los datos financieros se leen y escriben mediante el BFF y PostgreSQL, con aislamiento por usuario.
- **Demo:** solo se habilita con `NEXT_PUBLIC_APP_MODE=demo` en el despliegue. Usa datos ficticios en `localStorage`, separados por identidad. No conecta con bancos.
- **Vista previa sin cuenta:** `/explorar` es pública y funciona en cualquier despliegue (no depende de `NEXT_PUBLIC_APP_MODE`). Usa los mismos datos ficticios, guardados solo en `sessionStorage` de la pestaña, y nunca llama a `/api/auth` ni `/api/finance`. Incluye Resumen, Movimientos, Cuentas y Estadísticas.
- El diseño mantiene temas claro/oscuro y no utiliza imágenes de fondo.
- Personalización por dispositivo (se guarda en `localStorage`, no en el servidor): paleta de color
  (Predeterminada, Azul, Rojo, Verde, Morado; cada una en claro y oscuro, con contraste verificado)
  y monedas extra del resumen (USD y ARS) en Configuración. El resumen muestra por defecto VES, USDT,
  BTC y la moneda principal.
- El asistente prepara gastos, ingresos y transferencias a partir de una frase («gasté 20 en comida»); nada se
  guarda sin confirmar el formulario, y no edita ni borra.
- El asistente admite dictado por voz (Web Speech API): el texto aparece en el campo y el usuario lo
  revisa antes de enviar. Puede usar el servicio de voz del navegador si no hay reconocimiento local.
- El asistente puede conversar con un modelo generativo local opcional y experimental («Chat con IA», WebLLM/WebGPU, Qwen2.5 0,5B, ~290 MB; no ve los datos del usuario; ver `docs/MODELO-LOCAL.md`) y entender más preguntas con IA local, opcional: un clasificador por embeddings (multilingual-e5-small,
  ~118 MB) corre en el dispositivo cuando las reglas no reconocen la pregunta; solo elige la consulta y el código calcula
  la respuesta. **En local ni el chat ni el clasificador cargan** (`/modelos/*` responde 404). Histórico (28/12/2026): los pesos se
  servían desde el R2 propio; ver [docs/MODELO-LOCAL.md](MODELO-LOCAL.md).

## Borrar datos y restablecer

Configuración → **Borrar datos y restablecer** (pide escribir `BORRAR`). En modo real elimina todos los datos financieros y preferencias del usuario con la RPC `reset_my_data` (migración `20261126000100_reset-my-data.sql`); conserva la cuenta, la contraseña, el PIN, las sesiones y los dispositivos. En demo restablece los datos de ejemplo. No se puede deshacer salvo restaurando un respaldo.

## Cripto y Bitcoin

- **BTC** está implementado como moneda de 8 decimales (1 BTC = 100.000.000 unidades menores). La migración `20261101000100_add-btc-currency.sql` estaba pendiente de aplicación en la antigua producción al 05/11/2026 (histórico).
- La sección **Cripto** (`/cripto`) cruza la suma de tus cuentas en BTC con el precio BTC/USDT de Binance (WebSocket público desde el navegador; si se corta, consulta REST cada 10 s) y muestra máx./mín./volumen de 24 h y un gráfico del precio por día, semana, mes y año. Es informativa: no cambia saldos ni se guarda nada.
- Detalle y límites en [docs/cripto-y-tutorial.md](cripto-y-tutorial.md).

## Tutorial guiado

Recorrido de 23 pasos que resalta cada función y navega entre pantallas. Se abre solo en
la primera visita y se repite desde **Configuración → Realizar tutorial**. Los pasos están
en `src/modules/onboarding/tour-steps.ts`; ver [docs/cripto-y-tutorial.md](cripto-y-tutorial.md).
