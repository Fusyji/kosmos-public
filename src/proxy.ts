import { NextResponse, type NextRequest } from "next/server";
import { originGuard } from "@/lib/origin-guard";
import { updateSession } from "@/lib/session-refresh";
import { APP_SESSION_COOKIE, MFA_PENDING_COOKIE, appSessionStatus, securityEnabled } from "@/lib/security-store";
import {
  AUTH_COOKIE_NAMES,
  RECOVERY_COOKIE_NAME,
  RESET_TOKEN_COOKIE_NAME,
  VERIFY_COOKIE_NAME,
  LOGIN_COOKIE_NAME,
  isDemoDeployment,
} from "@/lib/auth-config";

const PROTECTED_ROUTES = [
  "/movimientos",
  "/cuentas",
  "/ingresos-pendientes",
  "/inversiones",
  "/estadisticas",
  "/presupuestos",
  "/configuracion",
  "/asistente",
  "/cripto",
];

const AUTH_ROUTES = [
  "/login",
  "/registro",
  "/verificar-correo",
  "/verificar-acceso",
  "/verificar-mfa",
  "/recuperar-contrasena",
  "/verificar-recuperacion",
  "/nueva-contrasena",
];

/**
 * Rutas de servidor SIN sesion de usuario: se autentican por si mismas
 * (CRON_SECRET en el handler, que falla cerrado). El cron envia la
 * peticion sin cookies de usuario: si el proxy las redirigiera a /login,
 * el cron recibiria un 3xx y nunca llegaria al handler. Excepcion UNICA y
 * explicita: el resto de /api/finance sigue exigiendo sesion.
 */
const SERVER_AUTHED_ROUTES = ["/api/finance/fx/sync"];

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Antes de cualquier exclusión (incluida la de rutas con punto) para que no se pueda esquivar.
  const forbidden = originGuard(request);
  if (forbidden) return forbidden;

  // Ignorar archivos estáticos, internos de Next.js e imágenes
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/health") ||
    pathname === "/favicon.ico" ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  // Trabajo de servidor autenticado por su propio secreto: pasa sin sesion y
  // sin refresco de tokens (el cron no tiene cookies). El handler valida el
  // secreto; aqui solo se garantiza que la peticion llegue y no se cachee.
  if (SERVER_AUTHED_ROUTES.includes(pathname)) {
    const cronResponse = NextResponse.next();
    cronResponse.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    cronResponse.headers.set("Pragma", "no-cache");
    cronResponse.headers.set("Expires", "0");
    return cronResponse;
  }

  const isProtected =
    PROTECTED_ROUTES.some((route) => pathname === route || (route !== "/" && pathname.startsWith(`${route}/`))) || pathname.startsWith("/api/finance");
  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  // Inicializar respuesta base
  const response = NextResponse.next();

  // Intentar refresco / validación transparente de la sesión
  let accessToken: string | null = null;
  let pinLocked = false;
  let unavailable = false;
  try {
    accessToken = await updateSession(request.cookies, response.cookies);
    if (accessToken && securityEnabled()) {
      const appSession = await appSessionStatus(request.cookies.get(APP_SESSION_COOKIE)?.value);
      if (!appSession.valid) {
        accessToken = null;
        response.cookies.delete(AUTH_COOKIE_NAMES.accessToken);
        response.cookies.delete(AUTH_COOKIE_NAMES.refreshToken);
        response.cookies.delete(APP_SESSION_COOKIE);
      } else pinLocked = !!appSession.locked;
    }
  } catch {
    accessToken = null;
    unavailable = true;
  }

  // 1. Protección de rutas financieras privadas.
  // El modo demo SOLO lo decide la configuración de despliegue
  // (NEXT_PUBLIC_APP_MODE=demo). Ninguna cookie, parámetro URL, cabecera ni
  // entrada del cliente puede desactivar la autenticación en producción.
  const isDemoMode = isDemoDeployment();

  // Sin poder comprobar la sesión se sigue negando el acceso, pero sin tratarlo como cierre de sesión.
  if (unavailable && isProtected && !isDemoMode) {
    const message = "No se pudo comprobar tu sesión. Vuelve a intentarlo en unos segundos.";
    const headers = { "Cache-Control": "no-store", "Retry-After": "5" };
    const retry = pathname.startsWith("/api/")
      ? NextResponse.json({ error: message, code: "no-disponible" }, { status: 503, headers })
      : new NextResponse(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kosmos</title><p>${message}</p><p><a href="">Reintentar</a></p>`, { status: 503, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
    response.cookies.getAll().forEach((cookie) => retry.cookies.set(cookie));
    return retry;
  }

  if (pinLocked && (isProtected || pathname === "/")) {
    const lockedResponse = pathname.startsWith("/api/")
      ? NextResponse.json({ error: "Sesión bloqueada por inactividad.", code: "pin_locked" }, { status: 423, headers: { "Cache-Control": "no-store" } })
      : NextResponse.redirect(new URL("/desbloquear", request.url));
    response.cookies.getAll().forEach((cookie) => lockedResponse.cookies.set(cookie));
    return lockedResponse;
  }

  if (isProtected) {
    if (!accessToken && !isDemoMode) {
      const redirectUrl = new URL("/login", request.url);
      if (pathname !== "/") {
        redirectUrl.searchParams.set("redirect", pathname + search);
      }
      const redirectResponse = NextResponse.redirect(redirectUrl);
      // Transferir cookies (ej. limpieza de tokens caducados)
      response.cookies.getAll().forEach((cookie) => {
        redirectResponse.cookies.set(cookie);
      });
      return redirectResponse;
    }

    // Agregar cabeceras de prevención de caché en rutas privadas para evitar fugas entre usuarios
    response.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate"
    );
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
    return response;
  }

  // La portada depende de la sesión y nunca debe compartirse entre usuarios.
  if (pathname === "/") {
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
  }

  // 2. Comportamiento en rutas de autenticación públicas
  if (isAuthRoute) {
    // Si ya tiene sesión activa válida, redirigir al dashboard
    if (accessToken) {
      const homeResponse = NextResponse.redirect(new URL("/", request.url));
      response.cookies.getAll().forEach((cookie) => {
        homeResponse.cookies.set(cookie);
      });
      return homeResponse;
    }

    if (pathname === "/verificar-acceso" && !request.cookies.has(LOGIN_COOKIE_NAME)) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    if (pathname === "/verificar-mfa" && !request.cookies.has(MFA_PENDING_COOKIE)) {
      return NextResponse.redirect(new URL("/login", request.url));
    }

    // Proteger /nueva-contrasena: requiere token de verificación previo
    if (pathname === "/nueva-contrasena") {
      const hasResetToken = request.cookies.has(RESET_TOKEN_COOKIE_NAME);
      if (!hasResetToken) {
        return NextResponse.redirect(
          new URL("/recuperar-contrasena", request.url)
        );
      }
    }

    // Proteger /verificar-correo: requiere haber iniciado un registro previo.
    // Esta cookie solo abre esta pantalla; jamás rutas financieras.
    if (pathname === "/verificar-correo") {
      const hasVerifyState = request.cookies.has(VERIFY_COOKIE_NAME);
      if (!hasVerifyState) {
        return NextResponse.redirect(new URL("/registro", request.url));
      }
    }

    // Proteger /verificar-recuperacion: requiere haber iniciado solicitud previa
    if (pathname === "/verificar-recuperacion") {
      const hasRecoveryState = request.cookies.has(RECOVERY_COOKIE_NAME);
      if (!hasRecoveryState) {
        return NextResponse.redirect(
          new URL("/recuperar-contrasena", request.url)
        );
      }
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
