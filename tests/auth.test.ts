import { describe, expect, it } from "vitest";
import {
  AUTH_COOKIE_NAMES,
  AUTH_COOKIE_OPTIONS,
  RECOVERY_COOKIE_NAME,
  RESET_TOKEN_COOKIE_NAME,
} from "@/lib/auth-config";
import { sanitizeRedirect } from "@/lib/redirect";
import {
  forgotPasswordSchema,
  loginSchema,
  newPasswordSchema,
  verifyOtpSchema,
} from "@/validation/schemas";

describe("Validación de autenticación y esquemas (Zod)", () => {
  describe("loginSchema", () => {
    it("acepta credenciales con formato válido", () => {
      const res = loginSchema.safeParse({
        email: "usuario@ejemplo.com",
        password: "PasswordSegura123!",
      });
      expect(res.success).toBe(true);
    });

    it("rechaza correo inválido o mal formado", () => {
      const res = loginSchema.safeParse({
        email: "correo-invalido",
        password: "PasswordSegura123!",
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toContain("Introduce un correo electrónico válido");
      }
    });

    it("rechaza contraseña vacía", () => {
      const res = loginSchema.safeParse({
        email: "usuario@ejemplo.com",
        password: "",
      });
      expect(res.success).toBe(false);
    });
  });

  describe("forgotPasswordSchema", () => {
    it("acepta correo con formato correcto", () => {
      const res = forgotPasswordSchema.safeParse({
        email: "propietario@empresa.org",
      });
      expect(res.success).toBe(true);
    });

    it("rechaza correos vacíos o inválidos", () => {
      expect(forgotPasswordSchema.safeParse({ email: "" }).success).toBe(false);
      expect(forgotPasswordSchema.safeParse({ email: "sin-arroba.com" }).success).toBe(false);
    });
  });

  describe("verifyOtpSchema", () => {
    it("acepta código numérico exacto de 6 dígitos", () => {
      const res = verifyOtpSchema.safeParse({ code: "123456" });
      expect(res.success).toBe(true);
    });

    it("rechaza códigos de menos de 6 dígitos", () => {
      const res = verifyOtpSchema.safeParse({ code: "12345" });
      expect(res.success).toBe(false);
    });

    it("rechaza códigos de más de 6 dígitos", () => {
      const res = verifyOtpSchema.safeParse({ code: "1234567" });
      expect(res.success).toBe(false);
    });

    it("rechaza caracteres no numéricos", () => {
      const res = verifyOtpSchema.safeParse({ code: "12A45B" });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toContain("dígitos numéricos");
      }
    });
  });

  describe("newPasswordSchema", () => {
    it("acepta contraseña válida de al menos 12 caracteres y confirmación idéntica", () => {
      const res = newPasswordSchema.safeParse({
        newPassword: "MiClaveSegura2026!",
        confirmPassword: "MiClaveSegura2026!",
      });
      expect(res.success).toBe(true);
    });

    it("rechaza contraseñas con menos de 12 caracteres", () => {
      const res = newPasswordSchema.safeParse({
        newPassword: "Corta12345",
        confirmPassword: "Corta12345",
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toContain("al menos 12 caracteres");
      }
    });

    it("rechaza cuando las contraseñas no coinciden", () => {
      const res = newPasswordSchema.safeParse({
        newPassword: "MiClaveSegura2026!",
        confirmPassword: "OtraClaveSegura2026!",
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toContain("Las contraseñas no coinciden");
      }
    });
  });
});

describe("Seguridad y redirecciones", () => {
  describe("sanitizeRedirect", () => {
    it("permite rutas internas válidas de la aplicación", () => {
      expect(sanitizeRedirect("/")).toBe("/");
      expect(sanitizeRedirect("/movimientos")).toBe("/movimientos");
      expect(sanitizeRedirect("/cuentas")).toBe("/cuentas");
      expect(sanitizeRedirect("/inversiones")).toBe("/inversiones");
      expect(sanitizeRedirect("/estadisticas")).toBe("/estadisticas");
      expect(sanitizeRedirect("/presupuestos")).toBe("/presupuestos");
      expect(sanitizeRedirect("/configuracion")).toBe("/configuracion");
    });

    it("devuelve '/' si el parámetro es nulo o vacío", () => {
      expect(sanitizeRedirect(null)).toBe("/");
      expect(sanitizeRedirect(undefined)).toBe("/");
      expect(sanitizeRedirect("")).toBe("/");
    });

    it("bloquea redirecciones abiertas externas (open redirects)", () => {
      expect(sanitizeRedirect("https://sitio-malicioso.com")).toBe("/");
      expect(sanitizeRedirect("//sitio-malicioso.com")).toBe("/");
      expect(sanitizeRedirect("http://sitio-malicioso.com/login")).toBe("/");
      expect(sanitizeRedirect("javascript:alert(1)")).toBe("/");
    });

    it("bloquea rutas internas no permitidas o sospechosas", () => {
      expect(sanitizeRedirect("/admin/super-secret")).toBe("/");
      expect(sanitizeRedirect("/api/internal/exploit")).toBe("/");
    });
  });

  describe("Configuración de cookies y tokens BFF", () => {
    it("ambos tokens de sesión utilizan HttpOnly", () => {
      expect(AUTH_COOKIE_OPTIONS.accessToken.httpOnly).toBe(true);
      expect(AUTH_COOKIE_OPTIONS.refreshToken.httpOnly).toBe(true);
    });

    it("ambos tokens utilizan SameSite Lax para protección de navegación", () => {
      expect(AUTH_COOKIE_OPTIONS.accessToken.sameSite).toBe("lax");
      expect(AUTH_COOKIE_OPTIONS.refreshToken.sameSite).toBe("lax");
    });

    it("nombres de cookies coherentes y sin colisión", () => {
      expect(AUTH_COOKIE_NAMES.accessToken).toBe("kosmos_access_token");
      expect(AUTH_COOKIE_NAMES.refreshToken).toBe("kosmos_refresh_token");
      expect(RECOVERY_COOKIE_NAME).toBe("finanzas_recovery_state");
      expect(RESET_TOKEN_COOKIE_NAME).toBe("finanzas_reset_token");
    });
  });
});
