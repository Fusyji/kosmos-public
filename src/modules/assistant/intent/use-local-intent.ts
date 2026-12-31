"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { loadIntent } from "./local-intent";
import type { Tool } from "./tools";

// Preferencia de este dispositivo (no es un dato financiero): el usuario aceptó descargar el modelo.
const KEY = "kosmos.assistant-local-ai";
const EVENT = "kosmos:assistant-local-ai";
const read = () => {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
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
const write = (on: boolean) => {
  try {
    if (on) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento: vale para esta visita */
  }
  window.dispatchEvent(new Event(EVENT));
};

export function useLocalIntent() {
  const enabled = useSyncExternalStore(subscribe, read, () => false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const progress = (p: number) => setStatus(`Descargando modelo… ${p} %`);

  // Descarga (la primera vez) y prepara el modelo; si falla, se desactiva y avisa.
  const enable = useCallback(async () => {
    setBusy(true);
    setStatus("Descargando modelo…");
    try {
      await loadIntent(progress);
      write(true);
      setStatus("");
    } catch (e) {
      write(false);
      setStatus(`No se pudo descargar el modelo: ${e instanceof Error ? e.message : "revisa tu conexión"}`);
    }
    setBusy(false);
  }, []);

  const disable = useCallback(() => {
    write(false);
    setStatus("");
  }, []);

  // Etiqueta de la herramienta, o null si no se pudo clasificar (el asistente sigue con su respuesta por reglas).
  const classify = useCallback(async (question: string): Promise<Tool | null> => {
    setBusy(true);
    setStatus("Entendiendo la pregunta…");
    try {
      return (await (await loadIntent(progress))(question)).label;
    } catch {
      return null;
    } finally {
      setBusy(false);
      setStatus("");
    }
  }, []);

  return { enabled, busy, status, enable, disable, classify };
}
