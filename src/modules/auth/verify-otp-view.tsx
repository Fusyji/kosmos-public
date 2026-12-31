"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, KeyRound, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "./auth-layout";
import { OtpInput } from "./otp-input";
import { verifyRecoveryOtpAction, type ActionState } from "./auth-actions";

export function VerifyOtpView() {
  const router = useRouter();

  const [state, formAction, isPending] = useActionState<ActionState, FormData>(
    verifyRecoveryOtpAction,
    {}
  );

  useEffect(() => {
    if (state.success) {
      router.push("/nueva-contrasena");
    }
  }, [state.success, router]);

  return (
    <AuthLayout
      eyebrow="Verificación"
      title="Comprueba tu identidad."
      description="Introduce el código de 6 dígitos que enviamos a tu correo para continuar con la recuperación."
      footnote="El código caduca por seguridad · No lo compartas con nadie"
    >
      <div className="mb-7 flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <KeyRound className="size-6" aria-hidden />
        </span>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Código de recuperación</h2>
          <p className="text-sm text-muted-foreground">
            Hemos enviado un código a tu dirección de correo electrónico.
            Ingrésalo a continuación para continuar.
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
                Verificando código...
              </>
            ) : (
              "Verificar código"
            )}
          </Button>

          <div className="flex flex-col items-center gap-2.5 pt-1 text-sm">
            <Link
              href="/recuperar-contrasena"
              className="flex items-center gap-1.5 font-medium text-link hover:underline"
            >
              <RefreshCw className="size-3.5" aria-hidden />
              Solicitar un nuevo código
            </Link>

            <Link
              href="/login"
              className="flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground"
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
