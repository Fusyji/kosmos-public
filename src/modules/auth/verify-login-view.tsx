"use client";

import { useActionState, useState, useTransition } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, MailCheck, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "./auth-layout";
import { OtpInput } from "./otp-input";
import type { ActionState } from "./auth-actions";
import { resendLoginOtpAction, verifyLoginOtpAction } from "./login-actions";

export function VerifyLoginView() {
  const [state, action, pending] = useActionState<ActionState, FormData>(verifyLoginOtpAction, {});
  const [resend, setResend] = useState<ActionState>({});
  const [resending, startResend] = useTransition();

  return (
    <AuthLayout
      eyebrow="Verificación de acceso"
      title="Confirma que eres tú."
      description="Tu contraseña es correcta. Introduce el código que enviamos a tu correo para completar el inicio de sesión."
      footnote="El acceso pendiente caduca en 5 minutos · No compartas el código"
    >
      <MailCheck className="mb-4 size-8 text-link" aria-hidden />
      <h1 className="text-2xl font-semibold">Verifica tu acceso</h1>
      <p className="mt-2 mb-6 text-sm text-muted-foreground">
        Introduce el código de 6 dígitos enviado a tu correo. Revisa también spam o promociones.
      </p>
      <form action={action} onSubmit={() => setResend({})} className="space-y-5">
        {(resend.error || (!resend.success && state.error)) && (
          <div role="alert" className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive-text">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{resend.error || state.error}</span>
          </div>
        )}
        {resend.success && <p role="status" className="text-sm text-success-text">{resend.message}</p>}
        <OtpInput disabled={pending || resending} />
        <p className="text-center text-xs text-muted-foreground">Puedes reenviar el código tras un minuto.</p>
        <Button type="submit" size="lg" className="w-full" disabled={pending || resending}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {pending ? "Verificando..." : "Verificar e iniciar sesión"}
        </Button>
        <Button
          type="button" variant="outline" size="lg" className="w-full" disabled={pending || resending}
          onClick={() => startResend(async () => setResend(await resendLoginOtpAction()))}
        >
          <RefreshCw className="size-4" aria-hidden />
          {resending ? "Enviando..." : "Reenviar código"}
        </Button>
        <Link href="/login" className="block text-center text-sm text-link hover:underline">
          Volver a iniciar sesión
        </Link>
      </form>
    </AuthLayout>
  );
}
