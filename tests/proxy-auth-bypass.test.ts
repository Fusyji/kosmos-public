import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getAppMode, isDemoDeployment } from "@/lib/auth-config";

const PROXY_PATH = path.resolve(import.meta.dirname, "../src/proxy.ts");

afterEach(() => {
  delete process.env.NEXT_PUBLIC_APP_MODE;
});

describe("Modo de ejecución (decisión solo por despliegue)", () => {
  it("solo el valor exacto 'demo' habilita demostración", () => {
    process.env.NEXT_PUBLIC_APP_MODE = "demo";
    expect(getAppMode()).toBe("demo");
    expect(isDemoDeployment()).toBe(true);
  });

  it("modo real exige autenticación (falla de forma segura)", () => {
    process.env.NEXT_PUBLIC_APP_MODE = "real";
    expect(isDemoDeployment()).toBe(false);
  });

  it("valor indefinido falla de forma segura hacia real", () => {
    delete process.env.NEXT_PUBLIC_APP_MODE;
    expect(getAppMode()).toBe("real");
    expect(isDemoDeployment()).toBe(false);
  });

  it("valores desconocidos o con mayúsculas no habilitan demo", () => {
    for (const v of ["Demo", "DEMO", " demo", "demo ", "true", "1", "desarrollo", ""]) {
      process.env.NEXT_PUBLIC_APP_MODE = v;
      expect(isDemoDeployment(), `valor ${JSON.stringify(v)}`).toBe(false);
    }
  });
});

describe("proxy.ts: sin bypass controlable por el cliente (Fase 02.2.2)", () => {
  const src = readFileSync(PROXY_PATH, "utf8");

  it("no lee ninguna cookie para decidir el modo demo", () => {
    expect(src).not.toContain("app_mode");
  });

  it("no usa parámetros URL ni cabeceras para el modo", () => {
    // La decisión de modo no debe depender de la petición.
    expect(src).not.toMatch(/searchParams.*demo|demo.*searchParams/i);
    expect(src).not.toMatch(/request\.headers.*demo|demo.*request\.headers/i);
    expect(src).not.toMatch(/request\.cookies\.get.*demo|demo.*request\.cookies\.get/i);
  });

  it("delega la decisión a isDemoDeployment (configuración de despliegue)", () => {
    expect(src).toContain("isDemoDeployment");
    expect(src).toContain('from "@/lib/auth-config"');
  });

  it("las rutas protegidas siguen exigiendo token salvo demo de despliegue", () => {
    expect(src).toContain("if (!accessToken && !isDemoMode)");
    expect(src).toContain('new URL("/login"');
  });
});
