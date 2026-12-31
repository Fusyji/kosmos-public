import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/finance-server", () => ({
  requireFinanceClient: vi.fn(),
  repoErrorResponse: vi.fn(async () => {
    const { NextResponse } = await import("next/server");
    return NextResponse.json({ error: "x", code: "no-disponible" }, { status: 502 });
  }),
}));

import { requireFinanceClient } from "@/lib/finance-server";
import { GET as latestGET } from "@/app/api/finance/fx/latest/route";
import { GET as historyGET } from "@/app/api/finance/fx/history/route";
import { GET as referenceGET } from "@/app/api/finance/fx/reference/route";
import { buildReference } from "@/lib/fx/reference";

const mockedRequire = vi.mocked(requireFinanceClient);
const USER = {
  user: {
    id: "u",
    email: "a@b.c",
    metadata: null,
    emailVerified: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    profile: null,
  },
};

function fxClient(rows: Record<string, unknown>[]) {
  return {
    from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(() => ({
                limit: vi.fn(async () => ({ data: rows, error: null })),
              })),
            })),
          })),
        })),
      })),
  };
}

const ROW = (rate: unknown, date: string) => ({
  rate,
  effective_date: date,
  published_at: null,
  source: "BCV",
  verification_method: "manual-operador",
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("BFF tasas (fetch simulado)", () => {
  it("sin sesion responde 401", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    expect((await latestGET(new Request("http://x/api/finance/fx/latest"))).status).toBe(401);
    expect((await historyGET(new Request("http://x/api/finance/fx/history"))).status).toBe(401);
  });

  it("par distinto de USD/VES responde 400", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: fxClient([]) as never });
    const res = await latestGET(new Request("http://x/api/finance/fx/latest?base=EUR&quote=VES"));
    expect(res.status).toBe(400);
  });

  it("KOSMOS usa America/Caracas para la vigencia, no UTC", async () => {
    const { todayCaracas } = await import("@/lib/fx/fx-dates");
    // 02:00 UTC = 22:00 del dia anterior en Caracas (UTC-4).
    expect(todayCaracas(new Date("2026-10-12T02:00:00Z"))).toBe("2026-10-11");
    expect(todayCaracas(new Date("2026-10-12T04:00:01Z"))).toBe("2026-10-12");
  });

  it("no adelanta la referencia de mañana cuando UTC ya cambió de día", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-26T02:00:00Z"));
      mockedRequire.mockResolvedValue({
        ...USER,
        client: fxClient([ROW("887", "2026-10-26"), ROW("886", "2026-10-23")]) as never,
      });
      const body = await (await latestGET(new Request("http://x/api/finance/fx/latest"))).json();
      expect(body.status).toBe("vigente");
      expect(body.effectiveDate).toBe("2026-10-23");
      expect(body.rate).toBe("886");
      expect(body.next).toEqual({ rate: "887", effectiveDate: "2026-10-26" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("vigente con 8 decimales y proxima futura", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const future = "2099-05-05";
    mockedRequire.mockResolvedValue({
      ...USER,
      client: fxClient([ROW("36.12345678", future), ROW("36.5", today)]) as never,
    } as never);
    const res = await latestGET(new Request(`http://x/api/finance/fx/latest?at=${today}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("vigente");
    expect(body.rate).toBe("36.5");
    expect(body.next).toEqual({ rate: "36.12345678", effectiveDate: future });
  });

  it("solo futura responde futura; sin filas responde ausente", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: fxClient([ROW("40", "2099-05-05")]) as never });
    const only = await latestGET(new Request("http://x/api/finance/fx/latest?at=2026-06-01"));
    expect((await only.json()).status).toBe("futura");
    mockedRequire.mockResolvedValue({ ...USER, client: fxClient([]) as never });
    const none = await latestGET(new Request("http://x/api/finance/fx/latest"));
    const body = await none.json();
    expect(body.status).toBe("ausente");
    expect(body.rate).toBeNull();
  });

  it("vigente antigua se marca desactualizada (nunca cero ficticio)", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: fxClient([ROW("30", "2020-01-01")]) as never });
    const body = await (await latestGET(new Request("http://x/api/finance/fx/latest?at=2026-06-01"))).json();
    expect(body.status).toBe("desactualizada");
    expect(body.rate).toBe("30");
  });

  it("historial respeta limite y normaliza numericos", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: fxClient([ROW(36.5, "2026-01-01")]) as never });
    const body = await (await historyGET(new Request("http://x/api/finance/fx/history?limit=5"))).json();
    expect(body.rates).toHaveLength(1);
    expect(body.rates[0].rate).toBe("36.5");
  });
});

// ---------- MULTIMONEDA 01B: consulta histórica para el formulario ----------

/** Cadena exacta de la ruta: from().select().eq().eq().lte().order().limit(). */
function refClient(rows: Record<string, unknown>[]) {
  const limit = vi.fn(async () => ({ data: rows, error: null }));
  const order = vi.fn(() => ({ limit }));
  const lte = vi.fn(() => ({ order }));
  const eq2 = vi.fn(() => ({ lte }));
  const eq1 = vi.fn(() => ({ eq: eq2 }));
  const select = vi.fn(() => ({ eq: eq1 }));
  const from = vi.fn(() => ({ select }));
  return { client: { from }, spies: { from, select, eq1, eq2, lte, order, limit } };
}

const REF_UUID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
const REF_ROW = (rate: unknown, date: string) => ({
  id: REF_UUID, rate, effective_date: date, published_at: "2026-01-01T12:00:00Z",
  source: "BCV", verification_method: "manual-operador",
});

describe("BFF referencia histórica /fx/reference (fetch simulado)", () => {
  it("sin sesion responde 401", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    expect((await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).status).toBe(401);
  });

  it("fecha no valida responde 400 (formato, fecha irreal o inexistente)", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: refClient([]).client as never });
    for (const bad of ["ayer", "2026-13-45", "2026-2-1"]) {
      expect((await referenceGET(new Request(`http://x/api/finance/fx/reference?at=${bad}`))).status, bad).toBe(400);
    }
  });

  it("at lejano se recorta a mañana (el tope del propio guardado de movimientos)", async () => {
    const rc = refClient([]);
    mockedRequire.mockResolvedValue({ ...USER, client: rc.client as never });
    const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2999-12-31"))).json();
    const manana = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect(b.at).toBe(manana); // nunca se consulta más allá de mañana
    expect(rc.spies.lte).toHaveBeenCalledWith("effective_date", manana);
  });

  it("consulta estricta effective_date <= at, orden descendente y limite 1 (nunca futura)", async () => {
    const rc = refClient([REF_ROW("40", "2026-05-31")]);
    mockedRequire.mockResolvedValue({ ...USER, client: rc.client as never });
    const res = await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"));
    expect(res.status).toBe(200);
    expect(rc.spies.eq1).toHaveBeenCalledWith("base_currency", "USD");
    expect(rc.spies.eq2).toHaveBeenCalledWith("quote_currency", "VES");
    expect(rc.spies.lte).toHaveBeenCalledWith("effective_date", "2026-06-01"); // <=, jamás >
    expect(rc.spies.order).toHaveBeenCalledWith("effective_date", { ascending: false });
    expect(rc.spies.limit).toHaveBeenCalledWith(1);
  });

  it("disponible con la fecha exacta: valor, procedencia y compatible", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: refClient([REF_ROW("876.7976", "2026-06-01")]).client as never });
    const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).json();
    expect(b).toEqual({
      status: "disponible", at: "2026-06-01", id: REF_UUID, rate: "876.7976",
      effectiveDate: "2026-06-01", publishedAt: "2026-01-01T12:00:00Z",
      source: "BCV", verificationMethod: "manual-operador", stale: false, compatible: true,
    });
  });

  it("avisa si la referencia es de una fecha ANTERIOR a la operacion", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: refClient([REF_ROW("40", "2026-01-01")]).client as never });
    const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).json();
    expect(b.status).toBe("disponible");
    expect(b.stale).toBe(true); // 2026-01-01 anterior a 2026-06-01
    expect(b.effectiveDate).toBe("2026-01-01");
  });

  it("sin registro previo responde ausente: jamas inventa una cotizacion", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: refClient([]).client as never });
    const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).json();
    expect(b.status).toBe("ausente");
    expect(b.rate).toBeNull();
    expect(b.id).toBeNull();
  });

  it("tasa con >8 decimales significativos: incompatible con el valor COMPLETO, sin redondear", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: refClient([REF_ROW("876.7976123456", "2026-05-31")]).client as never });
    const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).json();
    expect(b.status).toBe("disponible");
    expect(b.compatible).toBe(false);
    expect(b.rate).toBe("876.7976123456"); // informada entera: nada de redondeo silencioso
  });

  it("el relleno de NUMERIC(30,12) no es precision: sigue siendo compatible", async () => {
    mockedRequire.mockResolvedValue({ ...USER, client: refClient([REF_ROW("876.797600000000", "2026-05-31")]).client as never });
    const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).json();
    expect(b.compatible).toBe(true);
    expect(b.rate).toBe("876.797600000000"); // el texto guardado, sin tocar
  });

  it("registro corrupto (tasa no valida o cero) no se ofrece: ausente", async () => {
    for (const bad of ["0", "-5", "abc"]) {
      mockedRequire.mockResolvedValue({ ...USER, client: refClient([REF_ROW(bad, "2026-05-31")]).client as never });
      const b = await (await referenceGET(new Request("http://x/api/finance/fx/reference?at=2026-06-01"))).json();
      expect(b.status, bad).toBe("ausente");
    }
  });

  it("buildReference mapea fila y ausencia de forma pura", () => {
    expect(buildReference(null, "2026-06-01").status).toBe("ausente");
    const ok = buildReference(
      { id: REF_UUID, rate: "40.5", effectiveDate: "2026-05-01", publishedAt: null, source: "BCV", verificationMethod: "manual-operador" },
      "2026-06-01",
    );
    expect(ok).toMatchObject({ status: "disponible", rate: "40.5", stale: true, compatible: true, verificationMethod: "manual-operador" });
  });
});
