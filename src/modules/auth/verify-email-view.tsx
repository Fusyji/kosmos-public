"use client";

import { useActionState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, MailCheck, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "./auth-layout";
import { OtpInput } from "./otp-input";
import {
  resendVerificationAction,
  verifyEmailAction,
  type ActionState,
} from "./auth-actions";

export function VerifyEmailView() {
  const router = useRouter();
  const [resendState, setResendState] = useState<ActionState>({});
  const [isResending, startResend] = useTransition();
  const [state, formAction, isPending] = useActionState<ActionState, FormData>(
    verifyEmailAction,
    {}
  );

  useEffect(() => {
    if (state.success) {
      router.push("/");
    }
  }, [state.success, router]);

  return (
    <AuthLayout
      eyebrow="Verificación de correo"
      title="Ya casi está listo."
      description="Te enviamos un código de 6 dígitos. Introdúcelo para verificar tu correo y activar tu cuenta."
      footnote="El código caduca por seguridad · No lo compartas con nadie"
    >
      <div className="mb-7 flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <MailCheck className="size-6" aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl tracking-tight">Verifica tu correo electrónico</h1>
          <p className="text-sm text-muted-foreground">
            Hemos enviado un código a tu dirección de correo electrónico.
          </p>
        </div>
      </div>

      <form action={formAction} className="space-y-6">
        {state.error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-sm text-destructive-text"
          >
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <span>{state.error}</span>
          </div>
        )}

        {resendState.success && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-success/30 bg-success/10 p-3.5 text-sm text-success-text"
          >
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-text" />
            <span>{resendState.message}</span>
          </div>
        )}

        {resendState.error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-sm text-destructive-text"
          >
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <span>{resendState.error}</span>
          </div>
        )}

        <OtpInput disabled={isPending} />

        <p className="text-center text-sm text-muted-foreground">
          ¿No recibiste el correo? Revisa tu carpeta de spam o promociones.
        </p>

        <div className="space-y-3">
          <Button
            type="submit"
            className="h-12 w-full text-[15px] font-medium"
            size="lg"
            disabled={isPending}
          >
            {isPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                Verificando...
              </>
            ) : (
              "Verificar correo"
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            className="h-12 w-full text-[15px]"
            disabled={isPending || isResending}
            onClick={() =>
              startResend(async () => {
                setResendState(await resendVerificationAction());
              })
            }
          >
            {isResending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                Enviando...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 size-4" aria-hidden />
                Reenviar código
              </>
            )}
          </Button>

          <div className="flex items-center justify-center pt-1">
            <Link
              href="/login"
              className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              Volver al inicio de sesión
            </Link>
          </div>
        </div>
      </form>
    </AuthLayout>
  );
}
