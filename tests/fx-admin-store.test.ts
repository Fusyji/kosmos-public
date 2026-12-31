import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// server-only lanza fuera del bundler de React Server Components: en pruebas es un no-op.
vi.mock("server-only", () => ({}));

import { createFxAdminStore, parseStoredRateText } from "@/lib/fx/fx-admin-store";

const URL_BASE = "https://fake-supabase.test";

let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status < 400,
    status,
    text: async () => JSON.stringify(body),
  };
}

beforeEach(() => {
  process.env.SUPABASE_URL = URL_BASE;
  process.env.SUPABASE_SECRET_KEY = "clave-admin-de-prueba";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  vi.unstubAllGlobals();
});

describe("store administrativo fx_rates (REST)", () => {
  it("latest lee con rate::text y recorta los ceros del NUMERIC(30,12)", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [{ id: "u", effective_date: "2026-10-13", rate: "876.797600000000" }]));
    const latest = await createFxAdminStore().latest();
    expect(latest).toEqual({ rateText: "876.7976", effectiveDate: "2026-10-13" });
    const called = String(fetchMock.mock.calls[0][0]);
    expect(called).toContain("/rest/v1/fx_rates");
    expect(decodeURIComponent(called)).toContain("rate::text");
    expect(decodeURIComponent(called)).toContain("order=effective_date.desc");
  });

  it("sin filas devuelve null (no inventa tasa)", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []));
    expect(await createFxAdminStore().latest()).toBeNull();
  });

  it("byDate filtra por fecha valor y devuelve null si no existe", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []));
    expect(await createFxAdminStore().byDate("2026-10-14")).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).toContain("effective_date=eq.2026-10-14");
  });

  it("byDate con formato invalido no consulta (defensa en profundidad)", async () => {
    expect(await createFxAdminStore().byDate("14/10/2026")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("insert solo toca fx_rates, con tasa como TEXTO y procedencia automatico-tercero", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, []));
    const res = await createFxAdminStore().insert({ rateText: "36.12345678", effectiveDate: "2026-10-13", source: "bcv.today", sourceUrl: "https://bcv.today/api/v1/rate.json" });
    expect(res).toEqual({ created: true });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${URL_BASE}/rest/v1/fx_rates`);
    expect(init.method).toBe("POST");
    const body = JSON.parse(String(init.body)) as Record<string, string>[];
    expect(body[0].rate).toBe("36.12345678"); // texto exacto: nunca float
    expect(body[0].verification_method).toBe("automatico-tercero");
    expect(body[0].effective_date).toBe("2026-10-13");
    expect(body[0].base_currency).toBe("USD");
    expect(body[0].quote_currency).toBe("VES");
  });

  it("insert duplicado (409) se trata como idempotencia, no error", async () => {
    fetchMock.mockResolvedValue(jsonResponse(409, { message: "duplicate key value violates unique constraint" }));
    const res = await createFxAdminStore().insert({ rateText: "36.5", effectiveDate: "2026-10-13", source: "bcv.today" });
    expect(res).toEqual({ created: false });
  });

  it("insert con error del servidor lanza (la escritura falla ruidosamente, nunca en silencio)", async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { message: "boom" }));
    await expect(createFxAdminStore().insert({ rateText: "36.5", effectiveDate: "2026-10-13", source: "bcv.today" })).rejects.toThrow(/HTTP 500/);
  });

  it("sin clave administrativa configurada: falla cerrado (no escribe)", async () => {
    delete process.env.SUPABASE_SECRET_KEY;
    await expect(createFxAdminStore().latest()).rejects.toThrow(/SUPABASE_SECRET_KEY/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("jamas escribe en tablas financieras que no sean fx_rates", async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, []));
    await createFxAdminStore().insert({ rateText: "36.5", effectiveDate: "2026-10-13", source: "bcv.today" });
    const url = String(fetchMock.mock.calls[0][0]);
    for (const tabla of ["accounts", "transactions", "budgets", "investments", "categories", "settings"]) {
      expect(url).not.toContain(tabla);
    }
  });
});

describe("parseStoredRateText", () => {
  it("recorta ceros del NUMERIC de Postgres sin pasar por float", () => {
    expect(parseStoredRateText("876.797600000000")).toBe("876.7976");
    expect(parseStoredRateText("36.500000000000")).toBe("36.5");
    expect(parseStoredRateText("36")).toBe("36");
  });

  it("rechaza precision fuera del dominio, cero, coma y floats del wire", () => {
    expect(parseStoredRateText("36.123456789")).toBeNull(); // 9 decimales
    expect(parseStoredRateText("0.000000000000")).toBeNull();
    expect(parseStoredRateText("876,7976")).toBeNull();
    expect(parseStoredRateText(876.7976)).toBeNull(); // el wire nunca entrega float por el camino de texto
    expect(parseStoredRateText(null)).toBeNull();
  });
});
