/**
 * MULTIMONEDA 01B · Referencia histórica de fx_rates en transferencias (integración local).
 *
 * Criterios del PASO 7 que cubre este archivo (el resto ya está cubierto por
 * multimoneda-rate.integration.test.ts —01A, que debe seguir pasando sobre el
 * esquema nuevo— y por tests unitarios):
 *   1. USD→VES con referencia histórica: el SERVIDOR fija procedencia B
 *      ('seleccionada-fx-rates' + rate_fx_rate_id) con coherencia exacta.
 *   2. VES→USD sobre la MISMA referencia (orientación canónica VES por 1 USD).
 *   5. Fecha del movimiento ANTERIOR a la primera cotización: referencial
 *      imposible (tasa futura respecto del movimiento) → rechazado.
 *   6. Fecha del movimiento POSTERIOR a la última cotización: se usa el
 *      registro más reciente ≤ D (el más antiguo sigue siendo válido).
 *   7. Referencia falsificada → rechazo: id inexistente, «seleccionada» sin id,
 *      id con verificación declarada inconsistente, id sin tasa, fuente forjada.
 *   8. Tasa o fecha que NO coinciden con fx_rates → rechazo (jamás en silencio).
 *   9. Precisión incompatible (>8 decimales significativos) → informada, sin
 *      redondear, y el registro de fx_rates queda intacto.
 *  10. Transferencias antiguas/manuales siguen compatibles (sin referencia).
 *  11. Saldos exactos con referencia aplicada.
 *  12. fx_rates sin alteración tras todas las operaciones.
 *  14. Aislamiento: la referencia es dato compartido de SOLO lectura; cada
 *      usuario solo ve sus propios movimientos.
 *
 * SOLO LOCAL: siembra de fx_rates con la clave administrativa de la instancia
 * desechable. Nunca se ejecuta contra InsForge Cloud.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { call, daysAgo, fromSnapshot, insert, rpc, select, signUp, today, uuid, type Res, type Session } from "./local-env";
import { save, type Basics } from "./seed";
import { accountBalances } from "@/domain/calculations";
import type { Transaction } from "@/domain/types";
import { convertUsdMinorToVesMinor, convertVesMinorToUsdMinor } from "@/modules/fx/fx-money";
import { appDataSchema } from "@/validation/schemas";

// ---------- Siembra de fx_rates (SOLO instancia local desechable) ----------

function adminKey(): string {
  const dir = process.env.INSFORGE_LOCAL_DIR!;
  const project = JSON.parse(readFileSync(path.join(dir, ".insforge/project.json"), "utf8")) as { api_key: string };
  return project.api_key;
}
const admin = (method: string, p: string, body?: unknown): Promise<Res> => call(adminKey(), method, p, body);

// Fechas únicas por ejecución (la restricción es par+fecha y la instancia es
// reutilizable): pasados lejanos aleatorios, siempre ≥400 días para dejar
// margen al registro «incompatible» 5 días antes y a la fecha previa -1 día.
const salt = 400 + Math.floor(Math.random() * 15_000);
const D_REF = daysAgo(salt); // registro principal de referencia
const D_P10 = daysAgo(salt + 5); // registro con 10 decimales significativos
const D_PREV = new Date(Date.parse(`${D_REF}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const HOY = today();

const REF_ID = uuid();
const P10_ID = uuid();
const REF_RATE = "876.7976"; // 4 decimales: compatible con el motor (≤8)
const P10_RATE = "876.7976123456"; // 10 decimales significativos: incompatible

/**
 * Importes con la MISMA BigInt exacta que el dominio (tasa VES por 1 USD).
 * `vesDeUsd(usdCents)` → céntimos VES equivalentes; `usdDeVes(vesCents)` →
 * céntimos USD equivalentes (el nombre indica «X desde Y»).
 */
const vesDeUsd = (usdCents: number) => Number(convertUsdMinorToVesMinor(BigInt(usdCents), REF_RATE)!);
const usdDeVes = (vesCents: number) => Number(convertVesMinorToUsdMinor(BigInt(vesCents), REF_RATE)!);

// ---------- Helpers de usuario/datos (mismos patrones que 01A) ----------

async function basics(s: Session): Promise<Basics> {
  const b: Basics = { bank: uuid(), savings: uuid(), ves: uuid(), food: uuid(), salary: uuid(), etf: uuid(), btc: uuid() };
  const ok = (r: { status: number }) => expect(r.status, "alta directa").toBe(201);
  ok(await insert(s, "accounts", [
    { id: b.bank, name: "Banco USD", type: "bank", currency: "USD", opening_balance: 1_000_000 },
    { id: b.savings, name: "Ahorro USD", type: "savings", currency: "USD", opening_balance: 0 },
    { id: b.ves, name: "Banco VES", type: "bank", currency: "VES", opening_balance: 1_000_000_000 },
  ]));
  ok(await insert(s, "categories", [{ id: b.food, name: "Comida", kind: "expense" }]));
  return b;
}

