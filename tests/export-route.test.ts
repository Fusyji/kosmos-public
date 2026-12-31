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
import { GET } from "@/app/api/finance/export/xlsx/route";

const mockedRequire = vi.mocked(requireFinanceClient);

function snapshotClient(rows: Record<string, unknown>[] = []) {
  return {
    rpc: vi.fn(async (name: string) => ({ data: name === "pending_income_snapshot" ? { incomes: [], payments: [] } : rows, error: null })),
      from: vi.fn(() => ({ select: vi.fn(async () => ({ data: [], error: null })) })),
  };
}

const USUARIO = { id: "user-uuid-propio", email: "a@b.c", metadata: null, emailVerified: true, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", profile: null };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.FX_SYNC_EMAIL;
});

describe("exportación Excel (BFF)", () => {
  it("sin sesión responde 401 y no consulta nada", async () => {
    mockedRequire.mockResolvedValue({ user: null, client: null });
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("con sesión devuelve el xlsx con cabeceras de descarga segura", async () => {
    mockedRequire.mockResolvedValue({ user: USUARIO, client: snapshotClient() } as never);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="KOSMOS_Exportacion_\d{4}-\d{2}-\d{2}\.xlsx"$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(1000);
    // Firma ZIP (PK\x03\x04).
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  it("lee solo con la identidad de la sesión: llama a get_snapshot sin parámetros de usuario", async () => {
    const client = snapshotClient();
    mockedRequire.mockResolvedValue({ user: USUARIO, client } as never);
    await GET();
    expect(client.rpc).toHaveBeenCalledWith("get_snapshot");
    expect(client.rpc).toHaveBeenCalledWith("pending_income_snapshot");
    // Nunca se pasa user_id a las consultas.
    const args = vi.mocked(client.rpc).mock.calls[0];
    expect(args).toHaveLength(1);
  });

  it("si la RPC falla, propaga el error sin generar archivo", async () => {
    const client = { rpc: vi.fn(async () => ({ data: null, error: { statusCode: 500 } })) };
    mockedRequire.mockResolvedValue({ user: USUARIO, client } as never);
    const res = await GET();
    expect(res.status).toBe(502);
  });

  it("un usuario sin registros también obtiene archivo válido (no vacío, sin error)", async () => {
    mockedRequire.mockResolvedValue({ user: USUARIO, client: snapshotClient() } as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(1000);
  });
});
