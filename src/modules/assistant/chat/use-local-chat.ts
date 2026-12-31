"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { chatSupported, loadChat, streamChat, unloadChat } from "./local-chat";
import type { ChatMessage } from "./model";

// Preferencia de este dispositivo (no es un dato financiero): el usuario aceptó descargar el modelo de chat.
const KEY = "kosmos.assistant-local-chat";
const EVENT = "kosmos:assistant-local-chat";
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

export function useLocalChat() {
  const enabled = useSyncExternalStore(subscribe, read, () => false);
  // undefined = comprobando; false = este dispositivo no tiene WebGPU
  const [supported, setSupported] = useState<boolean>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void chatSupported().then((ok) => alive && setSupported(ok));
    return () => {
      alive = false;
    };
  }, []);

  const enable = useCallback(async (): Promise<boolean> => {
    setBusy(true);
    setStatus("Descargando modelo de chat…");
    try {
      await loadChat((p) => setStatus(`Descargando modelo de chat… ${p} %`));
      write(true);
      setStatus("");
      setBusy(false);
      return true;
    } catch (e) {
      write(false);
      setStatus(`No se pudo activar el chat: ${e instanceof Error ? e.message : "revisa tu conexión"}`);
      setBusy(false);
      return false;
    }
  }, []);

  const disable = useCallback(() => {
    unloadChat();
    write(false);
    setStatus("");
  }, []);

  /** Respuesta generada; `onText` recibe el texto acumulado. Lanza si el modelo falla (el asistente cae a su texto por reglas). */
  const generate = useCallback((messages: ChatMessage[], onText: (acc: string) => void, signal?: AbortSignal) => streamChat(messages, onText, signal), []);

  return { enabled: enabled && supported !== false, supported, status, busy, enable, disable, generate };
}
