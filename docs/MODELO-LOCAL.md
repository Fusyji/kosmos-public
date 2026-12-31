# Modelo del asistente local (R2 propio)

> **Histórico (nota del 28/12/2026):** ya no hay producción. El Worker de Cloudflare se borró y `kosmos.example.com` no
> sirve Kosmos; lo que aquí se describe como publicado o vigente dejó de estarlo. Hoy se usa en local: `npm run local` (README).

El asistente puede entender más preguntas con un clasificador por embeddings que corre en el dispositivo
(`src/modules/assistant/intent/`). Sus pesos (~135 MB: `onnx/model_quantized.onnx` 118 MB y `tokenizer.json` 17 MB)
no caben en Workers Assets (25 MiB por archivo), y la CSP (`src/lib/security-headers.ts`) solo permite `'self'`,
así que se sirven **desde nuestro propio origen** en `/modelos/*`, leyendo de un bucket R2.

## Cómo está montado

- `wrangler.jsonc`: binding `MODELOS` → bucket `kosmos-modelos`.
- `worker.ts`: toda petición a `/modelos/*` la atiende `serveModel` (`src/lib/serve-model.ts`) antes de OpenNext. Solo GET/HEAD,
  `Cache-Control: immutable`, `Content-Length` (para el porcentaje) y 404 si la clave no existe. Son pesos públicos: sin sesión.
- Clave en R2 = `<modelo>/<archivo>` (p. ej. `Xenova/multilingual-e5-small/onnx/model_quantized.onnx`).
- `local-intent.ts` apunta `transformers.js` a `${origin}/modelos/{model}/`. Los archivos son inmutables: **otra versión del
  modelo = otro nombre de modelo/ruta**, nunca sobrescribir.
- `local-intent.ts` pone `env.useWasmCache = false`: por defecto transformers.js carga el módulo de onnxruntime desde un `blob:` y la CSP (`script-src 'self'`) lo bloquea («Failed to fetch dynamically imported module: blob:»).
- Los vectores de los 101 ejemplos están **precalculados** en `src/modules/assistant/intent/train-vectors.json` (210 KB, carga bajo demanda
  al activar la IA). Se regeneran con `node scripts/build-train-vectors.mjs` al editar `train-examples.ts`, el modelo o el prefijo;
  `tests/intent.test.ts` falla si quedaron viejos y, aun así, el cargador los recalcula si no coinciden.
- El WASM de onnxruntime sale de `/ort/` (`scripts/prepare-ort.mjs`, variante CPU de 14 MB). `next.config.ts` impide que webpack
  copie a los assets el WASM «asyncify» (25,6 MiB) que no se usa: sin eso `wrangler deploy` falla con «Asset too large».

## Puesta en marcha (una vez)

**El bucket debe existir antes de desplegar `wrangler.jsonc` con el binding**, o el despliegue falla.

```bash
npx wrangler login                       # si hace falta
npx wrangler r2 bucket create kosmos-modelos
node scripts/upload-model.mjs            # baja los 4 archivos de Hugging Face y los sube a R2 (remoto)
```

Comprobar: `curl -sI https://<dominio>/modelos/Xenova/multilingual-e5-small/config.json` → 200 y `cache-control: immutable`.
El `.onnx` servido debe tener SHA-256 `f80102d3…c193` (el de Hugging Face, `x-linked-etag`).

Coste: R2 gratis hasta 10 GB almacenados y 10 M de lecturas al mes, sin cargo por salida de datos; cada descarga es una
sola vez por dispositivo (caché del navegador).

## Probar en local

`next dev` y `next start` **no** tienen `/modelos` (no hay Worker): ahí activar la IA muestra un error y el asistente sigue con
reglas. Para probar el camino real:

```bash
npm run preview                          # OpenNext + wrangler dev (R2 simulado en .wrangler/state)
node scripts/upload-model.mjs --local    # sube el modelo al R2 simulado
```

Verificado el 15/11/2026: el Worker sirvió los 4 archivos que pide transformers.js, el `.onnx` coincide en SHA-256 con Hugging
Face y `pipeline("feature-extraction")` devolvió el vector de 384 dimensiones. No se vio la pantalla del asistente sobre
`wrangler dev` (la app pidió sesión: la build de OpenNext no tomó `NEXT_PUBLIC_APP_MODE=demo`).

