/**
 * Estado del tutorial de bienvenida.
 *
 * Preferencia LOCAL al navegador (no es un dato financiero ni credencial):
 * - Clave aislada por modo y usuario: `finanzas-tutorial-v1:demo`,
 *   `finanzas-tutorial-v1:u:<id>` o `finanzas-tutorial-v1:anon`.
 * - Valores: "visto" | "omitido". Ausencia = pendiente.
 * - El aislamiento definitivo de preferencias personales llegara con el
 *   backend cuando corresponda; hoy no se crea ninguna tabla para esto.
 */

export const TUTORIAL_KEY = "finanzas-tutorial-v1";
export const TUTORIAL_OPEN_EVENT = "finanzas:open-tutorial";

export type TutorialStatus = "visto" | "omitido";

function safeId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64) || "anon";
}

export function resolveTutorialKey(userId: string | null | undefined, isDemo: boolean): string {
  if (isDemo) return `${TUTORIAL_KEY}:demo`;
  if (!userId) return `${TUTORIAL_KEY}:anon`;
  return `${TUTORIAL_KEY}:u:${safeId(userId)}`;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readTutorialStatus(
  storage: Store,
  userId: string | null | undefined,
  isDemo: boolean
): TutorialStatus | null {
  const v = storage.getItem(resolveTutorialKey(userId, isDemo));
  return v === "visto" || v === "omitido" ? v : null;
}

export function writeTutorialStatus(
  storage: Store,
  userId: string | null | undefined,
  isDemo: boolean,
  status: TutorialStatus
): void {
  storage.setItem(resolveTutorialKey(userId, isDemo), status);
}

export function requestOpenTutorial(): void {
  window.dispatchEvent(new CustomEvent(TUTORIAL_OPEN_EVENT));
}
