"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLayout } from "./auth-layout";
import { sendRecoveryOtpAction, type ActionState } from "./auth-actions";

export function ForgotPasswordView() {
  const router = useRouter();
  const [cooldown, setCooldown] = useState(0);
  const [state, formAction, isPending] = useActionState<ActionState, FormData>(
    sendRecoveryOtpAction,
    {}
  );

  useEffect(() => {
    if (state.success) {
      const timer = setTimeout(() => {
        router.push("/verificar-recuperacion");
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [state.success, router]);

  useEffect(() => {
    if (cooldown > 0) {
      const interval = setInterval(() => {
        setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [cooldown]);

  const handleSubmit = (formData: FormData) => {
    setCooldown(60);
    formAction(formData);
  };

  return (
    <AuthLayout
      eyebrow="Recuperación de acceso"
      title="Recupera el acceso a tu cuenta."
      description="Te enviaremos un código de 6 dígitos a tu correo para que puedas restablecer tu contraseña con total seguridad."
      footnote="Nunca te pediremos tu contraseña por correo · Revisa también tu carpeta de spam"
    >
      <div className="mb-7 flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <KeyRound className="size-6" aria-hidden />
        </span>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">¿Olvidaste tu contraseña?</h2>
          <p className="text-sm text-muted-foreground">
            Introduce tu correo y te enviaremos un código de 6 dígitos para
            restablecer el acceso.
          </p>
        </div>
      </div>

      <form action={handleSubmit} className="space-y-5">
        {state.error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-sm text-destructive-text"
          >
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            <span>{state.error}</span>
          </div>
        )}

        {state.success && (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-xl border border-success/30 bg-success/10 p-4 text-sm text-success-text"
          >
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-4 shrink-0 text-success-text" />
              <span>Código enviado correctamente</span>
            </div>
            <p>{state.message}</p>
            <p className="text-xs text-muted-foreground">
              Redirigiendo a la pantalla de verificación...
            </p>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-medium">
            Correo electrónico registrado
          </Label>
          <div className="relative">
            <Mail
              className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="nombre@ejemplo.com"
              className="h-12 pl-10 text-[15px]"
              disabled={isPending || state.success}
            />
          </div>
        </div>

        <Button
          type="submit"
          className="h-12 w-full text-[15px] font-medium"
          size="lg"
          disabled={isPending || cooldown > 0 || state.success}
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
              Enviando código...
            </>
          ) : cooldown > 0 ? (
            `Reenviar en ${cooldown}s`
          ) : (
            "Enviar código de recuperación"
          )}
        </Button>

        <div className="flex items-center justify-center pt-1">
          <Link
            href="/login"
            className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Volver a iniciar sesión
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
