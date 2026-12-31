/**
 * BCV 02.4.2 · Identidad técnica de mínimo privilegio para la sincronización FX.
 * Integración contra la instancia LOCAL de InsForge (no forma parte de `npm test`).
 *
 * Demuestra que el límite de permisos lo impone PostgreSQL/InsForge, no nuestro
 * TypeScript: ni un usuario normal, ni la clave de administración (sin JWT),
 * pueden usar la RPC; y la identidad técnica no ve ni escribe datos de otros.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { call, insert, rpc, select, signUp, uuid, type Res, type Session } from "./local-env";

// Clave administrativa SOLO para autorizar la identidad y semblar datos de otros usuarios.
function adminKey(): string {
  const dir = process.env.INSFORGE_LOCAL_DIR!;
  const project = JSON.parse(readFileSync(path.join(dir, ".insforge/project.json"), "utf8")) as { api_key: string };
  return project.api_key;
}
const admin = (method: string, p: string, body?: unknown, headers: Record<string, string> = {}): Promise<Res> =>
  call(adminKey(), method, p, body, headers);

// Fechas calculadas en beforeAll: la suite se ejecuta junto a otras que dejan
// filas FX con fechas futuras aleatorias en la instancia local compartida, y el
// anti-atraso de la RPC (correctamente) rechaza cualquier fecha menor que la
// más nueva registrada. Tomamos como base el máximo existente + 1 día.
const day = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * day).toISOString().slice(0, 10);
const addDays = (date: string, n: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + n * day).toISOString().slice(0, 10);
let D1: string;
let D2: string;
let D_ATRAS: string;

const insertBody = (rate: string, date: string, source = "bcv.today", url = "https://bcv.today/api/v1/rate.json") => ({
  p_rate_text: rate,
  p_effective_date: date,
  p_source: source,
  p_source_url: url,
});

const fxRows = async (filtro = "") => (await admin("GET", `/api/database/records/fx_rates?select=id,rate,effective_date,verification_method,source${filtro}`)).body as {
  id: string;
  rate: string;
  effective_date: string;
  verification_method: string;
  source: string;
}[];
/** Solo las filas que crea esta suite (el resto de la instancia es de otras suites). */
const propias = () => fxRows("&source=eq.bcv.today&verification_method=eq.automatico-tercero");
const filaDe = (fecha: string) => fxRows(`&effective_date=eq.${fecha}`);

