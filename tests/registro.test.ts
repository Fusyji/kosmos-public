import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VERIFY_COOKIE_NAME } from "@/lib/auth-config";
import { registerSchema } from "@/validation/schemas";
import { STORAGE_KEY, resolveDemoKey } from "@/repositories/local-storage-repository";

const PROXY_PATH = path.resolve(import.meta.dirname, "../src/proxy.ts");

describe("Registro: validación Zod (registerSchema)", () => {
  it("acepta correo válido y contraseña de 12+ con confirmación idéntica", () => {
    const res = registerSchema.safeParse({
      email: "nueva@ejemplo.com",
      password: "ClaveSegura2026!",
      confirmPassword: "ClaveSegura2026!",
    });
    expect(res.success).toBe(true);
  });

  it("rechaza correo inválido", () => {
    const res = registerSchema.safeParse({
      email: "sin-arroba",
      password: "ClaveSegura2026!",
      confirmPassword: "ClaveSegura2026!",
    });
    expect(res.success).toBe(false);
  });

  it("rechaza contraseña de menos de 12 caracteres", () => {
    const res = registerSchema.safeParse({
      email: "nueva@ejemplo.com",
      password: "Corta12345",
      confirmPassword: "Corta12345",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0]?.message).toContain("12 caracteres");
    }
  });

  it("rechaza confirmación distinta", () => {
    const res = registerSchema.safeParse({
      email: "nueva@ejemplo.com",
      password: "ClaveSegura2026!",
      confirmPassword: "OtraClave2026!!",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.map((i) => i.message).join(" ")).toContain(
        "no coinciden"
      );
    }
  });
});

describe("Verificación de correo: separación de flujos", () => {
  it("usa cookie propia, distinta de recuperación y reseteo", () => {
    expect(VERIFY_COOKIE_NAME).toBe("finanzas_verify_state");
    expect(VERIFY_COOKIE_NAME).not.toContain("recovery");
    expect(VERIFY_COOKIE_NAME).not.toContain("reset");
  });

  it("proxy: /registro y /verificar-correo son rutas públicas de auth", () => {
    const src = readFileSync(PROXY_PATH, "utf8");
    expect(src).toContain('"/registro"');
    expect(src).toContain('"/verificar-correo"');
  });

  it("proxy: /verificar-correo exige estado de registro y no abre rutas financieras", () => {
    const src = readFileSync(PROXY_PATH, "utf8");
    expect(src).toContain("VERIFY_COOKIE_NAME");
    expect(src).toContain('new URL("/registro"');
    // La cookie de verificación jamás aparece en la rama de rutas protegidas
    const protectedBlock = src.slice(
      src.indexOf("if (isProtected)"),
      src.indexOf("// 2. Comportamiento")
    );
    expect(protectedBlock).not.toContain("VERIFY_COOKIE_NAME");
  });
});

describe("Aislamiento temporal de demo entre cuentas (sin PostgreSQL)", () => {
  it("sin sesión conserva la clave global histórica", () => {
    expect(resolveDemoKey(null)).toBe(STORAGE_KEY);
    expect(resolveDemoKey(undefined)).toBe(STORAGE_KEY);
    expect(resolveDemoKey("")).toBe(STORAGE_KEY);
  });

  it("con sesión genera clave propia por usuario", () => {
    const a = resolveDemoKey("11111111-2222-3333-4444-555555555555");
    const b = resolveDemoKey("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(a).not.toBe(STORAGE_KEY);
    expect(a).not.toBe(b);
    expect(a.startsWith(`${STORAGE_KEY}:u:`)).toBe(true);
  });

  it("sanea identificadores para la clave de almacenamiento", () => {
    expect(resolveDemoKey("../../otro")).not.toContain("..");
    expect(resolveDemoKey("../../otro")).not.toContain("/");
  });

  it("es determinista: mismo usuario, misma clave", () => {
    expect(resolveDemoKey("abc-123")).toBe(resolveDemoKey("abc-123"));
  });
});
