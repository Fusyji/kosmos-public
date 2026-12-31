import { beforeEach, describe, expect, it, vi } from "vitest";
import { securityHash } from "@/lib/security-crypto";

const mock = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn(), token: "a".repeat(64) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: mock.token }) }) }));
vi.mock("next/navigation", () => ({ RedirectType: { replace: "replace", push: "push" }, redirect: (path: string, type?: string) => { throw new Error(`REDIRECT:${path}${type ? `:${type}` : ""}`); } }));
vi.mock("@/lib/auth-server", () => ({ getProviderUser: mock.user }));
vi.mock("@/lib/security-store", () => ({ APP_SESSION_COOKIE: "kosmos_session", securityEnabled: () => true, pinRpc: mock.rpc }));

import { unlockPinAction } from "@/modules/auth/pin-actions";

const form = (pin: string) => { const data = new FormData(); data.set("pin", pin); return data; };
beforeEach(() => { vi.resetAllMocks(); mock.user.mockResolvedValue({ id: "user-one" }); });

describe("desbloqueo por PIN", () => {
  it("valida el formato antes de consultar al servidor", async () => {
    expect((await unlockPinAction({}, form("123"))).error).toContain("6 dígitos");
    expect(mock.rpc).not.toHaveBeenCalled();
  });
  it("desbloquea únicamente la sesión correspondiente al usuario", async () => {
    mock.rpc.mockResolvedValue({ valid: true });
    await expect(unlockPinAction({}, form("123456"))).rejects.toThrow("REDIRECT:/:replace");
    expect(mock.rpc).toHaveBeenCalledWith("unlock", "user-one", { token_hash: securityHash(mock.token), pin: "123456" });
  });
  it("no desbloquea un PIN incorrecto, una sesión ajena o un bloqueo por intentos", async () => {
    mock.rpc.mockResolvedValue({ valid: false });
    expect((await unlockPinAction({}, form("123456"))).error).toContain("incorrecto");
    mock.rpc.mockResolvedValue({ valid: false, blocked: true });
    expect((await unlockPinAction({}, form("123456"))).error).toContain("15 minutos");
    mock.user.mockResolvedValue(null);
    expect((await unlockPinAction({}, form("123456"))).error).toContain("expiró");
  });
});
