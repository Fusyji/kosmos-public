"use client";

import { useCallback, useSyncExternalStore } from "react";
import { PALETTE_KEY, parsePalette, type PaletteId } from "@/domain/palettes";

// Preferencia de este dispositivo. El atributo lo pone antes de pintar el script de layout.tsx.
const EVENT = "kosmos:palette";
const read = () => {
  try {
    return window.localStorage.getItem(PALETTE_KEY);
  } catch {
    return null;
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

export function usePalette() {
  const palette = parsePalette(useSyncExternalStore(subscribe, read, () => null));
  const setPalette = useCallback((id: PaletteId) => {
    if (id === "default") document.documentElement.removeAttribute("data-palette");
    else document.documentElement.setAttribute("data-palette", id);
    try {
      window.localStorage.setItem(PALETTE_KEY, id);
    } catch {
      /* sin almacenamiento: vale para esta visita */
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { palette, setPalette };
}
