/**
 * Integración HTTP del proxy (Fase 02.2.3, PASO 3).
 * Comprueba COMPORTAMIENTO de ejecución con el `proxy` real y `NextRequest`
 * reales: el SDK se simula en el borde (sin sesión / con sesión), pero la
 * decisión de permitir o redirigir la toma el código real de `src/proxy.ts`.
 * Etiqueta: MOCK de borde (updateSession) + proxy real.
 */
import { readdirSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/session-refresh", () => ({
  updateSession: vi.fn(),
}));
vi.mock("@/lib/security-store", async (original) => ({
  ...await original<typeof import("@/lib/security-store")>(), appSessionStatus: vi.fn(),
}));

import { updateSession } from "@/lib/session-refresh";
import { proxy } from "@/proxy";
import { appSessionStatus } from "@/lib/security-store";

const mockedUpdateSession = vi.mocked(updateSession);

function req(path: string, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(new Request(`http://localhost:3000${path}`, { headers }));
}

function locationOf(res: Response): string {
  return res.headers.get("location") ?? "";
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_MODE", "real");
  vi.stubEnv("AUTH_SECURITY_ENABLED", "false");
  mockedUpdateSession.mockResolvedValue(null);
});

describe("sesiones revocables en el proxy", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECURITY_ENABLED", "true");
    mockedUpdateSession.mockResolvedValue("native-token");
  });
  it("protege también las subrutas de configuración y rechaza una sesión revocada", async () => {
    vi.mocked(appSessionStatus).mockResolvedValue({ valid: false });
    const response = await proxy(req("/configuracion/seguridad", "kosmos_session=revoked"));
    expect(locationOf(response)).toContain("/login");
    expect(response.headers.get("set-cookie")).toContain("kosmos_session=;");
  });
  it("permite una sesión registrada y falla cerrado si la consulta falla", async () => {
    vi.mocked(appSessionStatus).mockResolvedValue({ valid: true, user_id: "user-id", locked: false });
    expect(locationOf(await proxy(req("/cuentas", "kosmos_session=valid")))).toBe("");
    vi.mocked(appSessionStatus).mockRejectedValue(new Error("offline"));
    const down = await proxy(req("/cuentas", "kosmos_session=valid"));
    expect(down.status).toBe(503);
    expect(down.headers.get("set-cookie") ?? "").not.toContain("kosmos_session=;");
  });
  it("una sesión bloqueada conserva sus cookies, redirige las páginas y rechaza las API", async () => {
    vi.mocked(appSessionStatus).mockResolvedValue({ valid: true, user_id: "user-id", locked: true });
    const page = await proxy(req("/cuentas", "kosmos_session=valid"));
    expect(locationOf(page)).toContain("/desbloquear");
    expect(page.headers.get("set-cookie") ?? "").not.toContain("kosmos_session=;");
    const api = await proxy(req("/api/finance/snapshot", "kosmos_session=valid"));
    expect(api.status).toBe(423);
    expect((await api.json()).code).toBe("pin_locked");
  });
});

