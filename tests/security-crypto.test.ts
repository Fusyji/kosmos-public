import { afterEach, describe, expect, it, vi } from "vitest";
import { matchTotp, newRecoveryCodes, newTotpSecret, openSecurityValue, recoveryHash, sealSecurityValue, totp } from "@/lib/security-crypto";

afterEach(() => vi.unstubAllEnvs());

describe("TOTP y secretos de seguridad", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  it.each([[59, "287082"], [1111111109, "081804"], [1111111111, "050471"], [1234567890, "005924"], [2000000000, "279037"], [20000000000, "353130"]])("coincide con RFC 6238 a los %s segundos", (seconds, code) => {
    expect(totp(secret, Math.floor(Number(seconds) / 30))).toBe(code);
    expect(matchTotp(secret, String(code), Number(seconds) * 1000)).toBe(Math.floor(Number(seconds) / 30));
  });
  it("admite un paso de deriva de reloj y rechaza códigos fuera de ventana o malformados", () => {
    expect(matchTotp(secret, totp(secret, 100), 101 * 30_000)).toBe(100);
    expect(matchTotp(secret, totp(secret, 100), 103 * 30_000)).toBeNull();
    expect(matchTotp(secret, "12345")).toBeNull();
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });
  it("cifra con integridad y vincula cada secreto a su finalidad y usuario", () => {
    vi.stubEnv("AUTH_SECURITY_ENCRYPTION_KEY", Buffer.alloc(32, 9).toString("base64"));
    const sealed = sealSecurityValue(secret, "totp:user-1");
    expect(sealed).not.toContain(secret);
    expect(openSecurityValue(sealed, "totp:user-1")).toBe(secret);
    expect(() => openSecurityValue(sealed, "totp:user-2")).toThrow();
    expect(() => openSecurityValue(Buffer.from(sealed, "base64url").subarray(0, 16).toString("base64url"), "totp:user-1")).toThrow();
    const bytes = Buffer.from(sealed, "base64url");
    bytes[bytes.length - 1] ^= 1;
    expect(() => openSecurityValue(bytes.toString("base64url"), "totp:user-1")).toThrow();
    vi.stubEnv("AUTH_SECURITY_ENCRYPTION_KEY", "");
    expect(() => sealSecurityValue(secret, "totp:user-1")).toThrow();
  });
  it("genera códigos independientes y almacena solo sus hashes normalizados", () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[a-f0-9]{6}(-[a-f0-9]{6}){3}$/);
      expect(recoveryHash(code)).toMatch(/^[a-f0-9]{64}$/);
      expect(recoveryHash(code.toUpperCase())).toBe(recoveryHash(code));
    }
  });
});
