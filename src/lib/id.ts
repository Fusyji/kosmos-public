/**
 * UUID v4. `crypto.randomUUID()` solo existe en contextos seguros (HTTPS/localhost): al abrir la app
 * por `http://<ip-de-la-red>` desde el móvil no está definido. `getRandomValues` sí funciona en ambos.
 */
export function uuidV4(bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(16))): string {
  const b = Uint8Array.from(bytes);
  b[6] = (b[6] & 0x0f) | 0x40; // versión 4
  b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const newId = (): string => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : uuidV4());
