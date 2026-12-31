/**
 * MULTIMONEDA 01A · Trazabilidad de la tasa en transferencias (integración local).
 *
 * Cubre los criterios de aceptación de la fase:
 *  - Coherencia tasa ↔ importe recibido en AMBOS sentidos, validada también en
 *    PostgreSQL (una solicitud manipulada no guarda una tasa contradictoria).
 *  - Orientación canónica VES por 1 USD, con el mismo redondeo (mitad hacia
 *    fuera de cero) en el cliente y en `round`/`trunc` de NUMERIC.
 *  - Procedencia inequívoca: solo «usuario» / «declarada-usuario»; los dominios
 *    de fx_rates (01B) y cualquier fuente libre se rechazan.
 *  - NUMERIC(30,12): persiste12 decimales y el dominio recupera el valor idéntico.
 *  - Edición: conserva la tasa si sigue coherente y vuelve a modo «Sin tasa»
 *    limpiando metadatos SIN perder importes.
 *  - Operaciones sin tasa, NULL antiguos y aislamiento multiusuario intactos.
 */
import { describe, expect, it } from "vitest";
import { fromSnapshot, insert, rpc, select, signUp, uuid, type Res, type Session } from "./local-env";
import { save, type Basics } from "./seed";
import { accountBalances } from "@/domain/calculations";
import { appDataSchema } from "@/validation/schemas";
import { convertUsdMinorToVesMinor, convertVesMinorToUsdMinor, trimRateZeros } from "@/modules/fx/fx-money";
import type { Transaction } from "@/domain/types";

const RATE = "876.7976";
/** Procedencia única válida en un movimiento: la declara quien hace la transferencia. */
const PROC = { rateSource: "usuario", rateVerificationMethod: "declarada-usuario" } as const;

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
  const r = await select(s, "transactions", `?select=amount,to_amount,description,rate::text,rate_effective_date::text,rate_source,rate_verification_method&id=eq.${id}`);
  expect(r.status).toBe(200);
  expect(r.body).toHaveLength(1);
  return r.body[0] as { amount: number | string; to_amount: number | string; description: string | null; rate: string | null; rate_effective_date: string | null; rate_source: string | null; rate_verification_method: string | null };
}

/** Payload crudo contra la RPC (tal como lo recibiría una solicitud manipulada; enteros en texto). */
function raw(s: Session, tx: Record<string, unknown>): Promise<Res> {
  return rpc(s, "save_transaction", { p_request_id: uuid(), p_tx: tx });
}

/** Transferencia USD→VES de100,00 USD con la tasa canónica; los enteros van como texto. */
function payloadUsdToVes(b: Basics, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: uuid(), type: "transfer", date: "2026-10-13", amount: "100000", accountId: b.bank, toAccountId: b.ves,
    toAmount: "87679760", rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC, ...over,
  };
}

