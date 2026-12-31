"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLayout } from "./auth-layout";
import { verifyMfaAction } from "./mfa-actions";

export function MfaView() {
  const [state, action, pending] = useActionState(verifyMfaAction, {});
  return (
    <AuthLayout eyebrow="Seguridad" title="Confirma tu segundo factor." description="Abre tu app autenticadora para completar el acceso a Kosmos." footnote="El acceso pendiente caduca en 5 minutos">
      <h1 className="mb-6 text-2xl font-semibold">Verificación en dos pasos</h1>
      <form action={action} className="space-y-5">
        {state.error && <p role="alert" className="text-sm text-destructive-text">{state.error}</p>}
        <div className="space-y-2">
          <Label htmlFor="mfa-code">Código del autenticador o de recuperación</Label>
          <Input id="mfa-code" name="code" autoComplete="one-time-code" required maxLength={27} disabled={pending} autoCapitalize="none" spellCheck={false} onPaste={(event) => {
            const code = event.clipboardData.getData("text").trim();
            if (/^\d{6}$/.test(code)) {
              event.preventDefault();
              event.currentTarget.value = code;
              event.currentTarget.form?.requestSubmit();
            }
          }} />
          <p className="text-sm text-muted-foreground">Cada código de recuperación se puede usar una sola vez.</p>
        </div>
        <Button type="submit" className="w-full" disabled={pending}>{pending ? "Verificando…" : "Completar acceso"}</Button>
        <Link href="/login" className="block text-center text-sm text-link underline">Volver a iniciar sesión</Link>
      </form>
    </AuthLayout>
  );
}
