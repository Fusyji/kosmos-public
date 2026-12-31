/**
 * Borradores de formularios en sessionStorage: sobreviven a que el sistema descarte la pestaña en
 * segundo plano, a un bloqueo por PIN o a una recarga, y se borran al cerrar la pestaña o la sesión.
 * Todo es best-effort: si el almacenamiento falla, el formulario funciona igual sin borrador.
 */
const PREFIX = "kosmos:draft:";

export function readDraft<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, value: unknown) {
  try {
    window.sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch { /* sin almacenamiento: no hay borrador */ }
}

export function clearDraft(key: string) {
  try {
    window.sessionStorage.removeItem(PREFIX + key);
  } catch { /* nada que borrar */ }
}

/** Al cerrar sesión: que el siguiente usuario de este navegador no herede borradores. */
export function clearAllDrafts() {
  try {
    for (const k of Object.keys(window.sessionStorage)) if (k.startsWith(PREFIX)) window.sessionStorage.removeItem(k);
  } catch { /* nada que borrar */ }
}
