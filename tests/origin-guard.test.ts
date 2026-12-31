/**
 * K4: validación de Origin en escrituras de /api. Usa el `proxy` real y NextRequest reales; solo se
 * simulan la sesión (updateSession) y el estado de seguridad. No toca proxy-integration.test.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/session-refresh", () => ({ updateSession: vi.fn() }));
vi.mock("@/lib/security-store", async (original) => ({
  ...(await original<typeof import("@/lib/security-store")>()),
  appSessionStatus: vi.fn(),
}));

import { updateSession } from "@/lib/session-refresh";
import { proxy } from "@/proxy";

const HOST = "https://kosmos.example";
const UUID = "123e4567-e89b-42d3-a456-426614174000";

function req(method: string, url: string, origin?: string | null, extra: Record<string, string> = {}): NextRequest {
  const headers = new Headers(extra);
  if (origin) headers.set("origin", origin);
  return new NextRequest(new Request(url, { method, headers }));
}

async function expectBlocked(request: NextRequest) {
  const res = await proxy(request);
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: "Solicitud no permitida desde este origen.", code: "origen-no-permitido" });
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(updateSession).not.toHaveBeenCalled();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_APP_MODE", "real");
  vi.stubEnv("AUTH_SECURITY_ENABLED", "false");
  vi.mocked(updateSession).mockResolvedValue("token");
});

describe("Origin permitido", () => {
  it.each([
    ["POST", HOST, `${HOST}/api/finance/transactions`],
    ["PATCH", HOST, `${HOST}/api/finance/transactions/${UUID}`],
    ["DELETE", HOST, `${HOST}/api/finance/accounts/${UUID}`],
    ["POST", "http://localhost:3000", "http://localhost:3000/api/finance/reset"],
    ["DELETE", "http://localhost:3000", `http://localhost:3000/api/finance/budgets/${UUID}`],
  ])("%s con Origin propio sigue su curso (%s)", async (method, origin, url) => {
    const res = await proxy(req(method, url, origin));
    expect(res.status).toBe(200);
    expect(updateSession).toHaveBeenCalledTimes(1);
  });

  it("ningún dominio fijo es de confianza: el antiguo de producción da 403", async () => {
    await expectBlocked(req("POST", "http://localhost:3000/api/finance/accounts", "https://kosmos.example.com"));
  });
});

describe("Origin rechazado en escrituras", () => {
  const url = `${HOST}/api/finance/accounts`;
  it.each([
    ["ajeno", "https://evil.example"],
    ["null", "null"],
    ["esquema distinto", "http://kosmos.example"],
    ["puerto distinto", "https://kosmos.example:8443"],
    ["sufijo", "https://kosmos.example.evil.com"],
    ["prefijo", "https://evilkosmos.example"],
    ["dominio padre", "https://example"],
    ["barra final", `${HOST}/`],
    ["mayúsculas", "HTTPS://KOSMOS.EXAMPLE"],
  ])("403 con Origin %s", async (_name, origin) => {
    await expectBlocked(req("POST", url, origin));
  });

  it("403 sin Origin, en cualquier método de escritura", async () => {
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) await expectBlocked(req(method, url));
  });

  it("el método en minúsculas no esquiva la guardia", async () => {
    await expectBlocked(req("patch", url, "https://evil.example"));
  });

  it("una ruta con punto en el segmento también se valida", async () => {
    await expectBlocked(req("DELETE", `${HOST}/api/finance/transactions/a.b`, "https://evil.example"));
  });

  it("también valida /api/auth/*", async () => {
    await expectBlocked(req("POST", `${HOST}/api/auth/activity`, "https://evil.example"));
  });
});

describe("lecturas y cron", () => {
  it.each(["GET", "HEAD", "OPTIONS"])("%s con Origin ajeno no se rechaza", async (method) => {
    expect((await proxy(req(method, `${HOST}/api/finance/snapshot`, "https://evil.example"))).status).not.toBe(403);
  });

  it("el cron POST /fx/sync pasa sin Origin (lo protege su Bearer)", async () => {
    const res = await proxy(req("POST", `${HOST}/api/finance/fx/sync`, null, { authorization: "Bearer x" }));
    expect(res.status).toBe(200);
    expect(updateSession).not.toHaveBeenCalled();
  });

  it("la exención es solo POST: PATCH y DELETE a /fx/sync sin Origin dan 403", async () => {
    await expectBlocked(req("PATCH", `${HOST}/api/finance/fx/sync`));
    await expectBlocked(req("DELETE", `${HOST}/api/finance/fx/sync`));
  });
});

describe("ninguna escritura de /api queda sin proteger", () => {
  const apiDir = join(process.cwd(), "src/app/api");
  const files = (readdirSync(apiDir, { recursive: true }) as string[]).filter((f) => /(^|[\\/])route\.ts$/.test(f));
  const pairs: { method: string; path: string; file: string }[] = [];
  for (const file of files) {
    const source = readFileSync(join(apiDir, file), "utf8");
    const route = `/api/${file.replace(/\\/g, "/").replace(/\/?route\.ts$/, "")}`.replace(/\/$/, "");
    for (const m of source.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(POST|PUT|PATCH|DELETE)\b/g)) {
      pairs.push({ method: m[1], path: route, file });
    }
  }

  it("encuentra las rutas (suelo de sanidad)", () => {
    expect(files.length).toBeGreaterThanOrEqual(20);
    expect(pairs.length).toBeGreaterThanOrEqual(25);
  });

  it("ningún route.ts reexporta métodos que la búsqueda no vería", () => {
    for (const file of files) {
      expect(readFileSync(join(apiDir, file), "utf8"), file).not.toMatch(/export\s*\{|export\s*\*/);
    }
  });

  it("toda escritura sin Origin da 403, salvo el cron", async () => {
    const unblocked: string[] = [];
    for (const { method, path } of pairs) {
      for (const concrete of [path.replace(/\[\w+\]/g, UUID), path.replace(/\[\w+\]/g, "a.b")]) {
        vi.mocked(updateSession).mockClear();
        const res = await proxy(req(method, `${HOST}${concrete}`, "https://evil.example"));
        if (res.status !== 403) unblocked.push(`${method} ${concrete}`);
      }
    }
    expect([...new Set(unblocked.map((u) => u.replace(`${UUID}`, "[id]")))]).toEqual(["POST /api/finance/fx/sync"]);
  });

  it("el cron exento se autentica por sí mismo con CRON_SECRET", () => {
    const source = readFileSync(join(apiDir, "finance/fx/sync/route.ts"), "utf8");
    expect(source).toContain("CRON_SECRET");
    expect(source).toMatch(/status:\s*401/);
  });
});