describe("identidad técnica FX (PostgreSQL impone el límite)", () => {
  let TECH: Session; // identidad técnica (usuario autenticado autorizado)
  let U1: Session; // usuario financiero con datos propios
  let U2: Session; // usuario financiero normal, NO autorizado
  let cuentaU1: string;

  beforeAll(async () => {
    // Limpieza de la suite (instancia desechable): SOLO sus propias filas FX.
    await admin("DELETE", "/api/database/records/fx_rates?source=eq.bcv.today&verification_method=eq.automatico-tercero", undefined, {
      Prefer: "return=representation",
    });
    const maxRow = (await admin("GET", "/api/database/records/fx_rates?select=effective_date&order=effective_date.desc&limit=1")).body as { effective_date: string }[];
    const maxDate = maxRow[0]?.effective_date ?? iso(-1);
    D1 = addDays(maxDate, 1);
    D2 = addDays(maxDate, 2);
    D_ATRAS = iso(-3); // anterior a D1: el anti-atraso debe rechazarla
    [TECH, U1, U2] = await Promise.all([signUp("fx-tech"), signUp("fx-u1"), signUp("fx-u2")]);
    // La lista de autorización solo la mantiene el administrador.
    expect(
      (await admin("POST", "/api/database/records/fx_sync_identity", [{ sub: TECH.id, etiqueta: "prueba-sync" }])).status
    ).toBe(201);
    // Datos financieros de U1 (el admin siembra con user_id explícito).
    cuentaU1 = uuid();
    expect(
      (await admin("POST", "/api/database/records/accounts", [
        { id: cuentaU1, user_id: U1.id, name: "Cuenta U1", type: "bank", currency: "USD", opening_balance: 100000 },
      ])).status
    ).toBe(201);
    const cat = uuid();
    expect(
      (await admin("POST", "/api/database/records/categories", [
        { id: cat, user_id: U1.id, name: "Sueldo", kind: "income" },
      ])).status
    ).toBe(201);
    expect(
      (await admin("POST", "/api/database/records/transactions", [
        {
          id: uuid(),
          user_id: U1.id,
          type: "income",
          date: "2026-10-10",
          amount: 250000,
          account_id: cuentaU1,
          category_id: cat,
        },
      ])).status
    ).toBe(201);
  });

  it("usuario anónimo: acceso denegado a la RPC", async () => {
    const { ANON } = await import("./local-env");
    const r = await call(ANON, "POST", "/api/database/rpc/fx_insert_rate", insertBody("36.5", D1));
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("usuario financiero normal (sin autorizar): escritura FX denegada por PostgreSQL", async () => {
    const r = await rpc(U2, "fx_insert_rate", insertBody("36.5", D1));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.message).toBe("no_autorizado");
  });

  it("usuario normal tampoco puede insertar fx_rates por REST (sin grants)", async () => {
    const r = await insert(U2, "fx_rates", [
      { id: uuid(), base_currency: "USD", quote_currency: "VES", rate: "36.5", effective_date: D1, source: "x", verification_method: "automatico-tercero" },
    ]);
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("identidad técnica autorizada: la operación FX sí funciona (RPC)", async () => {
    const r = await rpc(TECH, "fx_insert_rate", insertBody("36.5", D1));
    expect(r.status).toBe(200);
    expect(r.body).toBe("insertada");
    const rows = await propias();
    expect(rows).toHaveLength(1);
    expect(rows[0].verification_method).toBe("automatico-tercero");
    expect(rows[0].source).toBe("bcv.today");
    expect(Number(rows[0].rate)).toBe(36.5);
  });

  it("identidad técnica: idempotencia por valor normalizado (36.50 = 36.5)", async () => {
    const r = await rpc(TECH, "fx_insert_rate", insertBody("36.50", D1));
    expect(r.status).toBe(200);
    expect(r.body).toBe("sin-cambios");
    expect(await propias()).toHaveLength(1);
  });

  it("identidad técnica: otra tasa para la misma fecha NO sobrescribe el histórico", async () => {
    const r = await rpc(TECH, "fx_insert_rate", insertBody("37.0", D1));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.message).toBe("discrepancia");
    expect(await propias()).toHaveLength(1);
    expect(Number((await filaDe(D1))[0].rate)).toBe(36.5);
  });

  it("identidad técnica: fecha valor anterior a la última registrada se rechaza", async () => {
    const r = await rpc(TECH, "fx_insert_rate", insertBody("35.0", D_ATRAS));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.message).toBe("fecha_atrasada");
    expect(await propias()).toHaveLength(1);
  });

  it("identidad técnica: tasa inválida (negativa, cero, texto, exceso de decimales) se rechaza", async () => {
    for (const mala of ["-5", "0", "abc", "36.1234567890123", "1".repeat(19)]) {
      const r = await rpc(TECH, "fx_insert_rate", insertBody(mala, D2));
      expect(r.status, `tasa ${mala}`).toBeGreaterThanOrEqual(400);
    }
    expect(await propias()).toHaveLength(1);
  });

  it("identidad técnica: fecha inválida y fuente vacía se rechazan", async () => {
    expect((await rpc(TECH, "fx_insert_rate", insertBody("36.5", "16/10/2026"))).status).toBeGreaterThanOrEqual(400);
    expect((await rpc(TECH, "fx_insert_rate", { ...insertBody("36.5", D2), p_source: "   " })).status).toBeGreaterThanOrEqual(400);
    expect(await propias()).toHaveLength(1);
  });

  it("identidad técnica NO ve datos financieros de otros usuarios (RLS)", async () => {
    const otrasCuentas = await select(TECH, "accounts", "?select=id");
    expect(otrasCuentas.status).toBe(200);
    expect(otrasCuentas.body).toHaveLength(0); // la cuenta de U1 es invisible
    const propios = await select(U1, "accounts", "?select=id");
    expect(propios.body).toHaveLength(1);
  });

  it("identidad técnica NO puede escribir en las tablas financieras de otros", async () => {
    const r = await insert(TECH, "accounts", [
      { id: uuid(), user_id: U1.id, name: "Intrusa", type: "cash", currency: "USD", opening_balance: 1 },
    ]);
    expect(r.status).toBeGreaterThanOrEqual(400);
  });

  it("identidad técnica NO puede borrar movimientos de otros usuarios (la RPC solo acepta la identidad del JWT)", async () => {
    const txU1 = (await admin("GET", "/api/database/records/transactions?select=id&limit=1")).body as { id: string }[];
    expect(txU1.length).toBeGreaterThan(0);
    // Firma real: delete_transaction(p_request_id, p_id, p_expected_version, p_ack).
    // No existe ningún parámetro de usuario: la identidad sale siempre del JWT.
    const r = await rpc(TECH, "delete_transaction", {
      p_request_id: uuid(),
      p_id: txU1[0].id,
      p_expected_version: "1",
      p_ack: [],
    });
    expect([r.status, r.body.message]).toEqual([400, "not_found"]);
  });

  it("la clave de administración (sin JWT) tampoco puede usar la RPC", async () => {
    const r = await call(adminKey(), "POST", "/api/database/rpc/fx_insert_rate", insertBody("99.0", D2));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.body.message).toBe("no_autorizado");
  });
});
