import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { call, insert, select, signUp, uuid, type Res, type Session } from "./local-env";

const UUID1 = uuid();
const UUID2 = uuid();
// Fechas únicas por ejecución (la restricción es por base,quote,fecha).
// Margen amplio para evitar colisiones entre corridas sobre la misma
// instancia local reutilizable.
const day = 86_400_000;
const salt = Math.floor(Math.random() * 2_000_000);
const D1 = new Date(Date.now() + (3000 + salt) * day).toISOString().slice(0, 10);
const D2 = new Date(Date.now() + (3001 + salt) * day).toISOString().slice(0, 10);

// Clave administrativa SOLO para sembrar datos en la instancia LOCAL desechable.
// Las pruebas de lectura/denegacion usan sesiones normales o anonima.
function adminKey(): string {
  const dir = process.env.INSFORGE_LOCAL_DIR!;
  const project = JSON.parse(readFileSync(path.join(dir, ".insforge/project.json"), "utf8")) as { api_key: string };
  return project.api_key;
}

const admin = (method: string, p: string, body?: unknown): Promise<Res> =>
  call(adminKey(), method, p, body);

const rate = (id: string, r: string, date: string) => ({
  id, base_currency: "USD", quote_currency: "VES", rate: r, effective_date: date,
  source: "BCV", verification_method: "manual-operador",
});

describe("fx_rates en local", () => {
  let A: Session;

  beforeAll(async () => {
    A = await signUp("fx");
    expect((await admin("POST", "/api/database/records/fx_rates", [
      rate(UUID1, "36.12345678", D1),
      rate(UUID2, "40.5", D2),
    ])).status).toBe(201);
  });

  it("usuario autenticado lee las tasas (RLS select)", async () => {
    const r = await select(A, "fx_rates", `?select=rate,effective_date&id=in.(${UUID1},${UUID2})&order=effective_date`);
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(2);
  });

  it("anonimo no lee ni escribe", async () => {
    const anon = (await import("./local-env")).ANON;
    expect((await call(anon, "GET", "/api/database/records/fx_rates?limit=1")).status).toBe(401);
    expect((await insert({ token: anon } as Session, "fx_rates", [rate("33333333-3333-4333-8333-333333333333", "1", "2026-02-02")])).status).toBe(401);
  });

  it("usuario normal no puede insertar (sin grants)", async () => {
    const r = await insert(A, "fx_rates", [rate("44444444-4444-4444-8444-444444444444", "1", "2026-03-03")]);
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("duplicado (base,quote,fecha) se rechaza", async () => {
    // Auto-suficiente y repetible: usa una fecha propia de esta ejecución.
    // 201 = sembrada ahora; 409 = ya existía de una ejecución anterior (la
    // instancia local es reutilizable). En ambos casos el duplicado debe
    // rechazarse por la restricción unique (base, quote, effective_date).
    const dupDay = new Date(Date.now() + (500 + Math.floor(Math.random() * 100)) * day).toISOString().slice(0, 10);
    const siembra = await admin("POST", "/api/database/records/fx_rates", [rate(uuid(), "37", dupDay)]);
    expect([201, 409]).toContain(siembra.status);
    const r = await admin("POST", "/api/database/records/fx_rates", [rate(uuid(), "37.5", dupDay)]);
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("tasa negativa, cero u otra moneda se rechazan", async () => {
    for (const bad of [
      { ...rate("66666666-6666-4666-8666-666666666666", "-5", "2026-04-04") },
      { ...rate("77777777-7777-4777-8777-777777777777", "0", "2026-04-05") },
      { ...rate("88888888-8888-4888-8888-888888888888", "36", "2026-04-06"), base_currency: "EUR" },
    ]) {
      expect((await admin("POST", "/api/database/records/fx_rates", [bad])).status, JSON.stringify(bad)).toBeGreaterThanOrEqual(400);
    }
  });

  it("correccion conserva el valor anterior recuperable (auditoria)", async () => {
    const id = uuid();
    // Fecha única por ejecución con margen amplio: el rango acotado anterior
    // colisionaba entre corridas (409) y hacia fallar el test de forma aleatoria.
    const day = new Date(Date.now() + (3000 + Math.floor(Math.random() * 2_000_000)) * 86_400_000).toISOString().slice(0, 10);
    expect((await admin("POST", "/api/database/records/fx_rates", [rate(id, "36.5", day)])).status).toBe(201);
    expect((await admin("PATCH", `/api/database/records/fx_rates?id=eq.${id}`, { rate: "36.75", correction_note: "BCV ajusta", corrected_at: new Date().toISOString() })).status).toBe(204);
    expect((await admin("POST", "/api/database/records/fx_rate_corrections", [{
      id: uuid(), rate_id: id, base_currency: "USD", quote_currency: "VES",
      effective_date: day, old_rate: "36.5", new_rate: "36.75", note: "BCV ajusta",
    }])).status).toBe(201);
    const seen = await select(A, "fx_rate_corrections", `?rate_id=eq.${id}&select=old_rate,new_rate`);
    expect(seen.status).toBe(200);
    expect(seen.body).toHaveLength(1);
    expect(Number(seen.body[0].old_rate)).toBe(36.5);
    expect(Number(seen.body[0].new_rate)).toBe(36.75);
    const denied = await insert(A, "fx_rate_corrections", [{
      id: uuid(), rate_id: id, base_currency: "USD", quote_currency: "VES",
      effective_date: day, old_rate: "1", new_rate: "2", note: "x",
    }]);
    expect(denied.status).toBeGreaterThanOrEqual(400);
  });
});
