import { expect, it, vi } from "vitest";
vi.mock("@/lib/finance-server", async () => {
  const { NextResponse } = await import("next/server");
  return { requireFinanceClient: vi.fn(), repoErrorResponse: () => NextResponse.json({ error: "Error" }, { status: 502 }) };
});
import { requireFinanceClient } from "@/lib/finance-server";
import { POST } from "@/app/api/finance/accounts/[id]/balance/route";

const accountId = "70000000-0000-4000-8000-000000000001";
const requestId = "90000000-0000-4000-8000-000000000001";
const params = { params: Promise.resolve({ id: accountId }) };
const request = (body: unknown) => new Request("http://localhost", { method: "POST", body: JSON.stringify(body) });

it("exige sesión y valida el saldo antes de consultar la base", async () => {
  const auth = vi.mocked(requireFinanceClient);
  auth.mockResolvedValue({ user: null, client: null });
  expect((await POST(request({ target: 100, requestId }), params)).status).toBe(401);
  const rpc = vi.fn();
  auth.mockResolvedValue({ user: { id: "user" }, client: { rpc } } as never);
  expect((await POST(request({ target: 1.5, requestId }), params)).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValue({ data: { ok: true }, error: null });
  expect((await POST(request({ target: -100, requestId }), params)).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("set_account_balance", { p_account_id: accountId, p_target: "-100", p_request_id: requestId });
});
