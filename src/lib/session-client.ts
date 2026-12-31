/**
 * Una sola petición a `/api/auth/session` por ráfaga: al abrir, la cabecera (AppShell) y el proveedor de datos
 * la piden a la vez, y cada una cuesta idas y vueltas al backend. Se comparte la petición en curso y su resultado
 * durante unos segundos; pasado ese plazo (volver de segundo plano, comprobación periódica) se consulta de nuevo.
 */
export type SessionResult = { ok: boolean; data: { user?: { id: string; email: string } | null; locked?: boolean; pinEnabled?: boolean; pinRemainingMs?: number | null } | null };

const SHARE_MS = 3000;
let current: { at: number; promise: Promise<SessionResult> } | null = null;

export function fetchSession(): Promise<SessionResult> {
  if (current && Date.now() - current.at < SHARE_MS) return current.promise;
  const promise = fetch("/api/auth/session", { cache: "no-store" }).then(async (res) => ({ ok: res.ok, data: res.ok ? await res.json().catch(() => null) : null }));
  const entry = { at: Date.now(), promise };
  current = entry;
  promise.catch(() => { if (current === entry) current = null; }); // un fallo de red no se comparte
  return promise;
}

/** Para pruebas. */
export function resetSessionShare() {
  current = null;
}
