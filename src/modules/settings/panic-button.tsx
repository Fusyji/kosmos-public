"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clearAllDrafts } from "@/lib/draft";
import { logoutAction } from "@/modules/auth/auth-actions";
import { useActions, usePreview } from "@/modules/data/data-provider";

const HOLD_MS = 2000;

/** Borra todo y cierra sesión con un solo gesto: mantener pulsado 2 s (evita toques accidentales sin obligar a escribir). */
export function PanicButton() {
  const { resetData } = useActions();
  const preview = usePreview();
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [, startTransition] = useTransition();
  const timer = useRef<number | null>(null);
  const start = useRef(0);

  const stop = () => {
    if (timer.current !== null) cancelAnimationFrame(timer.current);
    timer.current = null;
    setProgress(0);
  };
  useEffect(() => stop, []);

  const fire = async () => {
    setBusy(true);
    const error = await resetData();
    if (error) {
      setBusy(false);
      toast.error(error);
      return;
    }
    if (preview) {
      setBusy(false);
      toast.success("Datos restablecidos");
      return;
    }
    clearAllDrafts();
    try {
      for (const k of Object.keys(window.localStorage)) if (k.startsWith("kosmos:")) window.localStorage.removeItem(k);
      window.sessionStorage.clear();
    } catch { /* sin almacenamiento: nada que borrar */ }
    // En modo demo no hay sesión que cerrar: se recarga con los datos de ejemplo iniciales.
    if (process.env.NEXT_PUBLIC_APP_MODE === "demo") {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a propósito: recarga completa, sin estado anterior en memoria
      window.location.assign("/");
      return;
    }
    startTransition(async () => { await logoutAction(); });
  };

  const tick = (now: number) => {
    if (!start.current) start.current = now;
    const p = Math.min(1, (now - start.current) / HOLD_MS);
    setProgress(p);
    if (p < 1) { timer.current = requestAnimationFrame(tick); return; }
    timer.current = null;
    void fire();
  };
  const begin = () => {
    if (busy || timer.current !== null) return;
    start.current = 0;
    timer.current = requestAnimationFrame(tick);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Botón de pánico</CardTitle>
        <CardDescription>
          Mantén pulsado 2 segundos para borrar todos tus datos y cerrar la sesión al instante. No se puede deshacer; exporta antes una copia si la quieres.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          className="relative overflow-hidden select-none touch-none"
          onPointerDown={begin}
          onPointerUp={stop}
          onPointerLeave={stop}
          onPointerCancel={stop}
          onKeyDown={(e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); begin(); } }}
          onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") stop(); }}
          onBlur={stop}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span aria-hidden className="absolute inset-y-0 left-0 bg-black/30" style={{ width: `${progress * 100}%` }} />
          <span className="relative">{busy ? "Borrando…" : progress > 0 ? "Sigue mantenido…" : "Mantén pulsado para borrar todo"}</span>
        </Button>
      </CardContent>
    </Card>
  );
}
