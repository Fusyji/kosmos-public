import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/finance-server", async () => {
  // Solo requireFinanceClient se suplanta; el mapeo de errores es el real.
  const { mapRepoError, repoHttpStatus, toRepoHttp } = await import("@/repositories/transport");
  const { NextResponse } = await import("next/server");
  return {
    requireFinanceClient: vi.fn(),
    toRepoHttp,
    repoErrorResponse: vi.fn((error: unknown) => {
      const { status, code, message } = toRepoHttp(error);
      const repo = mapRepoError(status, code, message);
      return NextResponse.json({ error: repo.message, code: repo.code }, { status: repoHttpStatus(repo.code) });
    }),
  };
});

import { requireFinanceClient } from "@/lib/finance-server";
import { GET as snapshotGET } from "@/app/api/finance/snapshot/route";
import { GET as accountsGET, POST as accountsPOST } from "@/app/api/finance/accounts/route";
import { POST as txPOST } from "@/app/api/finance/transactions/route";
import { DELETE as txIdDELETE, PATCH as txIdPATCH } from "@/app/api/finance/transactions/[id]/route";
import { DELETE as invIdDELETE, PATCH as invIdPATCH } from "@/app/api/finance/investments/[id]/route";
import { DELETE as budIdDELETE, PATCH as budIdPATCH } from "@/app/api/finance/budgets/[id]/route";
import { POST as budPOST } from "@/app/api/finance/budgets/route";

const mockedRequire = vi.mocked(requireFinanceClient);

