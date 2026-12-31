import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ values: new Map<string, string>(), signUp: vi.fn(), signOut: vi.fn(), reset: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => mocks.values.has(name) ? { value: mocks.values.get(name) } : undefined, set: (name: string, value: string) => mocks.values.set(name, value), delete: (name: string) => mocks.values.delete(name) }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
vi.mock("@/lib/auth-server", () => ({ getServerAuthActions: async () => ({ signUp: mocks.signUp, signOut: mocks.signOut }), getPublicAuth: () => ({ resetPassword: mocks.reset }) }));
import { resetPasswordAction, signUpAction } from "@/modules/auth/auth-actions";
import { RESET_TOKEN_COOKIE_NAME } from "@/lib/auth-config";

const fields = (values: Record<string, string>) => { const form = new FormData(); Object.entries(values).forEach(([key, value]) => form.set(key, value)); return form; };
const password = "clave-larga-para-pruebas";
beforeEach(() => { vi.resetAllMocks(); mocks.values.clear(); vi.stubEnv("AUTH_LOGIN_SECRET", "test-only-login-signing-secret-at-least-32-characters"); });
afterEach(() => vi.unstubAllEnvs());

it("dirige el registro ya verificado al login sin exponer tokens", async () => {
  mocks.values.set("kosmos_access_token", "token");
  mocks.values.set("kosmos_refresh_token", "token");
  mocks.signUp.mockResolvedValue({ data: { user: { emailVerified: true } }, error: null });
  await expect(signUpAction({}, fields({ email: "test@example.com", password, confirmPassword: password }))).rejects.toThrow("REDIRECT:/login?message=cuenta-creada");
  expect(mocks.signOut).toHaveBeenCalled();
  expect(mocks.values.has("kosmos_access_token")).toBe(false);
  expect(mocks.values.has("kosmos_refresh_token")).toBe(false);
});

it("no expone detalles internos del proveedor al registrar ni al cambiar contraseña", async () => {
  mocks.signUp.mockRejectedValue(new Error("internals-secret-example"));
  const signup = await signUpAction({}, fields({ email: "test@example.com", password, confirmPassword: password }));
  expect(signup.error).not.toContain("internals-secret-example");
  mocks.values.set(RESET_TOKEN_COOKIE_NAME, "reset-token");
  mocks.reset.mockResolvedValue({ error: { message: "internals-secret-example" } });
  const reset = await resetPasswordAction({}, fields({ newPassword: password, confirmPassword: password }));
  expect(reset.error).not.toContain("internals-secret-example");
});