async function readTx(s: Session, id: string) {
  // ::text para leer NUMERIC con todos sus decimales (la API lo sirve como número).
  const r = await select(s, "transactions",
    `?select=amount,to_amount,rate::text,rate_effective_date::text,rate_source,rate_verification_method,rate_fx_rate_id&id=eq.${id}`);
  expect(r.status).toBe(200);
  expect(r.body).toHaveLength(1);
  return r.body[0] as {
    amount: number | string; to_amount: number | string;
    rate: string | null; rate_effective_date: string | null;
    rate_source: string | null; rate_verification_method: string | null; rate_fx_rate_id: string | null;
  };
}

/** Payload crudo contra la RPC (tal como lo recibiría una solicitud manipulada). */
function raw(s: Session, tx: Record<string, unknown>): Promise<Res> {
  return rpc(s, "save_transaction", { p_request_id: uuid(), p_tx: tx });
}

/** Mensaje de rechazo completo: `_fail` pone el código en message y el texto en details. */
const textoError = (r: Res) => `${r.body?.message ?? ""} ${r.body?.details ?? ""}`;

/** Transferencia USD→VES de 1.000,00 USD con la referencia principal aplicada. */
function payloadRef(b: Basics, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: uuid(), type: "transfer", date: D_REF, amount: "100000", accountId: b.bank, toAccountId: b.ves,
    toAmount: String(vesDeUsd(100_000)), rate: REF_RATE, rateEffectiveDate: D_REF,
    rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
    ...over,
  };
}