describe("portada pública", () => {
  it("permite la portada sin sesión y no comparte su respuesta en caché", async () => {
    const res = await proxy(req("/"));
    expect(locationOf(res)).toBe("");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("mantiene la portada sin caché con sesión y propaga cookies refrescadas", async () => {
    mockedUpdateSession.mockImplementation(async (_request, responseCookies) => {
      if (!responseCookies?.set) throw new Error("Faltan cookies de respuesta");
      responseCookies.set("kosmos_access_token", "token-refrescado");
      return "token-refrescado";
    });
    const res = await proxy(req("/", "kosmos_refresh_token=refresh"));
    expect(locationOf(res)).toBe("");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-middleware-set-cookie")).toContain("kosmos_access_token=token-refrescado");
  });
});

describe("proxy en modo real: sin bypass por cliente", () => {
  it("ruta privada sin sesión redirige a /login", async () => {
    const res = await proxy(req("/movimientos"));
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(locationOf(res)).toContain("/login");
  });

  it("ninguna pantalla financiera se queda sin proteger", async () => {
    const pages = readdirSync("src/app/(app)/(finance)", { withFileTypes: true }).filter((e) => e.isDirectory());
    expect(pages.length).toBeGreaterThan(5);
    for (const { name } of pages) expect(locationOf(await proxy(req(`/${name}`))), name).toContain("/login");
  });

  it("Cookie app_mode=demo NO evita la redirección a /login", async () => {
    const res = await proxy(req("/movimientos", "app_mode=demo"));
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(locationOf(res)).toContain("/login");
  });

  it("otras variantes de la cookie tampoco evaden (Demo, true, 1)", async () => {
    for (const v of ["app_mode=Demo", "app_mode=true", "app_mode=1", "app_mode=demo; otra=1"]) {
      const res = await proxy(req("/cuentas", v));
      expect(locationOf(res), `cookie ${v}`).toContain("/login");
    }
  });

  it("un parámetro URL tampoco modifica la decisión", async () => {
    const res = await proxy(req("/movimientos?app_mode=demo&mode=demo"));
    expect(locationOf(res)).toContain("/login");
  });

  it("ruta /api/finance privada también exige sesión pese a la cookie", async () => {
    const res = await proxy(req("/api/finance/cualquiera", "app_mode=demo"));
    expect(locationOf(res)).toContain("/login");
  });

  it("con sesión válida sí permite el acceso (independiente de la cookie)", async () => {
    mockedUpdateSession.mockResolvedValue("token-valido");
    const res = await proxy(req("/movimientos", "app_mode=demo"));
    expect(locationOf(res)).not.toContain("/login");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});

describe("proxy en despliegue demo explícito", () => {
  it("permite rutas privadas sin sesión solo si el despliegue es demo", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "demo");
    const res = await proxy(req("/movimientos", "app_mode=demo"));
    expect(locationOf(res)).not.toContain("/login");
  });
});

describe("proxy: trabajo de servidor autenticado por CRON_SECRET (BCV 02.4.1)", () => {
  it("/api/finance/fx/sync pasa SIN sesion (el cron no lleva cookies) y sin 3xx", async () => {
    const res = await proxy(req("/api/finance/fx/sync"));
    expect(res.status).toBeLessThan(300);
    expect(locationOf(res)).toBe("");
  });

  it("la excepcion es exacta: /api/finance/fx/sync/cualquiera sigue exigiendo sesion", async () => {
    const res = await proxy(req("/api/finance/fx/sync/cualquiera"));
    expect(locationOf(res)).toContain("/login");
  });

  it("el resto de rutas financieras sigue redirigiendo sin sesion", async () => {
    for (const path of ["/api/finance/accounts", "/api/finance/transactions", "/api/finance/fx/latest", "/api/finance/fx/reference"]) {
      expect(locationOf(await proxy(req(path))), path).toContain("/login");
    }
  });

  it("la ruta del cron no refresca sesion (no hay cookies que validar)", async () => {
    await proxy(req("/api/finance/fx/sync"));
    expect(mockedUpdateSession).not.toHaveBeenCalled();
  });

  it("la ruta del cron responde sin cache", async () => {
    const res = await proxy(req("/api/finance/fx/sync"));
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("pragma")).toContain("no-cache");
  });

  it("con sesion valida la ruta del cron tampoco se redirige", async () => {
    mockedUpdateSession.mockResolvedValue("token-valido");
    const res = await proxy(req("/api/finance/fx/sync", "kosmos_access_token=x"));
    expect(res.status).toBeLessThan(300);
    expect(locationOf(res)).toBe("");
  });
});

describe("proxy: registro y verificación de correo", () => {
  it("/registro es pública (no redirige a login sin sesión)", async () => {
    const res = await proxy(req("/registro"));
    expect(locationOf(res)).not.toContain("/login");
  });

  it("/verificar-correo sin estado de registro redirige a /registro", async () => {
    const res = await proxy(req("/verificar-correo"));
    expect(locationOf(res)).toContain("/registro");
  });

  it("/verificar-correo con estado de registro permite la pantalla", async () => {
    const res = await proxy(
      req("/verificar-correo", "finanzas_verify_state=%7B%22email%22%3A%22a%40b.c%22%7D")
    );
    expect(locationOf(res)).not.toContain("/registro");
  });

  it("con sesión válida, /registro redirige al dashboard", async () => {
    mockedUpdateSession.mockResolvedValue("token-valido");
    const res = await proxy(req("/registro"));
    expect(locationOf(res)).toBe("http://localhost:3000/");
  });
});

describe("vista previa sin cuenta (/explorar)", () => {
  it("es pública en modo real, pero no abre ninguna ruta privada ni /api/finance", async () => {
    expect(locationOf(await proxy(req("/explorar")))).toBe("");
    for (const path of ["/cuentas", "/movimientos", "/api/finance/snapshot", "/api/finance/explorar"]) {
      expect(locationOf(await proxy(req(path, "explorar=1"))), path).toContain("/login");
    }
  });
});
