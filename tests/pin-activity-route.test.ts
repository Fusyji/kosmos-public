import { beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), token: "a".repeat(64) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: mock.token }) }) }));
vi.mock("@/lib/auth-server", () => ({ getProviderUser: mock.user }));
vi.mock("@/lib/security-store", () => ({ APP_SESSION_COOKIE: "kosmos_session", securityEnabled: () => true, pinRpc: mock.rpc }));
import { POST } from "@/app/api/auth/activity/route";
const request = (origin = "https://kosmos.example") => new Request("https://kosmos.example/api/auth/activity", { method: "POST", headers: { origin } });
beforeEach(() => { vi.resetAllMocks(); mock.user.mockResolvedValue({ id: "user-one" }); });
it("rechaza actividad de otros orígenes y de sesiones sin usuario", async () => {
  expect((await POST(request("https://otro.example"))).status).toBe(403);
  expect(mock.rpc).not.toHaveBeenCalled();
  mock.user.mockResolvedValue(null);
  expect((await POST(request())).status).toBe(401);
  expect(mock.rpc).not.toHaveBeenCalled();
});
it("no reactiva una sesión bloqueada", async () => {
  mock.rpc.mockResolvedValue({ valid: true, enabled: true, locked: true });
  expect((await POST(request())).status).toBe(423);
  expect(mock.rpc).toHaveBeenCalledWith("activity", "user-one", { token_hash: expect.stringMatching(/^[a-f0-9]{64}$/) });
});
