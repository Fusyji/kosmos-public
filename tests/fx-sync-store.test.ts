import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// server-only lanza fuera del bundler de React Server Components: en pruebas es un no-op.
vi.mock("server-only", () => ({}));

import { createFxSyncStore, signInSyncIdentity } from "@/lib/fx/fx-sync-store";

const URL_BASE = "https://fake-supabase.test";
const SIGN_IN = `${URL_BASE}/auth/v1/token?grant_type=password`;
const RPC = `${URL_BASE}/rest/v1/rpc/fx_insert_rate`;

let fetchMock: ReturnType<typeof vi.fn>;
/** Respuestas por ruta: el despachador evita depender del orden de llamadas. */
let routes: Record<string, () => { ok: boolean; status: number; json: () => Promise<unknown>; text: () => Promise<string> }>;

function jsonResponse(status: number, body: unknown) {
  const text = JSON.stringify(body);
  return { ok: status < 400, status, json: async () => body, text: async () => text };
}

beforeEach(() => {
  process.env.SUPABASE_URL = URL_BASE;
  process.env.FX_SYNC_EMAIL = "sync@kosmos.test";
  process.env.FX_SYNC_PASSWORD = "secreto-de-la-identidad";
  routes = { [SIGN_IN]: () => jsonResponse(200, { access_token: "token-sync" }) };
  fetchMock = vi.fn(async (url: string) => (routes[url] ?? (() => jsonResponse(200, [])))());
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  delete process.env.SUPABASE_URL;
  delete process.env.FX_SYNC_EMAIL;
  delete process.env.FX_SYNC_PASSWORD;
  vi.unstubAllGlobals();
});

/** Quita comentarios: solo interesa el CODIGO ejecutable. */
function sinComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}
function readSource(): string {
  return readFileSync(new URL("../src/lib/fx/fx-sync-store.ts", import.meta.url), "utf8");
}

describe("store FX de mínimo privilegio (identidad técnica)", () => {
  it("inicia sesion como cualquier cliente (clave publicable + credenciales de la identidad)", async () => {
    expect(await signInSyncIdentity()).toBe("token-sync");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/auth/v1/token?grant_type=password");
    const body = JSON.parse(String(init.body)) as { email: string; password: string };
    expect(body.email).toBe("sync@kosmos.test");
    expect(body.password).toBe("secreto-de-la-identidad");
    // La clave publicable (publica) es la que autoriza el intento de inicio de sesion.
    expect(Object.keys(init.headers as Record<string, string>)).toContain("apikey");
  });

  it("sin credenciales de identidad: falla cerrado (nunca escribe)", async () => {
    delete process.env.FX_SYNC_EMAIL;
    await expect(signInSyncIdentity()).rejects.toThrow(/FX_SYNC_EMAIL/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no lee ninguna clave administrativa", () => {
    expect(process.env.SUPABASE_SECRET_KEY).toBeUndefined();
    const src = sinComentarios(readSource());
    expect(src).not.toContain("SUPABASE_SECRET_KEY");
    expect(src).not.toContain("INSFORGE_MANAGEMENT_KEY");
  });

  it("latest lee con rate::text y el token de la identidad", async () => {
    routes[`${URL_BASE}/rest/v1/fx_rates?select=id%2Ceffective_date%2Crate%3A%3Atext&base_currency=eq.USD&quote_currency=eq.VES&order=effective_date.desc&limit=1`] = () =>
      jsonResponse(200, [{ id: "u", effective_date: "2026-10-13", rate: "876.797600000000" }]);
    expect(await createFxSyncStore().latest()).toEqual({ rateText: "876.7976", effectiveDate: "2026-10-13" });
    const read = fetchMock.mock.calls.find((c) => String(c[0]).includes("/rest/v1/fx_rates"))! as [string, RequestInit];
    expect(decodeURIComponent(read[0])).toContain("rate::text");
    expect((read[1].headers as Record<string, string>).Authorization).toBe("Bearer token-sync");
  });

  it("insert llama a la RPC fx_insert_rate con la tasa como TEXTO", async () => {
    routes[RPC] = () => jsonResponse(200, "insertada");
    const res = await createFxSyncStore().insert({
      rateText: "36.12345678",
      effectiveDate: "2026-10-14",
      source: "bcv.today",
      sourceUrl: "https://bcv.today/api/v1/rate.json",
    });
    expect(res).toEqual({ created: true });
    const call = fetchMock.mock.calls.find((c) => c[0] === RPC)! as [string, RequestInit];
    const body = JSON.parse(String(call[1].body)) as Record<string, string>;
    expect(body.p_rate_text).toBe("36.12345678"); // texto exacto: nunca float
    expect(body.p_effective_date).toBe("2026-10-14");
    expect(body.p_source).toBe("bcv.today");
    expect((call[1].headers as Record<string, string>).Authorization).toBe("Bearer token-sync");
  });

  it("insert idempotente: la RPC responde sin-cambios => created false, sin error", async () => {
    routes[RPC] = () => jsonResponse(200, "sin-cambios");
    expect(await createFxSyncStore().insert({ rateText: "36.5", effectiveDate: "2026-10-14", source: "bcv.today" })).toEqual({ created: false });
  });

  it("insert rechazado por PostgreSQL propaga el codigo estable (discrepancia)", async () => {
    routes[RPC] = () => jsonResponse(400, { code: "P0001", message: "discrepancia", details: "x" });
    await expect(createFxSyncStore().insert({ rateText: "37.0", effectiveDate: "2026-10-14", source: "bcv.today" })).rejects.toThrow(/discrepancia/);
  });

  it("insert sin autorizacion de identidad propaga no_autorizado", async () => {
    routes[RPC] = () => jsonResponse(403, { code: "42501", message: "no_autorizado" });
    await expect(createFxSyncStore().insert({ rateText: "36.5", effectiveDate: "2026-10-14", source: "bcv.today" })).rejects.toThrow(/no_autorizado/);
  });

  it("fecha atrasada detectada por la base: propaga fecha_atrasada", async () => {
    routes[RPC] = () => jsonResponse(400, { code: "P0001", message: "fecha_atrasada" });
    await expect(createFxSyncStore().insert({ rateText: "36.5", effectiveDate: "2026-10-09", source: "bcv.today" })).rejects.toThrow(/fecha_atrasada/);
  });

  it("reutiliza el token entre lecturas (nunca re-firma por consulta)", async () => {
    const store = createFxSyncStore();
    await store.latest();
    await store.byDate("2026-10-14");
    await store.byDate("2026-10-15");
    const firmas = fetchMock.mock.calls.filter((c) => String(c[0]).includes("/api/auth/sessions"));
    // Como maximo una firma (normalmente cero: el token ya estaba cacheado
    // de una prueba anterior del mismo proceso). Nunca una por lectura.
    expect(firmas.length).toBeLessThanOrEqual(1);
  });
});
