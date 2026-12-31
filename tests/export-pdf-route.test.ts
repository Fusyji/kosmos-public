import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/finance-server", () => ({
  requireFinanceClient: vi.fn(),
  repoErrorResponse: vi.fn(async () => {
    const { NextResponse } = await import("next/server");
    return NextResponse.json({ error: "x", code: "no-disponible" }, { status: 502 });
  }),
}));

vi.mock("@/repositories/transport", () => ({
  snapshotToAppData: vi.fn(() => ({
    accounts: [],
    categories: [],
    transactions: [],
    investments: [],
    budgets: [],
    settings: { mainCurrency: "USD", hideAmounts: false },
  })),
}));

import { requireFinanceClient } from "@/lib/finance-server";
import { GET } from "@/app/api/finance/export/pdf/route";

const mockedRequire = vi.mocked(requireFinanceClient);

function snapshotClient() {
  return { rpc: vi.fn(async (name: string) => ({ data: name === "pending_income_snapshot" ? { incomes: [], payments: [] } : [], error: null })), from: vi.fn(() => ({ select: vi.fn(async () => ({ data: [], error: null })) })) };
}

const USUARIO = { id: "user-uuid-propio", email: "a@b.c", metadata: null, emailVerified: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", profile: null };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("exportación PDF (BFF)", () => {
  it("sin sesión responde 401", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    expect((await GET()).status).toBe(401);
  });

  it("con sesión devuelve el PDF con cabeceras de descarga segura", async () => {
    mockedRequire.mockResolvedValue({ user: USUARIO, client: snapshotClient() } as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="KOSMOS_Exportacion_\d{4}-\d{2}-\d{2}\.pdf"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(new TextDecoder("latin1").decode(bytes).slice(0, 5)).toBe("%PDF-");
  });

  it("lee solo con la identidad de la sesión: get_snapshot sin parámetros de usuario", async () => {
    const client = snapshotClient();
    mockedRequire.mockResolvedValue({ user: USUARIO, client } as never);
    await GET();
    expect(client.rpc).toHaveBeenCalledWith("get_snapshot");
    expect(client.rpc).toHaveBeenCalledWith("pending_income_snapshot");
    expect(vi.mocked(client.rpc).mock.calls[0]).toHaveLength(1);
  });

  it("si la RPC falla, propaga el error sin generar archivo", async () => {
    const client = { rpc: vi.fn(async () => ({ data: null, error: { statusCode: 500 } })) };
    mockedRequire.mockResolvedValue({ user: USUARIO, client } as never);
    expect((await GET()).status).toBe(502);
  });

  it("usuario sin registros también obtiene PDF válido", async () => {
    mockedRequire.mockResolvedValue({ user: USUARIO, client: snapshotClient() } as never);
    const res = await GET();
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder("latin1").decode(bytes).slice(0, 5)).toBe("%PDF-");
  });
});
