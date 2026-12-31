"use client";

import { useActionState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearAllDrafts } from "@/lib/draft";
import { logoutAction } from "./auth-actions";
import { AuthLayout } from "./auth-layout";
import { unlockPinAction } from "./pin-actions";

export function PinView() {
  const [state, action, pending] = useActionState(unlockPinAction, {});
  const router = useRouter();
  // «Atrás» (o una entrada antigua del historial) puede traer esta pantalla con la sesión ya desbloqueada:
  // no tiene sentido pedir el PIN otra vez, así que se sale de ella.
  useEffect(() => {
    let alive = true;
    const check = () => fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (alive && data?.user && !data.locked) router.replace("/"); })
      .catch(() => {});
    void check();
    window.addEventListener("pageshow", check);
    return () => { alive = false; window.removeEventListener("pageshow", check); };
  }, [router]);
  return <AuthLayout bare eyebrow="Seguridad" title="Tu sesión está bloqueada." description="Introduce tu PIN para continuar." footnote="Bloqueo por inactividad">
    <h1 className="mb-6 text-2xl font-semibold">Desbloquear Kosmos</h1>
    <form action={action} className="space-y-5">
      {state.error && <p role="alert" className="text-sm text-destructive-text">{state.error}</p>}
      <div className="space-y-2"><Label htmlFor="unlock-pin">PIN de 6 dígitos</Label><Input id="unlock-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" required disabled={pending} autoFocus /></div>
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Desbloqueando…" : "Desbloquear"}</Button>
    </form>
    <form action={logoutAction} onSubmit={(event) => { if (!window.confirm("¿Estás seguro de que deseas cerrar sesión?")) event.preventDefault(); else clearAllDrafts(); }} className="mt-4"><Button type="submit" variant="outline" className="w-full">Cerrar sesión e iniciar de nuevo</Button></form>
    <p className="mt-3 text-center text-sm text-muted-foreground">¿Olvidaste el PIN? Inicia sesión y cámbialo en <Link href="/configuracion/seguridad" className="underline">Seguridad</Link>.</p>
  </AuthLayout>;
}
