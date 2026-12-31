import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  TUTORIAL_KEY,
  readTutorialStatus,
  resolveTutorialKey,
  writeTutorialStatus,
} from "@/modules/onboarding/onboarding-storage";
import { TOUR_STEPS } from "@/modules/onboarding/tour-steps";

function memory() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
}

describe("Tutorial: estado local por usuario y modo", () => {
  it("clave demo, anonima y por usuario son distintas", () => {
    const demo = resolveTutorialKey(null, true);
    const anon = resolveTutorialKey(null, false);
    const a = resolveTutorialKey("usuario-a", false);
    const b = resolveTutorialKey("usuario-b", false);
    expect(new Set([demo, anon, a, b]).size).toBe(4);
    for (const k of [demo, anon, a, b]) expect(k.startsWith(TUTORIAL_KEY)).toBe(true);
  });

  it("sanea identificadores para la clave", () => {
    expect(resolveTutorialKey("../../x", false)).not.toContain("..");
    expect(resolveTutorialKey("", false)).toBe(`${TUTORIAL_KEY}:anon`);
  });

  it("ausencia = pendiente; visto/omitido se recuerdan por separado", () => {
    const s = memory();
    expect(readTutorialStatus(s, "u1", false)).toBeNull();
    writeTutorialStatus(s, "u1", false, "visto");
    expect(readTutorialStatus(s, "u1", false)).toBe("visto");
    expect(readTutorialStatus(s, "u2", false)).toBeNull();
    writeTutorialStatus(s, "u2", false, "omitido");
    expect(readTutorialStatus(s, "u2", false)).toBe("omitido");
    // El modo demo no comparte estado con el real.
    expect(readTutorialStatus(s, "u1", true)).toBeNull();
  });

  it("ignora valores corruptos como pendientes", () => {
    const s = memory();
    s.setItem(resolveTutorialKey("u1", false), "cualquier-cosa");
    expect(readTutorialStatus(s, "u1", false)).toBeNull();
  });
});

describe("Tutorial: contenido", () => {
  it("recorre todas las secciones con titulo, texto y destino interno", () => {
    expect(TOUR_STEPS.length).toBeGreaterThan(4);
    const rutas = new Set(TOUR_STEPS.map((s) => s.href));
    for (const ruta of ["/", "/cuentas", "/movimientos", "/inversiones", "/cripto", "/estadisticas", "/presupuestos", "/configuracion"]) {
      expect(rutas.has(ruta)).toBe(true);
    }
    for (const step of TOUR_STEPS) {
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.text.length).toBeGreaterThan(0);
      expect(step.href.startsWith("/")).toBe(true);
      expect(step.href.includes("://")).toBe(false);
    }
  });

  it("no promete funciones inexistentes", () => {
    const joined = TOUR_STEPS.map((s) => `${s.title} ${s.text}`.toLowerCase()).join(" ");
    for (const palabra of ["bcv", "offline", "sin conexión", "inteligencia artificial", "conocimiento cero"]) {
      expect(joined).not.toContain(palabra);
    }
  });
});

describe("Tutorial: anclas", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(p) ? [readFileSync(p, "utf8")] : [];
    });
  const source = walk("src").join("\n");

  it("cada paso con objetivo apunta a un data-tour que existe en la interfaz", () => {
    for (const step of TOUR_STEPS) {
      if (step.target) expect(source, step.title).toContain(`data-tour="${step.target}"`);
    }
  });
});
