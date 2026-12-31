"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CURRENT_VERSION } from "@/lib/releases";
import { Button } from "@/components/ui/button";

export function UpdateNotice() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let last = 0;
    async function check() {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - last < 30_000) return; // «focus» y «visibilitychange» llegan juntos al volver a la app
      last = Date.now();
      try {
        const response = await fetch("/api/version", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (typeof data.version === "string" && data.version !== CURRENT_VERSION) setVersion(data.version);
      } catch { /* Una caída de red no debe interrumpir el trabajo. */ }
    }
    void check();
    const interval = window.setInterval(check, 5 * 60_000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  if (!version) return null;
  return (
    <aside role="status" className="border-b bg-secondary px-4 py-3 text-sm">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3">
        <p>Hay una actualización de Kosmos disponible. Guarda tus cambios antes de actualizar.</p>
        <div className="flex items-center gap-3">
          <Link href="/releases" target="_blank" rel="noopener noreferrer" className="underline">Notas de versión</Link>
          <Button size="sm" onClick={() => window.location.reload()}>Actualizar</Button>
        </div>
      </div>
    </aside>
  );
}
