/**
 * Cabeceras de seguridad de todas las respuestas. Fuente única: next.config.ts las aplica a las
 * páginas y public/_headers a los estáticos de Workers Assets (el test comprueba que coinciden).
 *
 * CSP: 'unsafe-inline' en script/style porque Next inyecta scripts en línea para hidratar; una CSP
 * con nonce exige render dinámico en todo (ver node_modules/next/dist/docs/.../content-security-policy.md).
 * 'wasm-unsafe-eval' lo piden el OCR (tesseract) y la IA local (onnxruntime). connect-src incluye
 * solo Binance (precio de BTC en el navegador); el resto del tráfico va a este mismo origen.
 */
export const CSP = [
  "default-src 'self'",
  // 'unsafe-eval' solo en desarrollo: React lo usa para reconstruir pilas de error (no en producción).
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://data-api.binance.vision wss://data-stream.binance.vision",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

export const SECURITY_HEADERS: { key: string; value: string }[] = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // microphone=(self): el asistente por voz; el resto de capacidades sensibles, apagadas.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()" },
];
