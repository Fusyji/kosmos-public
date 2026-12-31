"use client";

import { useActionState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { securityAction } from "./security-actions";
import type { SecuritySession, TrustedDevice } from "@/lib/security-store";
import { RecoveryCodesCard } from "./recovery-codes-card";

export function SecurityView({ enabled, pinEnabled, sessions, devices, loginDevices, email }: {
  enabled: boolean; pinEnabled: boolean; sessions: (SecuritySession & { current: boolean })[]; devices: TrustedDevice[]; loginDevices: TrustedDevice[]; email: string;
}) {
  const [state, action, pending] = useActionState(securityAction, {});
  const [sessionState, sessionAction, sessionPending] = useActionState(securityAction, {});
  const [pinState, pinAction, pinPending] = useActionState(securityAction, {});
  const busy = pending || sessionPending || pinPending;
  const setupUri = state.setupSecret
    ? `otpauth://totp/Kosmos:${encodeURIComponent(email)}?${new URLSearchParams({
      secret: state.setupSecret, issuer: "Kosmos", algorithm: "SHA1", digits: "6", period: "30",
    })}`
    : null;
  return (
    <div className="space-y-6">
      <PageHeader title="Seguridad" description="Controla los accesos a tu cuenta de Kosmos."
        help={
          <>
            <p>El bloqueo por PIN protege tu sesión tras 5 minutos sin actividad, y la app autenticadora añade un segundo factor al iniciar sesión.</p>
            <p>También puedes revisar las sesiones y los dispositivos de confianza de tu cuenta.</p>
          </>
        }
        actions={
        <Link href="/configuracion" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft className="size-4" aria-hidden /> Volver a configuración
        </Link>
      } />
      {state.recoveryCodes && <RecoveryCodesCard codes={state.recoveryCodes} email={email} />}
      <Card>
        <CardHeader><CardTitle>Bloqueo por inactividad</CardTitle><CardDescription>{pinEnabled ? "Activado: pide tu PIN después de 5 minutos sin actividad. También puedes bloquear con el candado de la cabecera." : "Opcional: protege tu sesión con un PIN de 6 dígitos tras 5 minutos sin actividad."}</CardDescription></CardHeader>
        <CardContent>
          <form action={pinAction} className="max-w-md space-y-4">
            <input type="hidden" name="operation" value={pinEnabled ? "pin_disable" : "pin_enable"} />
            {pinState.error && <p role="alert" className="text-sm text-destructive-text">{pinState.error}</p>}
            {pinState.message && <p role="status" className="text-sm">{pinState.message}</p>}
            <div className="grid gap-2"><Label htmlFor="pin-password">Confirma tu contraseña</Label><Input id="pin-password" name="password" type="password" autoComplete="current-password" maxLength={256} required disabled={busy} /></div>
            {!pinEnabled && <><div className="grid gap-2"><Label htmlFor="new-pin">PIN de 6 dígitos</Label><Input id="new-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" required disabled={busy} /></div>
              <div className="grid gap-2"><Label htmlFor="confirm-pin">Confirmar PIN</Label><Input id="confirm-pin" name="pinConfirm" type="password" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="off" required disabled={busy} /></div></>}
            <Button type="submit" variant={pinEnabled ? "outline" : "default"} disabled={busy}>{pinPending ? "Guardando…" : pinEnabled ? "Desactivar bloqueo" : "Activar bloqueo"}</Button>
            <p className="text-xs text-muted-foreground">Si olvidas el PIN, cierra sesión e inicia con tu contraseña para cambiarlo.</p>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>App autenticadora</CardTitle><CardDescription>{enabled ? "MFA activado: se solicitará después de la contraseña y el código de correo." : "Añade un segundo factor con Google Authenticator, Microsoft Authenticator o cualquier app compatible con TOTP."}</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          {state.error && <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive-text">{state.error}</p>}
          {state.message && <p role="status" className="rounded-xl bg-secondary p-4 text-sm">{state.message}</p>}
          {!enabled && state.setupSecret && setupUri ? <>
            <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
              <QRCodeSVG
                value={setupUri} size={240} level="M" marginSize={4} bgColor="#ffffff" fgColor="#000000"
                role="img" aria-label="Código QR para configurar Kosmos en tu app autenticadora"
                className="mx-auto h-auto max-w-full rounded-xl border border-border sm:mx-0"
              />
              <div className="space-y-4">
                <ol className="list-decimal space-y-3 pl-5 text-sm">
                  <li>Abre tu app autenticadora y elige añadir una cuenta escaneando un código QR.</li>
                  <li>Escanea este QR para añadir <strong>Kosmos ({email})</strong>.</li>
                  <li>Introduce abajo el código de 6 dígitos que aparezca para confirmar la configuración.</li>
                </ol>
                <p className="text-sm text-muted-foreground">Si no puedes escanear, introduce esta clave manualmente. Elige TOTP (basado en tiempo), 6 dígitos, cada 30 segundos.</p>
                <code aria-label="Clave de configuración" className="block break-all rounded-xl bg-secondary p-4 font-mono text-sm select-all">{state.setupSecret}</code>
              </div>
            </div>
            <form action={action} aria-busy={pending} className="max-w-md space-y-4">
              <input type="hidden" name="operation" value="enable" />
              <div className="grid gap-2">
                <Label htmlFor="enable-code">Código del autenticador</Label>
                <Input id="enable-code" name="code" className="h-12" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required disabled={busy} />
              </div>
              <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={busy}>
                {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {pending ? "Activando…" : "Confirmar y activar MFA"}
              </Button>
            </form>
          </> : <form action={action} aria-busy={pending} className="max-w-md space-y-4">
            <input type="hidden" name="operation" value={enabled ? "disable" : "setup"} />
            <div className="grid gap-2">
              <Label htmlFor="security-password">Confirma tu contraseña</Label>
              <Input id="security-password" name="password" className="h-12" type="password" autoComplete="current-password" maxLength={256} required disabled={busy} />
            </div>
            {enabled && <>
              <div className="grid gap-2">
                <Label htmlFor="disable-code">Código del autenticador o de recuperación</Label>
                <Input id="disable-code" name="code" className="h-12" autoComplete="one-time-code" required maxLength={27} disabled={busy} />
              </div>
            </>}
            <Button type="submit" size="lg" className="w-full sm:w-auto" variant={enabled ? "outline" : "default"} disabled={busy}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
              {pending ? (enabled ? "Desactivando…" : "Configurando…") : (enabled ? "Desactivar MFA" : "Configurar app autenticadora")}
            </Button>
          </form>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Dispositivos con app autenticadora</CardTitle><CardDescription>Después de verificar tu app autenticadora, este navegador se recuerda durante 90 días. Al entrar seguirá pidiendo contraseña y código por correo. Cerrar una sesión no olvida su dispositivo: elimínalo aquí si quieres volver a exigir MFA.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {devices.length === 0 && <p className="text-sm text-muted-foreground">No hay dispositivos registrados.</p>}
          <ul className="divide-y">{devices.map((device) => <li key={device.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1 text-sm"><p className="font-medium">{device.current ? "Este dispositivo" : "Otro dispositivo"}</p>
              <p className="break-words text-muted-foreground">{device.user_agent}</p>
              <p className="text-xs text-muted-foreground">Último acceso: {new Date(device.last_seen_at).toLocaleString("es-VE", { timeZone: "America/Caracas" })}{device.last_ip ? ` · IP: ${device.last_ip}` : ""}</p></div>
            <form action={sessionAction}><input type="hidden" name="operation" value="revoke_device" /><input type="hidden" name="id" value={device.id} />
              <Button type="submit" variant="outline" disabled={busy}>Olvidar dispositivo</Button></form>
          </li>)}</ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Dispositivos sin código de correo</CardTitle><CardDescription>Al iniciar sesión puedes marcar «Confiar en este dispositivo»: durante 30 días no te pediremos el código de correo (sí la contraseña, y la app autenticadora si la usas). Cambiar tu contraseña los elimina todos.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {loginDevices.length === 0 && <p className="text-sm text-muted-foreground">No hay dispositivos registrados.</p>}
          <ul className="divide-y">{loginDevices.map((device) => <li key={device.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1 text-sm"><p className="font-medium">{device.current ? "Este dispositivo" : "Otro dispositivo"}</p>
              <p className="break-words text-muted-foreground">{device.user_agent}</p>
              <p className="text-xs text-muted-foreground">Último acceso: {new Date(device.last_seen_at).toLocaleString("es-VE", { timeZone: "America/Caracas" })}{device.last_ip ? ` · IP: ${device.last_ip}` : ""} · Caduca: {new Date(device.expires_at).toLocaleDateString("es-VE", { timeZone: "America/Caracas" })}</p></div>
            <form action={sessionAction}><input type="hidden" name="operation" value="revoke_login_device" /><input type="hidden" name="id" value={device.id} />
              <Button type="submit" variant="outline" disabled={busy}>Olvidar dispositivo</Button></form>
          </li>)}</ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Sesiones activas</CardTitle><CardDescription>Sesiones web y de la app Android de Kosmos. Al cerrar una sesión, sus próximas solicitudes serán rechazadas.</CardDescription></CardHeader>
        <CardContent className="space-y-4">
          {sessionState.error && <p role="alert" className="rounded-xl bg-destructive/10 p-4 text-sm text-destructive-text">{sessionState.error}</p>}
          {sessionState.message && <p role="status" className="rounded-xl bg-secondary p-4 text-sm">{sessionState.message}</p>}
          <ul className="divide-y">{sessions.map((session) => <li key={session.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <p className="font-medium">{session.current ? "Este dispositivo · Sesión actual" : "Otro dispositivo"}</p>
              <p className="break-words text-muted-foreground">{session.user_agent}</p>
              <p className="text-xs text-muted-foreground">Inicio: {new Date(session.created_at).toLocaleString("es-VE", { timeZone: "America/Caracas" })} · Última actividad: {new Date(session.last_seen_at).toLocaleString("es-VE", { timeZone: "America/Caracas" })}</p>
            </div>
            <form action={sessionAction} aria-busy={sessionPending} onSubmit={(event) => { if (!window.confirm("¿Estás seguro de que deseas cerrar esta sesión?")) event.preventDefault(); }}>
              <input type="hidden" name="operation" value="revoke" /><input type="hidden" name="id" value={session.id} />
              <Button type="submit" variant="outline" className="min-h-11 w-full sm:w-auto" disabled={busy}>
                {sessionPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
                Cerrar sesión{session.current ? " actual" : ""}
              </Button>
            </form>
          </li>)}</ul>
          <form action={sessionAction} aria-busy={sessionPending} onSubmit={(event) => { if (!window.confirm("¿Estás seguro de que deseas cerrar las demás sesiones?")) event.preventDefault(); }}>
            <input type="hidden" name="operation" value="revoke_others" />
            <Button type="submit" variant="outline" size="lg" className="h-auto min-h-12 w-full whitespace-normal sm:w-auto" disabled={busy || sessions.length < 2}>
              {sessionPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Cerrar todas las demás sesiones
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
