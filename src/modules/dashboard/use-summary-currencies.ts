"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { parseExtras } from "@/domain/summary-currencies";
import type { Currency } from "@/domain/types";

// Preferencia de este dispositivo (no se sincroniza con el servidor: haría falta una columna y una migración).
const KEY = "kosmos:summary-extra-currencies";
const EVENT = "kosmos:summary-currencies";

const read = () => {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};

/** Monedas opcionales (USD, ARS) activadas por el usuario para el resumen. */
export function useSummaryExtras() {
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const extras = useMemo(() => parseExtras(raw), [raw]);
  const setExtras = useCallback((next: Currency[]) => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* sin almacenamiento: el cambio no persiste */
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { extras, setExtras };
}
