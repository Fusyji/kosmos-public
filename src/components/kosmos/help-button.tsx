"use client";

import { CircleHelp } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Botón circular «?»: abre una hoja con 2–3 frases de ayuda de la pantalla. */
export function HelpButton({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="icon" className="bg-card" aria-label={`Ayuda: ${title}`} />}>
        <CircleHelp aria-hidden />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription render={<div />} className="grid gap-2 text-sm leading-relaxed">{children}</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}
