import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/finance-server", async () => {
  const { NextResponse } = await import("next/server");
  return { requireFinanceClient: vi.fn(), repoErrorResponse: () => NextResponse.json({ error: "Error" }, { status: 502 }) };
});

import { requireFinanceClient } from "@/lib/finance-server";
import { DELETE, GET, PATCH, POST } from "@/app/api/finance/estimated-expenses/route";
import { POST as payPOST } from "@/app/api/finance/estimated-expenses/pay/route";

const requireClient = vi.mocked(requireFinanceClient);
const insert = vi.fn();
const from = vi.fn(() => ({ insert }));
const rpc = vi.fn();
const request = (method: string, value: unknown) => new Request("http://localhost", { method, body: JSON.stringify(value) });
const valid = { id: "60000000-0000-4000-8000-000000000001", name: "Internet", kind: "fixed", month: "2026-11", day: 31, amount: 1000, currency: "USD", categoryId: "50000000-0000-4000-8000-000000000001" };
beforeEach(() => vi.resetAllMocks());

it("exige sesión incluso si se llama a la API directamente", async () => {
  requireClient.mockResolvedValue({ user: null, client: null });
  expect((await GET()).status).toBe(401);
  expect((await POST(request("POST", valid))).status).toBe(401);
  expect((await PATCH(request("PATCH", valid))).status).toBe(401);
  expect((await DELETE(request("DELETE", { id: valid.id }))).status).toBe(401);
  expect((await payPOST(request("POST", {}))).status).toBe(401);
});

it("el pago usa la RPC atómica con el importe exacto", async () => {
  requireClient.mockResolvedValue({ user: { id: "user" }, client: { rpc } } as never);
  rpc.mockResolvedValue({ data: { status: "ok" }, error: null });
  const payment = { id: valid.id, month: valid.month, accountId: valid.categoryId, date: "2026-11-05", amount: 1000 };
  expect((await payPOST(request("POST", payment))).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("pay_estimated_expense", expect.objectContaining({ p_id: valid.id, p_month: valid.month, p_amount: "1000", p_account_id: valid.categoryId }));
});

it("valida el importe y la categoría antes de insertar", async () => {
  requireClient.mockResolvedValue({ user: { id: "user" }, client: { from } } as never);
  expect((await POST(request("POST", { ...valid, amount: 0 }))).status).toBe(400);
  expect((await POST(request("POST", { ...valid, categoryId: "otra" }))).status).toBe(400);
  expect(from).not.toHaveBeenCalled();
  insert.mockResolvedValue({ error: null });
  expect((await POST(request("POST", valid))).status).toBe(201);
  expect(insert).toHaveBeenCalledWith([{ id: valid.id, name: valid.name, kind: valid.kind, month: valid.month, day: valid.day, amount: valid.amount, currency: valid.currency, category_id: valid.categoryId }]);
});
