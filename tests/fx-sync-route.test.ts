import { readFileSync } from "node:fs";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fx/fx-sync-store", () => ({
  createFxSyncStore: vi.fn(() => ({
    latest: async () => null,
    byDate: async () => null,
    insert: async () => ({ created: true }),
  })),
}));

vi.mock("@/lib/fx/fx-sync", () => ({
  runFxSync: vi.fn(async () => ({
    ok: true,
    action: "sin-cambios",
    effectiveDate: "2026-10-13",
    rateText: "876.7976",
    usedProvider: null,
    providers: [],
    motivo: null,
  })),
}));

import { GET, POST } from "@/app/api/finance/fx/sync/route";
import { runFxSync } from "@/lib/fx/fx-sync";

const mockedRun = vi.mocked(runFxSync);

const SYNC_URL = "http://x/api/finance/fx/sync";

function authorizedRequest(method = "GET", secret?: string): Request {
  return new Request(SYNC_URL, {
    method,
    headers: secret === undefined ? {} : { authorization: `Bearer ${secret}` },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = "secreto-de-prueba-123";
  process.env.FX_SYNC_EMAIL = "sync@kosmos.test";
  process.env.FX_SYNC_PASSWORD = "secreto-de-la-identidad";
});

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.FX_SYNC_EMAIL;
  delete process.env.FX_SYNC_PASSWORD;
});

describe("endpoint de sincronizacion FX", () => {
  it("sin CRON_SECRET configurado falla cerrado (503), nunca sincroniza", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(authorizedRequest("GET", "secreto-de-prueba-123"));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("cron-no-configurado");
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("sin cabecera de autorizacion responde 401", async () => {
    const res = await GET(authorizedRequest());
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("no-autorizado");
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("con secreto incorrecto responde 401 (un usuario normal no puede forzar el sync)", async () => {
    const res = await GET(authorizedRequest("GET", "otro-secreto"));
    expect(res.status).toBe(401);
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("con formato distinto de Bearer responde 401", async () => {
    const res = await GET(new Request(SYNC_URL, { headers: { authorization: "Basic secreto-de-prueba-123" } }));
    expect(res.status).toBe(401);
  });

  it("con CRON_SECRET correcto ejecuta la sincronizacion (GET)", async () => {
    const res = await GET(authorizedRequest("GET", "secreto-de-prueba-123"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.action).toBe("sin-cambios");
    expect(body).toHaveProperty("usedProvider");
    expect(mockedRun).toHaveBeenCalledTimes(1);
  });

  it("sin identidad tecnica configurada: falla cerrado (503), nunca cae a credencial admin", async () => {
    delete process.env.FX_SYNC_PASSWORD;
    const res = await GET(authorizedRequest("GET", "secreto-de-prueba-123"));
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("identidad-no-configurada");
    expect(mockedRun).not.toHaveBeenCalled();
  });

  it("POST tambien acepta el secreto (mismo handler idempotente)", async () => {
    const res = await POST(authorizedRequest("POST", "secreto-de-prueba-123"));
    expect(res.status).toBe(200);
    expect(mockedRun).toHaveBeenCalledTimes(1);
  });

  it("la respuesta jamas incluye secretos ni credenciales", async () => {
    const res = await GET(authorizedRequest("GET", "secreto-de-prueba-123"));
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("secreto-de-prueba-123");
    expect(text).not.toContain("secreto-de-la-identidad");
    expect(text).not.toContain("INSFORGE_API_KEY");
  });

  it("el codigo de la ruta no referencia ninguna clave administrativa", () => {
    const src = readFileSync(new URL("../src/app/api/finance/fx/sync/route.ts", import.meta.url), "utf8");
    expect(src).not.toContain("INSFORGE_API_KEY");
    expect(src).not.toContain("INSFORGE_MANAGEMENT_KEY");
    expect(src).not.toContain("fx-admin-store");
  });
});
