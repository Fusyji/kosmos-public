import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/finance-server", async () => {
  const { NextResponse } = await import("next/server");
  return { requireFinanceClient: vi.fn(), repoErrorResponse: () => NextResponse.json({ error: "Error" }, { status: 502 }) };
});

import { requireFinanceClient } from "@/lib/finance-server";
import { DELETE, GET, POST } from "@/app/api/finance/pending-income/route";

const id = "10000000-0000-4000-8000-000000000001";
const form = (method: string, value: unknown) => new Request("http://localhost", { method, body: JSON.stringify(value) });
const insert = vi.fn();
const from = vi.fn(() => ({ insert }));
const rpc = vi.fn();
const requireClient = vi.mocked(requireFinanceClient);

beforeEach(() => { vi.resetAllMocks(); });

it("exige sesión en lectura, escritura y borrado", async () => {
  requireClient.mockResolvedValue({ user: null, client: null });
  expect((await GET()).status).toBe(401);
  expect((await POST(form("POST", {}))).status).toBe(401);
  expect((await DELETE(form("DELETE", {}))).status).toBe(401);
});

it("valida el importe en el servidor y envía altas como arreglo", async () => {
  requireClient.mockResolvedValue({ user: { id: "user" }, client: { from, rpc } } as never);
  const value = { id, name: "Ana", currency: "USD", amount: 0 };
  expect((await POST(form("POST", { type: "income", value }))).status).toBe(400);
  expect(from).not.toHaveBeenCalled();
  insert.mockResolvedValue({ error: null });
  expect((await POST(form("POST", { type: "income", value: { ...value, amount: 100 } }))).status).toBe(201);
  expect(from).toHaveBeenCalledWith("pending_income");
  expect(insert).toHaveBeenCalledWith([{ ...value, amount: 100 }]);
});

it("comunica el exceso de abono sin filtrar otros errores de base de datos", async () => {
  requireClient.mockResolvedValue({ user: { id: "user" }, client: { from, rpc } } as never);
  insert.mockResolvedValue({ error: { message: "payment_exceeds_remaining" } });
  const result = await POST(form("POST", { type: "payment", value: { id, pendingIncomeId: id, date: "2026-11-05", amount: 101 } }));
  expect(result.status).toBe(409);
  expect((await result.json()).error).toContain("supera");
});
