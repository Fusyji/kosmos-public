"use client";

import { Lightbulb, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { suggestions } from "@/domain/suggestions";
import { todayISO } from "@/domain/dates";
import { useData } from "@/modules/data/data-provider";

// Descartes de este dispositivo (como las monedas extra del resumen: no hay columna ni migración).
const KEY = "kosmos:suggestions-dismissed";
const EVENT = "kosmos:suggestions";
const MAX_SHOWN = 3;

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
const parse = (raw: string): string[] => {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

export function SuggestionsCard() {
  const data = useData();
  const raw = useSyncExternalStore(subscribe, read, () => "");
  const dismissed = useMemo(() => parse(raw), [raw]);
  const shown = useMemo(() => suggestions(data, todayISO()).filter((s) => !dismissed.includes(s.id)).slice(0, MAX_SHOWN), [data, dismissed]);
  const dismiss = useCallback((id: string) => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify([...dismissed, id].slice(-50)));
    } catch {
      /* sin almacenamiento: reaparece al recargar */
    }
    window.dispatchEvent(new Event(EVENT));
  }, [dismissed]);

  if (!shown.length) return null;
  return (
    <Card className="mt-6" aria-label="Sugerencias">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Lightbulb className="size-5" aria-hidden />Sugerencias</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-1">
          {shown.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <p className="min-w-0 flex-1 text-sm">{s.text}</p>
              <Link href={s.href} className={buttonVariants({ variant: "outline", size: "sm" })}>{s.cta}</Link>
              <Button variant="ghost" size="icon-sm" aria-label={`Descartar: ${s.text}`} onClick={() => dismiss(s.id)}><X /></Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