function sdkClient(stubs: Record<string, unknown>) {
  return {
    rpc: vi.fn(async (fn: string) => {
        if (!(fn in stubs)) throw new Error("rpc no simulado: " + fn);
        return stubs[fn];
      }),
      from: vi.fn(() => ({
        select: vi.fn(async () => ({ data: [], error: null })),
        insert: vi.fn(() => ({ select: vi.fn(async () => ({ data: [{ id: "x" }], error: null })) })),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({ select: vi.fn(async () => ({ data: [{ id: "x" }], error: null })) })),
        })),
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({ select: vi.fn(async () => ({ data: [{ id: "x" }], error: null })) })),
        })),
      })),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("BFF finanzas: exige sesion (sin importar el proxy)", () => {
  it("snapshot sin sesion responde 401", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    const res = await snapshotGET();
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe("no-auth");
  });

  it("accounts sin sesion responde 401 en GET y POST", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    expect((await accountsGET()).status).toBe(401);
    expect(
      (await accountsPOST(new Request("http://x/", { method: "POST", body: "{}" }))).status
    ).toBe(401);
  });

  it("snapshot con sesion devuelve el payload crudo (conversion unica en cliente)", async () => {
    const wire = {
      accounts: [{ id: "a1", name: "B", type: "bank", currency: "USD", openingBalance: "10" }],
      categories: [],
      transactions: [],
      investments: [],
      budgets: [],
      settings: { mainCurrency: "USD", hideAmounts: false },
    };
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: sdkClient({ get_snapshot: { data: wire, error: null } }),
    } as never);
    const res = await snapshotGET();
    expect(res.status).toBe(200);
    const body = await res.json();
    // Sin convertir: el servidor entrega el wire tal cual.
    expect(body.accounts[0].openingBalance).toBe("10");
  });

  it("crear cuenta invalida responde 400 sin tocar el SDK", async () => {
    const client = sdkClient({});
    mockedRequire.mockResolvedValue({ user: { id: "u", email: "a@b.c" }, client } as never);
    const res = await accountsPOST(
      new Request("http://x/", { method: "POST", body: JSON.stringify({ name: "x" }) })
    );
    expect(res.status).toBe(400);
    expect(client.from).not.toHaveBeenCalled();
  });

  it("movimientos sin sesion responden 401", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    const tx = { id: "t", type: "expense", date: "2026-10-11", amount: 1, accountId: "a", categoryId: "c" };
    expect((await txPOST(new Request("http://x/", { method: "POST", body: JSON.stringify({ tx }) }))).status).toBe(401);
    expect(
      (await txIdPATCH(new Request("http://x/", { method: "PATCH", body: JSON.stringify({ tx }) }), { params: Promise.resolve({ id: "t" }) })).status
    ).toBe(401);
    expect((await txIdDELETE(new Request("http://x/", { method: "DELETE" }), { params: Promise.resolve({ id: "t" }) })).status).toBe(401);
  });

  it("editar con id distinto responde 400 y version invalida tambien", async () => {
    const client = sdkClient({});
    mockedRequire.mockResolvedValue({ user: { id: "u", email: "a@b.c" }, client } as never);
    const tx = { id: "t", type: "expense", date: "2026-10-11", amount: 1, accountId: "a", categoryId: "c" };
    const badId = await txIdPATCH(
      new Request("http://x/", { method: "PATCH", body: JSON.stringify({ tx }) }),
      { params: Promise.resolve({ id: "otro" }) }
    );
    expect(badId.status).toBe(400);
    const badVer = await txIdPATCH(
      new Request("http://x/", { method: "PATCH", body: JSON.stringify({ tx, expectedVersion: "abc" }) }),
      { params: Promise.resolve({ id: "t" }) }
    );
    expect(badVer.status).toBe(400);
    expect(client.from).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("error not_found de la RPC se traduce a 404 seguro", async () => {
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: {
        rpc: vi.fn(async () => ({ data: null, error: { message: "not_found", code: "P0001" } })),
      },
    } as never);
    const tx = { id: "t", type: "expense", date: "2026-10-11", amount: 1, accountId: "a", categoryId: "c" };
    const res = await txPOST(new Request("http://x/", { method: "POST", body: JSON.stringify({ tx }) }));
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.code).toBe("no-encontrado");
  });

  it("inversiones sin sesion responden 401 y presupuestos duplicados mapean a validacion", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    expect(
      (await invIdDELETE(new Request("http://x/", { method: "DELETE" }), { params: Promise.resolve({ id: "i" }) })).status
    ).toBe(401);
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: {
        from: vi.fn(() => ({
            insert: vi.fn(() => ({
              select: vi.fn(async () => ({ data: null, error: { code: "23505", message: "duplicado" } })),
            })),
          })),
      },
    } as never);
    const dup = await budPOST(
      new Request("http://x/", { method: "POST", body: JSON.stringify({ id: "b", categoryId: "c", currency: "USD", limit: 10 }) })
    );
    expect(dup.status).toBe(400);
    expect((await dup.json()).code).toBe("validacion");
  });

  it("editar inversion sincroniza la valoracion de hoy via RPC", async () => {
    const rpc = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const client = {
      rpc,
        from: vi.fn((table: string) => {
          if (table === "investments") {
            return {
              update: vi.fn(() => ({
                eq: vi.fn(() => ({ select: vi.fn(async () => ({ data: [{ id: "i" }], error: null })) })),
              })),
            };
          }
          return {
            select: vi.fn(() => ({
              eq: vi.fn(async () => ({ data: [{ date: "2020-01-01", value: 1 }], error: null })),
            })),
          };
        }),
    };
    mockedRequire.mockResolvedValue({ user: { id: "u", email: "a@b.c" }, client } as never);
    const today = new Date().toISOString().slice(0, 10);
    const res = await invIdPATCH(
      new Request("http://x/", {
        method: "PATCH",
        body: JSON.stringify({ id: "i", name: "ETF", kind: "etf", currency: "USD", currentValue: 9, valuations: [{ date: today, value: 9 }] }),
      }),
      { params: Promise.resolve({ id: "i" }) }
    );
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      "add_valuation",
      expect.objectContaining({ p_investment_id: "i", p_date: today, p_value: "9" })
    );
  });

  it("editar inversion sin cambios de hoy no llama a la RPC", async () => {
    const rpc = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const today = new Date().toISOString().slice(0, 10);
    const client = {
      rpc,
        from: vi.fn((table: string) => {
          if (table === "investments") {
            return {
              update: vi.fn(() => ({
                eq: vi.fn(() => ({ select: vi.fn(async () => ({ data: [{ id: "i" }], error: null })) })),
              })),
            };
          }
          return {
            select: vi.fn(() => ({
              eq: vi.fn(async () => ({ data: [{ date: today, value: 9 }], error: null })),
            })),
          };
        }),
    };
    mockedRequire.mockResolvedValue({ user: { id: "u", email: "a@b.c" }, client } as never);
    const res = await invIdPATCH(
      new Request("http://x/", {
        method: "PATCH",
        body: JSON.stringify({ id: "i", name: "ETF", kind: "etf", currency: "USD", currentValue: 9, valuations: [{ date: today, value: 9 }] }),
      }),
      { params: Promise.resolve({ id: "i" }) }
    );
    expect(res.status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("eliminar inversion y presupuesto devuelve ok cuando existen", async () => {
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: {
        from: vi.fn(() => ({
            delete: vi.fn(() => ({
              eq: vi.fn(() => ({ select: vi.fn(async () => ({ data: [{ id: "x" }], error: null })) })),
            })),
          })),
      },
    } as never);
    const ri = await invIdDELETE(new Request("http://x/", { method: "DELETE" }), { params: Promise.resolve({ id: "i" }) });
    expect(ri.status).toBe(200);
    const rb = await budIdDELETE(new Request("http://x/", { method: "DELETE" }), { params: Promise.resolve({ id: "b" }) });
    expect(rb.status).toBe(200);
  });

  it("editar presupuesto ajeno responde 404", async () => {
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: {
        from: vi.fn(() => ({
            update: vi.fn(() => ({
              eq: vi.fn(() => ({ select: vi.fn(async () => ({ data: [], error: null })) })),
            })),
          })),
      },
    } as never);
    const res = await budIdPATCH(
      new Request("http://x/", { method: "PATCH", body: JSON.stringify({ id: "b", categoryId: "c", currency: "USD", limit: 10 }) }),
      { params: Promise.resolve({ id: "b" }) }
    );
    expect(res.status).toBe(404);
  });

  it("snapshot malformado registra diagnostico y responde 502 JSON (no HTML)", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: sdkClient({ get_snapshot: { data: { accounts: [{ id: "a", name: "B", openingBalance: 5 }] }, error: null } }),
    } as never);
    const res = await snapshotGET();
    expect(res.status).toBe(502);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(errSpy).toHaveBeenCalledWith("[snapshot-contrato]", expect.stringContaining("openingBalance"));
    const logged = String(errSpy.mock.calls[0]?.[1] ?? "");
    expect(logged).not.toContain("SECRETO");
    errSpy.mockRestore();
  });

  it("sin doble conversion: la salida del handler la acepta el conversor cliente", async () => {
    const { snapshotToAppData } = await import("@/repositories/transport");
    const wire = {
      accounts: [{ id: "a1", name: "B", type: "bank", currency: "USD", openingBalance: "10" }],
      categories: [{ id: "c1", name: "C", kind: "income" }],
      transactions: [{ id: "t1", type: "expense", date: "2026-10-11", amount: "1500", accountId: "a1", categoryId: "c1", rowVersion: "1" }],
      investments: [{ id: "i1", name: "E", kind: "etf", currency: "USD", currentValue: "5", valuations: [{ date: "2026-10-11", value: "5", includedTxIds: [], recordedAt: "x", reviewNeededAt: null }] }],
      budgets: [],
      settings: { mainCurrency: "USD", hideAmounts: false },
    };
    mockedRequire.mockResolvedValue({
      user: { id: "u", email: "a@b.c" },
      client: sdkClient({ get_snapshot: { data: wire, error: null } }),
    } as never);
    const res = await snapshotGET();
    // El handler ya no convierte: el cuerpo es el wire crudo saneado y el cliente lo convierte una vez.
    expect(() => snapshotToAppData(structuredClone(wire))).not.toThrow();
    const body = await res.json();
    expect(body.accounts[0].openingBalance).toBe("10");
    // Metadatos internos fuera, versiones para locking dentro.
    expect(body.transactions[0].rowVersion).toBe("1");
    expect(body.investments[0].valuations[0]).toEqual({ date: "2026-10-11", value: "5", includedTxIds: [] });
  });
});
