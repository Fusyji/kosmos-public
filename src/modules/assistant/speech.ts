"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// lib.dom de TypeScript no trae la API de reconocimiento de voz: solo lo que se usa.
type Alt = { transcript: string };
type Result = { length: number; [i: number]: Alt };
type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((e: { results: { length: number; [i: number]: Result } }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type RecCtor = new () => Rec;
const ctor = (): RecCtor | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** Texto base (lo ya escrito) + lo reconocido hasta ahora, definitivo y provisional, en un solo texto. */
export function joinTranscript(base: string, heard: string[]) {
  return [base.trim(), ...heard.map((h) => h.trim())].filter(Boolean).join(" ");
}

const ERRORS: Record<string, string> = {
  "not-allowed": "No hay permiso para usar el micrófono. Actívalo en los permisos del sitio.",
  "service-not-allowed": "El navegador no permite el reconocimiento de voz aquí.",
  "audio-capture": "No se detectó ningún micrófono.",
  network: "El reconocimiento de voz necesita conexión a internet.",
  "language-not-supported": "El navegador no admite el reconocimiento de voz en español.",
};

/**
 * Dictado: `onText` recibe el texto completo (lo que ya había + lo reconocido) a medida que se habla.
 * No envía nada: el usuario revisa el texto y decide enviarlo.
 */
export function useSpeechInput(onText: (text: string) => void, lang = "es-VE") {
  const supported = useSyncExternalStore(() => () => {}, () => !!ctor(), () => false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState("");
  const rec = useRef<Rec | null>(null);

  const stop = useCallback(() => rec.current?.stop(), []);
  useEffect(() => () => rec.current?.abort(), []);

  const start = useCallback(
    (base: string) => {
      const Ctor = ctor();
      if (!Ctor || rec.current) return;
      function run(local: boolean) {
        const r = new Ctor!();
        r.lang = lang;
        r.continuous = true;
        r.interimResults = true;
        // Si el navegador lo permite, reconoce en el dispositivo (el audio no sale del teléfono).
        r.processLocally = local;
        r.onresult = (e) => {
          const heard = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript);
          onText(joinTranscript(base, heard));
        };
        r.onerror = (e) => {
          // Sin paquete de idioma en el dispositivo: se reintenta con el servicio del navegador (puede usar la red).
          if (e.error === "language-not-supported" && local) {
            rec.current = null;
            run(false);
            return;
          }
          setError(e.error === "aborted" || e.error === "no-speech" ? "" : (ERRORS[e.error] ?? "No se pudo reconocer la voz. Inténtalo de nuevo."));
        };
        r.onend = () => {
          if (rec.current !== r) return; // sustituido por el reintento
          rec.current = null;
          setListening(false);
        };
        setError("");
        rec.current = r;
        try {
          r.start();
          setListening(true);
        } catch {
          rec.current = null;
          setError("No se pudo iniciar el micrófono.");
        }
      }
      run(true);
    },
    [lang, onText],
  );

  return { supported, listening, error, start, stop };
}
