"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Eye, EyeOff, FlaskConical, Lock, LogOut } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand-mark";
import { BottomNav, Sidebar } from "@/components/kosmos/app-nav";
import { isDemoDeployment } from "@/lib/auth-config";
import { clearAllDrafts } from "@/lib/draft";
import { fetchSession } from "@/lib/session-client";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { logoutAction } from "@/modules/auth/auth-actions";
import { lockNowAction } from "@/modules/auth/pin-actions";
import { useAmountVisibility, useDataState } from "@/modules/data/data-provider";
import { OnboardingTour } from "@/modules/onboarding/onboarding-tour";

/** Inactividad tras la que se pide el PIN. Debe coincidir con `kosmos_pin` en la base de datos. */
const PIN_TIMEOUT_MS = 5 * 60_000;

const AUTH_PATHS = [
  "/releases",
  "/verificar-mfa",
  "/login",
  "/registro",
  "/verificar-correo",
  "/verificar-acceso",
  "/recuperar-contrasena",
  "/verificar-recuperacion",
  "/nueva-contrasena",
];

function HeaderActions({
  userEmail,
  onLogout,
  isLoggingOut,
  pinEnabled,
}: {
  userEmail: string | null;
  onLogout: () => void;
  isLoggingOut: boolean;
  pinEnabled: boolean;
}) {
  const state = useDataState();
  const router = useRouter();
  const lockNow = async () => {
    if (!pinEnabled) {
      toast.info("Primero activa un PIN para poder bloquear Kosmos.");
      router.push("/configuracion/seguridad");
      return;
    }
    const result = await lockNowAction();
    if (result.ok) {
      document.documentElement.style.visibility = "hidden";
      window.location.replace("/desbloquear");
    } else toast.error("No pudimos bloquear la sesión. Inténtalo de nuevo.");
  };
  const { hidden, setHidden } = useAmountVisibility();

  if (state.state !== "ready") return <ThemeToggle />;

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="bg-card shadow-sm"
        aria-label={hidden ? "Mostrar importes" : "Ocultar importes"}
        aria-pressed={hidden}
        data-tour="ocultar"
        onClick={async () => {
          const error = await setHidden(!hidden);
          if (error) toast.error("No pudimos guardar la preferencia. Se mantiene en esta sesión.");
        }}
      >
        {hidden ? <EyeOff /> : <Eye />}
      </Button>
      <ThemeToggle />

      {userEmail && (
        <Button
          variant="ghost"
          size="icon"
          className="bg-card shadow-sm"
          aria-label="Bloquear ahora"
          title={pinEnabled ? "Bloquear ahora" : "Activar PIN para bloquear"}
          onClick={lockNow}
        >
          <Lock />
        </Button>
      )}
      {userEmail && (
        <Button
          variant="outline"
          size="sm"
          className="ml-1 size-11 p-0 text-xs text-muted-foreground hover:text-destructive-text sm:w-auto sm:px-2.5"
          aria-label="Cerrar sesión"
          onClick={onLogout}
          disabled={isLoggingOut}
          title="Cerrar sesión"
        >
          <LogOut className="size-4 sm:mr-1" aria-hidden />
          <span className="hidden sm:inline">Cerrar sesión</span>
        </Button>
      )}
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const dataState = useDataState();
  const [user, setUser] = useState<{ id: string; email: string } | null>(null);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pinLastActivity, setPinLastActivity] = useState<number | null>(null);
  const lastUserActivity = useRef(0);
  const [isPendingLogout, startLogoutTransition] = useTransition();
  const [confirmLogout, setConfirmLogout] = useState(false);

  const isAuthRoute = AUTH_PATHS.some((p) => path.startsWith(p));

  useEffect(() => {
    if (isAuthRoute) return;
    let isMounted = true;
    let lastCheck = 0;
    const checkSession = () => { lastCheck = Date.now(); return fetchSession()
      .then((session) => session.data)
      .then((data) => {
        if (isMounted && data) {
          if (data.locked) { window.location.replace("/desbloquear"); return; }
          setUser(data.user ?? null);
          setPinEnabled(!!data.pinEnabled);
          setPinLastActivity(typeof data.pinRemainingMs === "number" ? Date.now() - (PIN_TIMEOUT_MS - Math.min(PIN_TIMEOUT_MS, Math.max(0, data.pinRemainingMs))) : null);
          if (!data.user && !isDemoDeployment()) window.location.replace("/login");
        }
      })
      .catch(() => {}); };
    // Al volver de segundo plano no se repite la comprobación si hubo una hace menos de 30 s.
    const onFocus = () => { if (Date.now() - lastCheck > 30_000) void checkSession(); };
    void checkSession();
    const interval = window.setInterval(checkSession, 60_000);
    window.addEventListener("focus", onFocus);
    return () => {
      isMounted = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [isAuthRoute]); // no depende de la ruta: el proxy ya valida la sesión en cada navegación

  useEffect(() => {
    if (!pinEnabled || isAuthRoute) return;
    const timeout = PIN_TIMEOUT_MS;
    let lastActivity = Math.max(pinLastActivity ?? Date.now(), lastUserActivity.current);
    let lastSent = 0;
    let timer: number;
    let stopped = false;
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("kosmos-activity");
    const lock = () => {
      if (stopped) return;
      stopped = true;
      document.documentElement.style.visibility = "hidden";
      window.location.replace("/desbloquear");
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (Date.now() - lastActivity >= timeout) lock();
        else schedule();
      }, Math.max(0, timeout - (Date.now() - lastActivity)));
    };
    const activity = () => {
      const now = Date.now();
      if (now - lastActivity >= timeout) { lock(); return; }
      if (now - lastActivity < 1000) return; // desplazar dispara decenas de eventos/s: no reprogramar ni difundir cada uno
      lastActivity = now;
      lastUserActivity.current = now;
      schedule();
      channel?.postMessage("activity");
      if (now - lastSent < 10_000) return;
      lastSent = now;
      void fetch("/api/auth/activity", { method: "POST", cache: "no-store" }).then((response) => {
        if (response.status === 423) lock();
      }).catch(() => {});
    };
    if (channel) channel.onmessage = (event) => {
      if (event.data !== "activity" || stopped) return;
      lastActivity = Date.now();
      lastUserActivity.current = lastActivity;
      schedule();
    };
    const visible = () => { if (document.visibilityState === "visible") activity(); };
    for (const event of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(event, activity, { passive: true });
    document.addEventListener("visibilitychange", visible);
    if (Date.now() - lastActivity >= timeout) lock();
    else schedule();
    return () => {
      stopped = true;
      channel?.close();
      window.clearTimeout(timer);
      for (const event of ["pointerdown", "keydown", "wheel", "touchstart"]) window.removeEventListener(event, activity);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [pinEnabled, pinLastActivity, isAuthRoute]);

  const ready = dataState.state === "ready";

  const handleLogout = () => {
    clearAllDrafts();
    startLogoutTransition(async () => {
      await logoutAction();
    });
  };

  // Si estamos en una vista de autenticación, no mostrar el envoltorio con navegación financiera
  if (isAuthRoute) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-dvh">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        Saltar al contenido
      </a>

      {/* Solo en el despliegue demo: avisa de que los datos son ficticios. En sesión real no se muestra barra. */}
      {isDemoDeployment() && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 bg-premium-from px-4 py-2.5 text-center text-xs font-medium text-premium-foreground"
        >
          <FlaskConical className="size-3.5 shrink-0" aria-hidden />
          <span>MODO DEMO · datos ficticios · sin conexión a bancos ni cuentas reales</span>
        </div>
      )}

      <div className="lg:flex">
        <Sidebar authenticated={!!user} showNew={ready} />

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 bg-background/95">
            <div className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-2 px-4 sm:px-8 lg:justify-end">
              <Link href="/" className="flex min-h-11 items-center gap-2.5 font-heading text-xl font-bold tracking-tight lg:hidden">
                <BrandMark className="size-5 text-foreground" />
                <span className="max-[359px]:sr-only">Kosmos</span>
                <Badge variant="outline" className="hidden sm:inline-flex">{user ? "Autenticado" : "Demo"}</Badge>
              </Link>
              <div className="flex items-center gap-1">
                <HeaderActions
                  userEmail={user?.email ?? null}
                  onLogout={() => setConfirmLogout(true)}
                  isLoggingOut={isPendingLogout}
                  pinEnabled={pinEnabled}
                />
              </div>
            </div>
          </header>

          <main id="contenido" className="mx-auto w-full max-w-[1200px] px-4 pt-4 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-8 lg:pt-6 lg:pb-16">
            {children}
          </main>
        </div>
      </div>

      <BottomNav showFab={ready && path !== "/movimientos"} />
      <Dialog open={confirmLogout} onOpenChange={setConfirmLogout}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Cerrar sesión?</DialogTitle>
            <DialogDescription>¿Estás seguro de que deseas cerrar sesión?</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmLogout(false)} disabled={isPendingLogout}>Cancelar</Button>
            <Button onClick={handleLogout} disabled={isPendingLogout}>Cerrar sesión</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <OnboardingTour userId={user?.id ?? null} />
    </div>
  );
}