Verificado el 15/11/2026 en el navegador con la CSP nueva, sirviendo `/modelos/*` con un proxy local desde la caché del modelo: la IA se activa
(~10 s con el modelo en disco), «¿Qué es lo que más pago?» se entiende como «en qué categorías gastas más» y la consola no muestra errores de CSP.

## Chat generativo (WebLLM, 0.13.0)

**Experimental desde 0.17.2** (decisión del propietario, 29/11/2026): la pantalla lo etiqueta así porque la calidad de un modelo de 0,5B es modesta. Quitar la etiqueta exigiría evaluarlo antes.

«Chat con IA» en `/asistente` usa **WebLLM** (`@mlc-ai/web-llm` 0.2.88, WebGPU) con `Qwen2.5-0.5B-Instruct-q4f16_1-MLC`
(~290 MB: 8 trozos de pesos + tokenizador, y una librería WebGPU de 5,7 MB). Corre en un Web Worker
(`src/modules/assistant/chat/`): `model.ts` (prompt y mensajes, puro y con tests), `local-chat.ts` (carga, `streamChat`),
`use-local-chat.ts` (consentimiento en `localStorage` `kosmos.assistant-local-chat`, detección de WebGPU).

- **Orden en `ask()`:** reglas → clasificador (si está activo) elige una consulta de datos → si no es una consulta, conversa el chat.
  El chat **no recibe datos de la persona**: solo los últimos 3 turnos conversados con él (`chatHistory` excluye las respuestas de reglas y sus preguntas; antes de 0.16.2 sí las recibía). Activar el chat activa
  también el clasificador para que las preguntas sobre datos escritas de otra forma sigan llegando a las consultas.
- **Pesos en R2**, mismo origen que el clasificador: `mlc/Qwen2.5-0.5B-Instruct-q4f16_1-MLC/resolve/main/<archivo>` y
  `mlc/lib/v0_2_87/base/Qwen2-0.5B-Instruct-q4f16_1_cs1k-webgpu.wasm` (la ruta con `resolve/main` evita que WebLLM la reescriba).
  **Antes de fusionar/desplegar hay que subirlos** (si no, activar el chat falla con 404 y la app sigue como antes):

  ```bash
  node scripts/upload-chat-model.mjs            # baja de Hugging Face/GitHub y sube al R2 remoto (~290 MB, 16 archivos)
  node scripts/upload-chat-model.mjs --local    # al R2 simulado de `wrangler dev`
  node scripts/upload-chat-model.mjs --download-only DIR   # solo descargar (para probar con un proxy local de /modelos)
  ```
- **Worker de Cloudflare:** `next.config.ts` resuelve `@mlc-ai/web-llm` a un módulo vacío en el servidor; sin eso OpenNext lo mete en el
  Worker (+2,1 MB gzip → 4997 KiB, pasa el límite de 3072). Medido con `wrangler deploy --dry-run`: **2921,93 KiB** (quedan ~150 KiB).
- **Medido (17/11/2026, PC con RTX 5060, Chrome con los flags de `docs/MEMORIA-OPERATIVA.md`):** carga desde el proxy local en ~3 s,
  respuestas de 1–8 s, sin errores de consola con la CSP real. El teléfono (Mali) corría Qwen 0,5B a ~3 tok/s con WebLLM (15/11): una
  respuesta de 40 tokens tarda ~13 s; **no medido** con esta integración. Calidad: 0,5B habla español pero se equivoca en conceptos
  (p. ej. definió «fondo de emergencia» como una entidad financiera); por eso cada respuesta lleva el aviso «puede equivocarse».
- **Límites conocidos:** si el navegador expulsa la caché, el modelo se vuelve a descargar (290 MB) sin avisar al preguntar; no hay
  detección de memoria de GPU (el modelo pide ~945 MB con contexto 4096; se usa 2048); un modelo mayor (Qwen2.5 1,5B, ~870 MB) daría
  mejores respuestas pero ya se descartó por lento en el teléfono.

