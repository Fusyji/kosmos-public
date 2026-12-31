import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS } from "@/lib/security-headers";
import nextConfig from "../next.config";

describe("cabeceras de seguridad", () => {
  it("incluye las seis que exige el escáner", () => {
    expect(SECURITY_HEADERS.map((h) => h.key).sort()).toEqual(
      ["Content-Security-Policy", "Permissions-Policy", "Referrer-Policy", "Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options"],
    );
  });
  it("public/_headers (estáticos) repite exactamente las mismas", () => {
    const block = readFileSync("public/_headers", "utf8").split("\n\n").find((b) => b.includes("\n/*\n"))!;
    for (const { key, value } of SECURITY_HEADERS) expect(block).toContain(`  ${key}: ${value}\n`.trimEnd());
  });
  it("next.config las aplica a todas las rutas", async () => {
    const rules = await nextConfig.headers!();
    expect(rules.find((r) => r.source === "/:path*")?.headers).toEqual(SECURITY_HEADERS);
  });
  it("la CSP no abre scripts ajenos ni permite incrustar la app", () => {
    const csp = SECURITY_HEADERS.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/script-src[^;]*(https:|\*|'unsafe-eval')/);
  });
});