describe("MULTIMONEDA 01B · referencia histórica de fx_rates (integración local)", () => {
  beforeAll(async () => {
    const r = await admin("POST", "/api/database/records/fx_rates", [
      { id: REF_ID, base_currency: "USD", quote_currency: "VES", rate: REF_RATE, effective_date: D_REF, source: "BCV", verification_method: "manual-operador" },
      { id: P10_ID, base_currency: "USD", quote_currency: "VES", rate: P10_RATE, effective_date: D_P10, source: "Intermediario", verification_method: "automatico-verificado" },
    ]);
    expect(r.status, "siembra local de fx_rates").toBe(201);
  });

  it("1 · USD→VES con referencia histórica: el servidor fija procedencia B con coherencia exacta", async () => {
    const A = await signUp("mmref-usdves");
    const b = await basics(A);
    const t: Transaction = {
      id: uuid(), type: "transfer", date: D_REF, amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: vesDeUsd(100_000), rate: REF_RATE, rateEffectiveDate: D_REF,
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
    };
    const r = await save(A, t);
    expect(r.status, textoError(r)).toBe(200);
    expect(r.body.transaction.rateFxRateId).toBe(REF_ID);
    const row = await readTx(A, t.id);
    expect(row.rate).toBe("876.797600000000"); // NUMERIC(30,12): mismo valor exacto
    expect(row.rate_effective_date).toBe(D_REF);
    expect(row.rate_source).toBe("usuario");
    expect(row.rate_verification_method).toBe("seleccionada-fx-rates");
    expect(row.rate_fx_rate_id).toBe(REF_ID);
    expect(row.to_amount).toBe(vesDeUsd(100_000)); // 87.679.760 céntimos VES
  });

  it("2 · VES→USD sobre la misma referencia: orientación canónica VES por 1 USD", async () => {
    const A = await signUp("mmref-vesusd");
    const b = await basics(A);
    const montoVes = 876_797_600; // 8.767.976,00 VES = 10.000,00 USD a REF_RATE
    const t: Transaction = {
      id: uuid(), type: "transfer", date: D_REF, amount: montoVes, accountId: b.ves, toAccountId: b.bank,
      toAmount: usdDeVes(montoVes), rate: REF_RATE, rateEffectiveDate: D_REF,
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
    };
    const r = await save(A, t);
    expect(r.status, textoError(r)).toBe(200);
    expect(usdDeVes(montoVes)).toBe(1_000_000); // 10.000,00 USD exactos
    const row = await readTx(A, t.id);
    // La MISMA orientación canónica en el movimiento, nunca su inversa.
    expect(row.rate).toBe("876.797600000000");
    expect(row.rate_fx_rate_id).toBe(REF_ID);
    expect(row.rate_verification_method).toBe("seleccionada-fx-rates");
  });

  it("6 · fecha del movimiento POSTERIOR a la última cotización: sigue siendo válida", async () => {
    const A = await signUp("mmref-posterior");
    const b = await basics(A);
    const r = await save(A, {
      id: uuid(), type: "transfer", date: HOY, amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: vesDeUsd(100_000), rate: REF_RATE, rateEffectiveDate: D_REF,
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
    } satisfies Transaction);
    expect(r.status, textoError(r)).toBe(200);
  });

  it("5 · fecha del movimiento ANTERIOR a la cotización referenciada: rechazada, nada se guarda", async () => {
    const A = await signUp("mmref-anterior");
    const b = await basics(A);
    const p = payloadRef(b, { date: D_PREV, rateEffectiveDate: D_REF });
    const r = await raw(A, p);
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(textoError(r)).toMatch(/posterior a la del movimiento/);
    const nada = await select(A, "transactions", `?select=id&id=eq.${p.id}`);
    expect(nada.status).toBe(200);
    expect(nada.body).toHaveLength(0);
  });

  it("7 · referencia falsificada: id inexistente, «seleccionada» sin id, id con método declarado, id sin tasa y fuente forjada", async () => {
    const A = await signUp("mmref-falsificada");
    const b = await basics(A);
    const casos: { tx: Record<string, unknown>; msg: RegExp }[] = [
      // Id que no existe en fx_rates (existe la comprobación ANTES de la FK).
      { tx: payloadRef(b, { rateFxRateId: uuid() }), msg: /referencia de tasa no existe/i },
      // «Seleccionada de fx_rates» SIN referencia: procedencia falsificada.
      { tx: payloadRef(b, { rateFxRateId: undefined, id: uuid() }), msg: /exige su referencia/ },
      // Id presente PERO verificación declarada «declarada-usuario»: incoherente.
      { tx: payloadRef(b, { rateVerificationMethod: "declarada-usuario", id: uuid() }), msg: /exige verificación seleccionada-fx-rates/ },
      // Referencia SIN tasa (imposible de comprobar).
      { tx: payloadRef(b, { rate: undefined, rateEffectiveDate: undefined, toAmount: undefined, id: uuid() }), msg: /exige la tasa/ },
      // Procedencia forjada con referencia válida: el chequeo de fuente manda.
      { tx: payloadRef(b, { rateSource: "manual-operador", id: uuid() }), msg: /declara el usuario/ },
    ];
    for (const { tx, msg } of casos) {
      const r = await raw(A, tx);
      expect(r.status, textoError(r)).toBeGreaterThanOrEqual(400);
      expect(textoError(r)).toMatch(msg);
    }
    const ninguna = await select(A, "transactions", "?select=id");
    expect(ninguna.status).toBe(200);
    expect(ninguna.body).toHaveLength(0);
  });

  it("8 · tasa o fecha que NO coinciden con fx_rates se rechazan (nada se corrige en silencio)", async () => {
    const A = await signUp("mmref-no-case");
    const b = await basics(A);
    // Tasa distinta a la del registro, coherente consigo misma (800 × 1.000,00 = 800.000,00).
    const malRate = await raw(A, payloadRef(b, { rate: "800", toAmount: String(100_000 * 800) }));
    expect(malRate.status).toBeGreaterThanOrEqual(400);
    expect(textoError(malRate)).toMatch(/no coincide con el registro de referencia/);
    // Fecha de la tasa distinta a la del registro (D_P10 ≠ D_REF), válida para el movimiento.
    const malFecha = await raw(A, payloadRef(b, { rateEffectiveDate: D_P10 }));
    expect(malFecha.status).toBeGreaterThanOrEqual(400);
    expect(textoError(malFecha)).toMatch(/fecha de la tasa no coincide con el registro/);
    const ninguna = await select(A, "transactions", "?select=id");
    expect(ninguna.status).toBe(200);
    expect(ninguna.body).toHaveLength(0);
  });

  it("9 · referencia con >8 decimales significativos: informada como incompatible, nunca redondeada ni alterada", async () => {
    const A = await signUp("mmref-precision");
    const b = await basics(A);
    const r = await raw(A, payloadRef(b, {
      id: uuid(), date: D_P10, rate: P10_RATE, rateEffectiveDate: D_P10, rateFxRateId: P10_ID,
      toAmount: String(Math.round(100_000 * 876.7976123456)),
    }));
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(textoError(r)).toMatch(/8 decimales/);
    // Ni el movimiento se guardó…
    const ninguna = await select(A, "transactions", "?select=id");
    expect(ninguna.status).toBe(200);
    expect(ninguna.body).toHaveLength(0);
    // …ni el registro de fx_rates se redondeó o modificó.
    const fx = await select(A, "fx_rates", `?select=rate::text&id=eq.${P10_ID}`);
    expect(fx.status).toBe(200);
    expect(fx.body[0].rate).toBe("876.797612345600");
  });

  it("10 · transferencia manual SIN referencia: sigue funcionando y la edición conserva rate_fx_rate_id nulo", async () => {
    const A = await signUp("mmref-manual");
    const b = await basics(A);
    const t: Transaction = {
      id: uuid(), type: "transfer", date: D_REF, amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: 100_000 * 800, rate: "800", rateEffectiveDate: D_REF, // 800.000,00 VES coherente con 800
      rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
    };
    const r1 = await save(A, t);
    expect(r1.status, textoError(r1)).toBe(200);
    expect(r1.body.transaction.rateFxRateId).toBeUndefined(); // sin referencia no se expone
    const r2 = await save(A, { ...t, description: "editado" }, { expectedVersion: r1.body.transaction.rowVersion });
    expect(r2.status, textoError(r2)).toBe(200);
    const row = await readTx(A, t.id);
    expect(row.rate_fx_rate_id).toBeNull();
    expect(row.rate_verification_method).toBe("declarada-usuario");
  });

  it("11 · saldos exactos con referencia aplicada y snapshot válido por el esquema canónico", async () => {
    const A = await signUp("mmref-saldos");
    const b = await basics(A);
    const t: Transaction = {
      id: uuid(), type: "transfer", date: D_REF, amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: vesDeUsd(100_000), rate: REF_RATE, rateEffectiveDate: D_REF,
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
    };
    expect((await save(A, t)).status).toBe(200);
    const snap = await rpc(A, "get_snapshot");
    expect(snap.status).toBe(200);
    // El snapshot (rate con 12 decimales + rateFxRateId) pasa el esquema completo…
    const data = appDataSchema.parse(fromSnapshot(snap.body));
    const bal = accountBalances(data);
    // …y los saldos se mueven con importes exactos en cada moneda.
    expect(bal.get(b.bank)).toBe(1_000_000 - 100_000);
    expect(bal.get(b.ves)).toBe(1_000_000_000 + vesDeUsd(100_000));
    const refTx = data.transactions.find((x) => x.id === t.id);
    expect(refTx?.rateFxRateId).toBe(REF_ID);
    expect(refTx?.rateVerificationMethod).toBe("seleccionada-fx-rates");
  });

  it("14 · aislamiento: la referencia es dato compartido de solo lectura y nadie ve movimientos ajenos", async () => {
    const A = await signUp("mmref-aisla-a");
    const bA = await basics(A);
    const txA: Transaction = {
      id: uuid(), type: "transfer", date: D_REF, amount: 100_000, accountId: bA.bank, toAccountId: bA.ves,
      toAmount: vesDeUsd(100_000), rate: REF_RATE, rateEffectiveDate: D_REF,
      rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF_ID,
    };
    expect((await save(A, txA)).status).toBe(200);
    const B = await signUp("mmref-aisla-b");
    const bB = await basics(B);
    // B referencia el MISMO registro: fx_rates es lectura compartida legítima.
    expect((await save(B, { ...txA, id: uuid(), accountId: bB.bank, toAccountId: bB.ves })).status).toBe(200);
    // Pero el snapshot de B nunca contiene el movimiento de A.
    const snapB = await rpc(B, "get_snapshot");
    expect(snapB.status).toBe(200);
    const ids = (snapB.body.transactions as { id: string }[]).map((x) => x.id);
    expect(ids).not.toContain(txA.id);
    expect(ids.length).toBe(1);
    // Y B no puede escribir en fx_rates (sin grants de inserción).
    const ins = await insert(B, "fx_rates", [{
      id: uuid(), base_currency: "USD", quote_currency: "VES", rate: "1", effective_date: daysAgo(9999),
      source: "forjado", verification_method: "manual-operador",
    }]);
    expect(ins.status).toBeGreaterThanOrEqual(400);
  });

  it("12 · al cierre, fx_rates intacta: mismo valor, fecha, fuente y método, sin correcciones", async () => {
    const A = await signUp("mmref-cierre");
    const r = await select(A, "fx_rates",
      `?select=id,rate::text,effective_date,source,verification_method,correction_note,corrected_at&id=in.(${REF_ID},${P10_ID})&order=effective_date`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual([
      { id: P10_ID, rate: "876.797612345600", effective_date: D_P10, source: "Intermediario", verification_method: "automatico-verificado", correction_note: null, corrected_at: null },
      { id: REF_ID, rate: "876.797600000000", effective_date: D_REF, source: "BCV", verification_method: "manual-operador", correction_note: null, corrected_at: null },
    ]);
    // El par sigue restringido a USD/VES en la propia tabla (defensa de la comprobación del trigger).
    const eur = await admin("POST", "/api/database/records/fx_rates", [{
      id: uuid(), base_currency: "EUR", quote_currency: "VES", rate: "1", effective_date: daysAgo(9998),
      source: "X", verification_method: "manual-operador",
    }]);
    expect(eur.status).toBeGreaterThanOrEqual(400);
  });
});
