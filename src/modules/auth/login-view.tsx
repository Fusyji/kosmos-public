"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BrandMark } from "@/components/brand-mark";
import { AuthLayout } from "./auth-layout";
import type { ActionState } from "./auth-actions";
import { loginAction } from "./login-actions";
import { CURRENT_VERSION } from "@/lib/releases";

export function LoginView() {
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";

  const [showPassword, setShowPassword] = useState(false);
  const [state, formAction, isPending] = useActionState<ActionState, FormData>(
    loginAction,
    {}
  );

  return (
    <AuthLayout
      eyebrow="KOSMOS"
      title="Tu espacio financiero en KOSMOS."
      description="Inicia sesión para consultar y gestionar tus cuentas y movimientos."
      footnote="Tu espacio personal en KOSMOS · Versión beta"
    >
      <div className="mb-7 flex items-center gap-3">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <BrandMark className="size-6 text-foreground" />
        </span>
        <div>
          <h1 className="text-2xl tracking-tight">Kosmos</h1>
          <p className="text-sm text-muted-foreground">
            Tus cuentas y movimientos, en perspectiva.
          </p>
        </div>
      </div>

      <div className="mb-6 space-y-1.5">
        <h2 className="text-xl font-semibold">Iniciar sesión</h2>
        <p className="text-sm text-muted-foreground">
          Entra con tu contraseña y confirma tu acceso con el código de seguridad.
        </p>
      </div>

      <form action={formAction} className="space-y-5">
        <input type="hidden" name="redirectTo" value={redirectTo} />

        {state.error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-destructive/20 bg-destructive/10 p-3.5 text-sm text-destructive-text"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="space-y-1.5">
              <span>{state.error}</span>
              {state.needsVerification && (
                <Link
                  href="/verificar-correo"
                  className="block font-medium underline underline-offset-2"
                >
                  Ir a verificar mi correo
                </Link>
              )}
            </div>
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
              className="h-12 pl-10 text-base"
              disabled={isPending}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password" className="text-sm font-medium">
              Contraseña
            </Label>
            <Link
              href="/recuperar-contrasena"
              className="text-sm font-medium text-link hover:underline"
            >
              ¿Olvidaste tu contraseña?
            </Link>
          </div>
          <div className="relative">
            <Lock
              className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              placeholder="••••••••••••"
              className="h-12 pr-11 pl-10 text-base"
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

        <label htmlFor="trust" className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
          <input
            id="trust"
            name="trust"
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-[var(--primary)]"
            disabled={isPending}
          />
          <span>
            <span className="font-medium">Confiar en este dispositivo durante 30 días</span>
            <span className="block text-muted-foreground">
              No usar en equipos compartidos. Podrás olvidarlo en Seguridad.
            </span>
          </span>
        </label>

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
            "Iniciar sesión"
          )}
        </Button>

        <p className="pt-1 text-center text-sm text-muted-foreground">
          ¿No tienes cuenta?{" "}
          <Link href="/registro" className="font-medium text-link hover:underline">
            Regístrate
          </Link>
        </p>
        <p className="text-center text-sm text-muted-foreground">
          ¿Solo quieres mirar?{" "}
          <Link href="/explorar" className="font-medium text-link hover:underline">
            Prueba Kosmos sin cuenta
          </Link>
        </p>
      </form>

      <Link href="/releases" className={buttonVariants({ variant: "outline", className: "mt-6 w-full" })}>
        Novedades y versiones · {CURRENT_VERSION}
      </Link>
    </AuthLayout>
  );
}
