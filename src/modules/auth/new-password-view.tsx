"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Lock, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLayout } from "./auth-layout";
import { resetPasswordAction, type ActionState } from "./auth-actions";

export function NewPasswordView() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [state, formAction, isPending] = useActionState<ActionState, FormData>(
    resetPasswordAction,
    {}
  );

  useEffect(() => {
    if (state.success) {
      const timer = setTimeout(() => {
        router.push("/login?message=contrasena-actualizada");
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [state.success, router]);

  const hasMinLength = password.length >= 12;
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  return (
    <AuthLayout
      eyebrow="Nueva contraseña"
      title="Protege tu cuenta con una clave segura."
      description="Elige una contraseña de al menos 12 caracteres. Podrás usarla de inmediato para iniciar sesión."
      footnote="Usa una contraseña única que no utilices en otros servicios"
    >
      <div className="mb-7 flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <ShieldCheck className="size-6" aria-hidden />
        </span>
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Nueva contraseña</h2>
          <p className="text-sm text-muted-foreground">
            Crea una contraseña segura para proteger tu información financiera.
          </p>
        </div>
      </div>

      <form action={formAction} className="space-y-5">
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
              <span>¡Contraseña actualizada con éxito!</span>
            </div>
            <p>Redirigiendo a la pantalla de inicio de sesión...</p>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="newPassword" className="text-sm font-medium">
            Nueva contraseña
          </Label>
          <div className="relative">
            <Lock
              className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="newPassword"
              name="newPassword"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 12 caracteres"
              className="h-12 pr-11 pl-10 text-[15px]"
              disabled={isPending || state.success}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
              aria-label={
                showPassword ? "Ocultar contraseña" : "Ver contraseña"
              }
            >
              {showPassword ? (
                <EyeOff className="size-4" aria-hidden />
              ) : (
                <Eye className="size-4" aria-hidden />
              )}
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="confirmPassword" className="text-sm font-medium">
            Confirmar contraseña
          </Label>
          <div className="relative">
            <Lock
              className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type={showConfirm ? "text" : "password"}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite la nueva contraseña"
              className="h-12 pr-11 pl-10 text-[15px]"
              disabled={isPending || state.success}
            />
            <button
              type="button"
              onClick={() => setShowConfirm(!showConfirm)}
              className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
              aria-label={
                showConfirm ? "Ocultar confirmación" : "Ver confirmación"
              }
            >
              {showConfirm ? (
                <EyeOff className="size-4" aria-hidden />
              ) : (
                <Eye className="size-4" aria-hidden />
              )}
            </button>
          </div>
        </div>

        <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/30 p-4 text-sm">
          <p className="font-medium text-foreground">Requisitos de seguridad:</p>
          <p
            className={
              hasMinLength
                ? "font-semibold text-success-text"
                : "text-muted-foreground"
            }
          >
            {hasMinLength ? "✓" : "○"} Mínimo 12 caracteres ({password.length}/12)
          </p>
          <p
            className={
              passwordsMatch
                ? "font-semibold text-success-text"
                : "text-muted-foreground"
            }
          >
            {passwordsMatch ? "✓" : "○"} Las contraseñas coinciden
          </p>
        </div>

        <Button
          type="submit"
          className="h-12 w-full text-[15px] font-medium"
          size="lg"
          disabled={!hasMinLength || !passwordsMatch || isPending || state.success}
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
              Actualizando contraseña...
            </>
          ) : (
            "Guardar nueva contraseña"
          )}
        </Button>

        <div className="flex items-center justify-center pt-1">
          <Link
            href="/login"
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Cancelar y volver al inicio de sesión
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