describe("MULTIMONEDA 01A · trazabilidad de tasa en transferencias", () => {
  it("USD -> VES con tasa manual: guarda tasa, fecha y procedencia inequívoca", async () => {
    const A = await signUp("mm-usdves");
    const b = await basics(A);
    const recibido = convertUsdMinorToVesMinor(100_000n, RATE)!; // céntimos VES
    const id = uuid();
    const r = await save(A, {
      id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: Number(recibido), rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC,
    });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.rate).toBe("876.797600000000"); // NUMERIC(30,12):12 decimales en persistencia
    expect(row.rate_effective_date).toBe("2026-10-13");
    expect(row.rate_source).toBe("usuario");
    expect(row.rate_verification_method).toBe("declarada-usuario");
    expect(Number(row.amount)).toBe(100_000);
    expect(Number(row.to_amount)).toBe(Number(recibido));
  });

  it("VES -> USD con la MISMA orientación canónica (VES por 1 USD)", async () => {
    const A = await signUp("mm-vesusd");
    const b = await basics(A);
    const recibido = convertVesMinorToUsdMinor(876_797_600n, RATE)!; // céntimos USD
    const id = uuid();
    const r = await save(A, {
      id, type: "transfer", date: "2026-10-13", amount: 876_797_600, accountId: b.ves, toAccountId: b.bank,
      toAmount: Number(recibido), rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC,
    });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    // La tasa guardada es VES por 1 USD, NO su inversa.
    expect(row.rate).toBe("876.797600000000");
    expect(Number(row.to_amount)).toBe(Number(recibido));
    expect(Number(recibido)).toBe(1_000_000); // 8.767.976,00 VES / 876.7976 = 10.000,00 USD
  });

  it("transferencia sin tasa: comportamiento heredado, metadatos NULL", async () => {
    const A = await signUp("mm-sintasa");
    const b = await basics(A);
    const id = uuid();
    const r = await save(A, { id, type: "transfer", date: "2026-10-13", amount: 50_000, accountId: b.bank, toAccountId: b.ves, toAmount: 1_800_000 });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.rate).toBeNull();
    expect(row.rate_effective_date).toBeNull();
    expect(row.rate_source).toBeNull();
    expect(row.rate_verification_method).toBeNull();
    expect(Number(row.to_amount)).toBe(1_800_000);
  });

  it("tasa inválida (cero, negativa, texto, vacía) se rechaza", async () => {
    const A = await signUp("mm-badrate");
    const b = await basics(A);
    for (const mala of ["0", "-5", "abc", ""]) {
      const r = await raw(A, payloadUsdToVes(b, { rate: mala }));
      expect(r.status, `tasa «${mala}»`).toBeGreaterThanOrEqual(400);
    }
  });

  it("metadatos incoherentes (sin fecha, fecha posterior, sin procedencia, o sin tasa) se rechazan", async () => {
    const A = await signUp("mm-badmeta");
    const b = await basics(A);
    const sinFecha = await raw(A, payloadUsdToVes(b, { rateEffectiveDate: undefined }));
    expect(sinFecha.status).toBeGreaterThanOrEqual(400);
    const fechaFutura = await raw(A, payloadUsdToVes(b, { rateEffectiveDate: "2026-10-14" }));
    expect(fechaFutura.status).toBeGreaterThanOrEqual(400);
    const sinFuente = await raw(A, payloadUsdToVes(b, { rateSource: undefined }));
    expect(sinFuente.status).toBeGreaterThanOrEqual(400);
    const sinMetodo = await raw(A, payloadUsdToVes(b, { rateVerificationMethod: undefined }));
    expect(sinMetodo.status).toBeGreaterThanOrEqual(400);
    // Metadatos SIN tasa: también se rechazan (van juntos o no van).
    const soloFuente = await raw(A, payloadUsdToVes(b, { rate: undefined }));
    expect(soloFuente.status).toBeGreaterThanOrEqual(400);
  });

  it("tasa en operación que no es transferencia entre monedas se rechaza", async () => {
    const A = await signUp("mm-nottransfer");
    const b = await basics(A);
    // Ingreso (no transferencia) con tasa.
    const ingreso = await raw(A, { id: uuid(), type: "income", date: "2026-10-13", amount: "1000", accountId: b.bank, categoryId: b.food, rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC });
    expect(ingreso.status).toBeGreaterThanOrEqual(400);
    // Misma moneda (USD → USD) con tasa: tampoco aplica.
    const mismoConico = await raw(A, payloadUsdToVes(b, { toAccountId: b.savings, toAmount: "100000" }));
    expect(mismoConico.status).toBeGreaterThanOrEqual(400);
  });

  it("solicitud manipulada: el importe recibido debe corresponder EXACTAMENTE a la tasa (ambos sentidos)", async () => {
    const A = await signUp("mm-incoherente");
    const b = await basics(A);
    const nuncaId = uuid();
    // USD → VES: con876,7976 la cuenta destino debe recibir 876.797,60 VES, no10.000,00.
    const usdVes = await raw(A, payloadUsdToVes(b, { id: nuncaId, toAmount: "1000000" }));
    expect(usdVes.status).toBeGreaterThanOrEqual(400);
    // VES → USD:8.767.976,00 VES a876,7976 =10.000,00 USD exactos, no9.999,99.
    const vesUsd = await raw(A, {
      id: uuid(), type: "transfer", date: "2026-10-13", amount: "876797600", accountId: b.ves, toAccountId: b.bank,
      toAmount: "999999", rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC,
    });
    expect(vesUsd.status).toBeGreaterThanOrEqual(400);
    // Tasa declarada SIN importe recibido: imposible de derivar, se rechaza.
    const sinRecibido = await raw(A, payloadUsdToVes(b, { toAmount: null }));
    expect(sinRecibido.status).toBeGreaterThanOrEqual(400);
    // Y nada de lo rechazado llegó a guardarse.
    const nada = await select(A, "transactions", `?select=id&id=eq.${nuncaId}`);
    expect(nada.status).toBe(200);
    expect(nada.body).toHaveLength(0);
  });

  it("procedencia falsificada se rechaza: ni fx_rates (01B) ni verificación de terceros", async () => {
    const A = await signUp("mm-procfalsa");
    const b = await basics(A);
    for (const fuente of ["manual-operador", "automatico-tercero", "bcv", ""]) {
      const r = await raw(A, payloadUsdToVes(b, { rateSource: fuente }));
      expect(r.status, `rateSource «${fuente}»`).toBeGreaterThanOrEqual(400);
    }
    for (const metodo of ["manual-operador", "automatico-verificado", "bcv", ""]) {
      const r = await raw(A, payloadUsdToVes(b, { rateVerificationMethod: metodo }));
      expect(r.status, `rateVerificationMethod «${metodo}»`).toBeGreaterThanOrEqual(400);
    }
    // Ninguna variante se guardó.
    const ninguna = await select(A, "transactions", "?select=id");
    expect(ninguna.status).toBe(200);
    expect(ninguna.body).toHaveLength(0);
  });

  it("redondeo mitad hacia fuera en ambos sentidos: idéntico en cliente y PostgreSQL", async () => {
    const A = await signUp("mm-rounding");
    const b = await basics(A);
    //0,01 USD ×0,5 =0,005 VES → empate exacto →1 céntimo (hacia fuera).
    const idUsd = uuid();
    expect((await save(A, {
      id: idUsd, type: "transfer", date: "2026-10-13", amount: 1, accountId: b.bank, toAccountId: b.ves,
      toAmount: Number(convertUsdMinorToVesMinor(1n, "0.5")), rate: "0.5", rateEffectiveDate: "2026-10-13", ...PROC,
    })).status).toBe(200);
    expect(convertUsdMinorToVesMinor(1n, "0.5")).toBe(1n);
    expect(Number((await readTx(A, idUsd)).to_amount)).toBe(1);
    //20 céntimos VES ÷8 =2,5 → empate exacto →3 céntimos USD (hacia fuera).
    const idVes = uuid();
    expect((await save(A, {
      id: idVes, type: "transfer", date: "2026-10-13", amount: 20, accountId: b.ves, toAccountId: b.bank,
      toAmount: Number(convertVesMinorToUsdMinor(20n, "8")), rate: "8", rateEffectiveDate: "2026-10-13", ...PROC,
    })).status).toBe(200);
    expect(convertVesMinorToUsdMinor(20n, "8")).toBe(3n);
    expect(Number((await readTx(A, idVes)).to_amount)).toBe(3);
    // Sin empate:33,33… →33 y34 según toca, también verificadas.
    const idTrunc = uuid();
    expect((await save(A, {
      id: idTrunc, type: "transfer", date: "2026-10-13", amount: 100, accountId: b.ves, toAccountId: b.bank,
      toAmount: Number(convertVesMinorToUsdMinor(100n, "3")), rate: "3", rateEffectiveDate: "2026-10-13", ...PROC,
    })).status).toBe(200);
    expect(convertVesMinorToUsdMinor(100n, "3")).toBe(33n);
    expect(Number((await readTx(A, idTrunc)).to_amount)).toBe(33);
  });

  it("NUMERIC(30,12):8 decimales significativos se persisten con12 y el dominio recupera el valor idéntico", async () => {
    const A = await signUp("mm-12dec");
    const b = await basics(A);
    const rate = "36.12345679";
    const esperado = convertUsdMinorToVesMinor(100_000n, rate)!; //3.612.345,679 → 3.612.346
    expect(esperado).toBe(3_612_346n);
    const id = uuid();
    const r = await save(A, {
      id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: Number(esperado), rate, rateEffectiveDate: "2026-10-13", ...PROC,
    });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.rate).toBe("36.123456790000"); //12 decimales en persistencia
    expect(Number(row.to_amount)).toBe(3_612_346);
    expect(trimRateZeros(row.rate!)).toBe(rate); // el dominio recupera exactamente lo escrito
  });

  it("01A.2 precisión: PG acepta 12 decimales con ceros finales y RECHAZA 12 significativos (nunca trunca)", async () => {
    const A = await signUp("mm-prec12");
    const b = await basics(A);
    // (a) Relleno de NUMERIC(30,12): "876.797600000000" == trunc(rate, 8) → válido.
    const idRelleno = uuid();
    const relleno = Number(convertUsdMinorToVesMinor(100_000n, RATE)!);
    const okRelleno = await raw(A, payloadUsdToVes(b, { id: idRelleno, rate: "876.797600000000", toAmount: String(relleno) }));
    expect(okRelleno.status).toBe(200);
    expect((await readTx(A, idRelleno)).rate).toBe("876.797600000000");
    // (b) 8 significativos con relleno mixto: "876.797612340000" == trunc a 8 → válido.
    const id8 = uuid();
    const r8 = "876.79761234";
    const recv8 = Number(convertUsdMinorToVesMinor(100_000n, r8)!);
    const ok8 = await raw(A, payloadUsdToVes(b, { id: id8, rate: "876.797612340000", toAmount: String(recv8) }));
    expect(ok8.status).toBe(200);
    expect((await readTx(A, id8)).rate).toBe("876.797612340000");
    // (c) 12 decimales SIGNIFICATIVOS: rechazado en PostgreSQL (sin truncar en silencio).
    // El recibido se calcula aquí con BigInt puro (el dominio rechaza >8 decimales):
    // 100.000 × 876,797612345678 = 87.679.761,2345678 → 87.679.761 (mitad hacia fuera).
    const nuncaId = uuid();
    const recv12 = Number((100_000n * 876_797_612_345_678n) / 10n ** 12n);
    expect(recv12).toBe(87_679_761);
    const mal = await raw(A, payloadUsdToVes(b, { id: nuncaId, rate: "876.797612345678", toAmount: String(recv12) }));
    expect(mal.status).toBeGreaterThanOrEqual(400);
    // El código del error va en `message` ("validation") y el texto en `details`
    // (nombre del campo en la respuesta de PostgREST).
    expect(`${mal.body.message} ${mal.body.details ?? ""}`).toMatch(/8 decimales/);
    // Y la fila rechazada NO existe (nada se guarda a medias).
    const huérfanas = await select(A, "transactions", `?select=id&id=eq.${nuncaId}`);
    expect(huérfanas.status).toBe(200);
    expect(huérfanas.body).toHaveLength(0);
  });

  it("editar: conserva la tasa si sigue coherente y vuelve a «Sin tasa» sin perder importes", async () => {
    const A = await signUp("mm-editmode");
    const b = await basics(A);
    const id = uuid();
    const recibido = Number(convertUsdMinorToVesMinor(100_000n, RATE)!);
    const conTasa = (over: Partial<Transaction> = {}): Transaction => ({
      id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: recibido, rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC, ...over,
    });
    expect((await save(A, conTasa())).status).toBe(200); // v1
    // (a) Una edición que contradice la tasa se rechaza y NO cambia nada.
    const contradicha = await save(A, conTasa({ toAmount: 1_000_000 }), { expectedVersion: "1" });
    expect(contradicha.status).toBeGreaterThanOrEqual(400);
    let row = await readTx(A, id);
    expect(Number(row.to_amount)).toBe(recibido);
    // (b) Una edición válida con tasa la conserva intacta.
    expect((await save(A, conTasa({ description: "viaje" }), { expectedVersion: "1" })).status).toBe(200); // v2
    row = await readTx(A, id);
    expect(row.rate).toBe("876.797600000000");
    expect(row.rate_source).toBe("usuario");
    expect(row.description).toBe("viaje");
    // (c) Vuelta a modo «Sin tasa»: limpia tasa y metadatos, conserva importes y descripción.
    const sinTasa: Transaction = { id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves, toAmount: recibido, description: "viaje" };
    expect((await save(A, sinTasa, { expectedVersion: "2" })).status).toBe(200); // v3
    row = await readTx(A, id);
    expect(row.rate).toBeNull();
    expect(row.rate_effective_date).toBeNull();
    expect(row.rate_source).toBeNull();
    expect(row.rate_verification_method).toBeNull();
    expect(Number(row.amount)).toBe(100_000);
    expect(Number(row.to_amount)).toBe(recibido);
    expect(row.description).toBe("viaje");
  });

  it("editar una transferencia antigua sin tasa no inventa metadatos", async () => {
    const A = await signUp("mm-editold");
    const b = await basics(A);
    const id = uuid();
    expect((await save(A, { id, type: "transfer", date: "2026-10-10", amount: 100_000, accountId: b.bank, toAccountId: b.ves, toAmount: 1_000_000 })).status).toBe(200);
    // Edición: cambia la descripción, sin tasa.
    const r = await save(A, { id, type: "transfer", date: "2026-10-10", amount: 100_000, accountId: b.bank, toAccountId: b.ves, toAmount: 1_000_000, description: "editado" }, { expectedVersion: "1" });
    expect(r.status).toBe(200);
    const row = await readTx(A, id);
    expect(row.rate).toBeNull();
    expect(row.rate_source).toBeNull();
    expect(row.description ?? "").toBe("editado");
  });

  it("doble envío: idéntico sigue siendo idempotente; con distinta tasa, conflicto (no se sobrescribe)", async () => {
    const A = await signUp("mm-idem");
    const b = await basics(A);
    const t: Transaction = {
      id: uuid(), type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: 87_679_760, rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC,
    };
    const requestId = uuid();
    expect((await save(A, t, { requestId })).status).toBe(200);
    // Reenvío con el MISMO request: replay del resultado guardado, nada se duplica.
    const replay = await save(A, t, { requestId });
    expect([replay.status, replay.body.replayed]).toEqual([200, true]);
    // Otra petición con contenido idéntico (la comparación incluye la tasa): duplicado inocuo.
    const dup = await save(A, t);
    expect([dup.status, dup.body.duplicate]).toEqual([200, true]);
    // Reenvío con OTRA tasa (mismo id, sin versión): id_conflict, jamás un duplicado silencioso.
    const otra = await save(A, { ...t, rate: "800", toAmount: 80_000_000 });
    expect(otra.status).toBeGreaterThanOrEqual(400);
    const row = await readTx(A, t.id);
    expect(row.rate).toBe("876.797600000000");
    expect(Number(row.to_amount)).toBe(87_679_760);
  });

  it("aislamiento RLS: otro usuario no ve la tasa de la transferencia", async () => {
    const A = await signUp("mm-rls-a");
    const B = await signUp("mm-rls-b");
    const b = await basics(A);
    const id = uuid();
    expect((await save(A, {
      id, type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: 87_679_760, rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC,
    })).status).toBe(200);
    const r = await select(B, "transactions", `?select=rate&id=eq.${id}`);
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(0);
  });

  it("saldos y snapshot: importes exactos por moneda y la tasa de12 decimales valida en el esquema canónico", async () => {
    const A = await signUp("mm-saldos");
    const b = await basics(A);
    const recibido = Number(convertUsdMinorToVesMinor(100_000n, RATE)!);
    expect((await save(A, {
      id: uuid(), type: "transfer", date: "2026-10-13", amount: 100_000, accountId: b.bank, toAccountId: b.ves,
      toAmount: recibido, rate: RATE, rateEffectiveDate: "2026-10-13", ...PROC,
    })).status).toBe(200);
    const snap = await rpc(A, "get_snapshot");
    expect(snap.status).toBe(200);
    // El snapshot (rate con12 decimales) pasa el esquema canónico completo…
    const data = appDataSchema.parse(fromSnapshot(snap.body));
    const bal = accountBalances(data);
    // …y los saldos se mueven con importes exactos en cada moneda.
    expect(bal.get(b.bank)).toBe(1_000_000 - 100_000);
    expect(bal.get(b.ves)).toBe(1_000_000_000 + recibido);
    const tasa = data.transactions.find((t) => t.rate !== undefined);
    expect(tasa?.rate).toBe("876.797600000000");
    expect(tasa?.rateSource).toBe("usuario");
  });
});
