"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { clearAllDrafts } from "@/lib/draft";
import { useActions, usePreview } from "@/modules/data/data-provider";

const WORD = "BORRAR";

/** Preferencias de este navegador. En la vista previa no se tocan: pueden ser las de una cuenta real. */
function clearLocalPreferences() {
  clearAllDrafts();
  try {
    for (const k of Object.keys(window.localStorage)) if (k.startsWith("kosmos:")) window.localStorage.removeItem(k);
  } catch { /* sin almacenamiento: nada que borrar */ }
}

export function ResetDataCard() {
  const { resetData } = useActions();
  const preview = usePreview();
  const demo = preview || process.env.NEXT_PUBLIC_APP_MODE === "demo";
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const title = demo ? "Restablecer datos de ejemplo" : "Borrar datos y restablecer";
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          {demo
            ? "Descarta tus cambios y vuelve a los datos ficticios iniciales."
            : "Empieza de cero: elimina cuentas, movimientos, categorías, presupuestos, inversiones, ingresos pendientes, gastos estimados y preferencias. Tu usuario y tu seguridad (contraseña, PIN) se conservan."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive" onClick={() => { setTyped(""); setOpen(true); }}>{title}</Button>
        <Dialog open={open} onOpenChange={(v) => { if (!busy) setOpen(v); }}>
          <DialogContent>
            <form
              className="grid gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (typed.trim() !== WORD || busy) return;
                setBusy(true);
                const error = await resetData();
                if (error) {
                  setBusy(false);
                  toast.error(error);
                  return;
                }
                if (preview) {
                  setBusy(false);
                  setOpen(false);
                  toast.success("Datos restablecidos");
                  return;
                }
                clearLocalPreferences();
                // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a propósito: recarga completa, sin estado anterior en memoria
                window.location.assign("/");
              }}
            >
              <DialogHeader>
                <DialogTitle>¿{title}?</DialogTitle>
                <DialogDescription>Esta acción no se puede deshacer. Si quieres conservar una copia, expórtala antes.</DialogDescription>
              </DialogHeader>
              <Field label={`Escribe ${WORD} para confirmar`} htmlFor="reset-confirm">
                <Input id="reset-confirm" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
                <Button type="submit" variant="destructive" disabled={busy || typed.trim() !== WORD}>{busy ? "Borrando…" : "Borrar"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
