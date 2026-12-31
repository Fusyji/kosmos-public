"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthLayout } from "./auth-layout";
import { signUpAction, type ActionState } from "./auth-actions";

export function RegisterView() {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [state, formAction, isPending] = useActionState<ActionState, FormData>(
    signUpAction,
    {}
  );

  const hasMinLength = password.length >= 12;
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  return (
    <AuthLayout
      eyebrow="Crea tu cuenta"
      title="Empieza a organizar tu dinero hoy."
      description="Crea tu cuenta, verifica tu correo y empieza a organizar tus movimientos en KOSMOS."
      footnote="Tu nuevo espacio en KOSMOS · Versión beta"
    >
      <div className="mb-7 flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <UserPlus className="size-6" aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl tracking-tight">Crear cuenta</h1>
          <p className="text-sm text-muted-foreground">
            Tu espacio KOSMOS, en cada moneda.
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

        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-medium">
            Correo electrónico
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
              disabled={isPending}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="password" className="text-sm font-medium">
            Contraseña
          </Label>
          <div className="relative">
            <Lock
              className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 12 caracteres"
              className="h-12 pr-11 pl-10 text-[15px]"
              disabled={isPending}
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
              placeholder="Repite la contraseña"
              className="h-12 pr-11 pl-10 text-[15px]"
              disabled={isPending}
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
          disabled={!hasMinLength || !passwordsMatch || isPending}
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
              Creando cuenta...
            </>
          ) : (
            "Crear cuenta"
          )}
        </Button>

        <p className="pt-1 text-center text-sm text-muted-foreground">
          ¿Ya tienes una cuenta?{" "}
          <Link href="/login" className="font-medium text-link hover:underline">
            Iniciar sesión
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
