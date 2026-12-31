import { describe, expect, it } from "vitest";
import { accountBalances, availableByCurrency, budgetUsage, expenseByCategory, monthlySeries, netWorthByCurrency, periodSummary, sortTransactions } from "@/domain/calculations";
import { addMonths, isValidISODate } from "@/domain/dates";
import { positionOf, txsByInvestment } from "@/domain/investments";
import { checkIntegrity, checkTransaction } from "@/domain/rules";
import { RATE_SOURCES, RATE_VERIFICATION_METHODS, type Account, type AppData, type Transaction } from "@/domain/types";
import { buildDemoData } from "@/demo/seed";
import { createLocalStorageRepository, STORAGE_KEY } from "@/repositories/local-storage-repository";
import { appDataSchema, transactionFormSchema, transactionSchema, type TransactionFormValues } from "@/validation/schemas";
import { buildTransaction, toFormValues } from "@/modules/transactions/build";
import { base, buy, tx, UNIT, withTx } from "./helpers";

describe("saldos y transferencias", () => {
  it("las transferencias mueven saldo sin crear ingreso ni gasto", () => {
    const data = withTx(tx({ type: "transfer", amount: 30000, toAmount: 30000, accountId: "a", toAccountId: "b" }));
    const bal = accountBalances(data);
    expect(bal.get("a")).toBe(70000);
    expect(bal.get("b")).toBe(30000);
    expect(availableByCurrency(data).USD).toBe(100000); // total sin cambios: sin duplicación
    const s = periodSummary(data, "2026-03", "2026-03");
    expect(s.income).toEqual({});
    expect(s.expense).toEqual({});
  });
  it("transferencia entre monedas acredita toAmount y no mezcla monedas", () => {
    const t = tx({ type: "transfer", amount: 1000, toAmount: 36500, accountId: "a", toAccountId: "c" });
    expect(checkTransaction(t, base)).toBeNull();
    expect(availableByCurrency(withTx(t))).toEqual({ USD: 99000, VES: 36500 });
  });
  it("exige igualdad de importes en la misma moneda y destino distinto", () => {
    expect(checkTransaction(tx({ type: "transfer", amount: 1000, toAmount: 900, accountId: "a", toAccountId: "b" }), base)).not.toBeNull();
    const same = { id: "x", type: "transfer", date: "2026-03-01", amount: 1, accountId: "a", toAccountId: "a", toAmount: 1 };
    expect(transactionSchema.safeParse(same).success).toBe(false);
  });
  it("ingresos y gastos afectan saldo y resumen", () => {
    const data = withTx(tx({ type: "income", amount: 50000, accountId: "a", categoryId: "pay" }), tx({ type: "expense", amount: 12345, accountId: "a", categoryId: "food" }));
    expect(accountBalances(data).get("a")).toBe(137655);
    expect(periodSummary(data, "2026-03", "2026-03").result.USD).toBe(37655);
  });
});

describe("editar y eliminar (estado resultante determinista)", () => {
  const t1 = tx({ type: "expense", amount: 1000, accountId: "a", categoryId: "food", date: "2026-02-10" });
  const t2 = tx({ type: "transfer", amount: 5000, toAmount: 5000, accountId: "a", toAccountId: "b", date: "2026-02-11" });
  const t3 = tx({ type: "income", amount: 20000, accountId: "a", categoryId: "pay", date: "2026-03-01" });
  const all = withTx(t1, t2, t3);

  it("eliminar revierte exactamente el efecto", () => {
    const without = { ...all, transactions: [t1, t3] };
    expect(accountBalances(without).get("b")).toBe(0);
    expect(accountBalances(without).get("a")).toBe(100000 - 1000 + 20000);
    expect(checkIntegrity(without)).toBeNull();
  });
  it("editar importe, cuenta o fecha recalcula sin residuos", () => {
    const edited = { ...all, transactions: [{ ...t1, amount: 1500, accountId: "b", date: "2026-03-05" }, t2, t3] };
    expect(accountBalances(edited).get("a")).toBe(100000 - 5000 + 20000);
    expect(accountBalances(edited).get("b")).toBe(5000 - 1500);
    expect(periodSummary(edited, "2026-02", "2026-02").expense).toEqual({}); // salió de febrero
    expect(periodSummary(edited, "2026-03", "2026-03").expense.USD).toBe(1500);
  });
  it("cambiar una transferencia a otra moneda exige toAmount coherente", () => {
    expect(checkTransaction({ ...t2, toAccountId: "c" }, all)).toBeNull(); // permitido: toAmount es el recibido
    expect(accountBalances({ ...all, transactions: [{ ...t2, toAccountId: "c", toAmount: 182500 }] }).get("c")).toBe(182500);
  });
  it("cambiar de categoría a una del tipo equivocado se rechaza", () => {
    expect(checkTransaction({ ...t1, categoryId: "pay" }, all)).toMatch(/no corresponde/);
  });
  it("fechas anteriores: el saldo histórico se reconstruye por fecha", () => {
    expect(accountBalances(all, "2026-02-10").get("a")).toBe(99000);
    expect(accountBalances(all, "2026-02-28").get("a")).toBe(94000);
    expect(netWorthByCurrency(all, "2026-02-28").USD).toBe(94000 + 5000);
  });
  it("operaciones inválidas", () => {
    expect(checkTransaction({ ...t1, accountId: "zzz" }, all)).toMatch(/cuenta no existe/);
    expect(checkTransaction({ ...t1, categoryId: "zzz" }, all)).toMatch(/categoría no existe/);
    expect(checkTransaction(t1, all, "2026-02-09")).toMatch(/futura/);
    expect(checkTransaction(t1, all, "2026-02-10")).toBeNull();
  });
  it("ordenación: reciente primero y, a igual fecha, el último registrado primero", () => {
    const a = tx({ type: "expense", amount: 1, accountId: "a", categoryId: "food", date: "2026-03-01" });
    const b = tx({ type: "expense", amount: 1, accountId: "a", categoryId: "food", date: "2026-03-05" });
    const c = tx({ type: "expense", amount: 1, accountId: "a", categoryId: "food", date: "2026-03-05" });
    expect(sortTransactions([a, b, c]).map((t) => t.id)).toEqual([c.id, b.id, a.id]);
  });
});

describe("validación", () => {
  const ok = { id: "x", type: "expense", date: "2026-02-10", amount: 100, accountId: "a", categoryId: "food" };
  it("fechas imposibles y formato", () => {
    expect(isValidISODate("2026-02-28")).toBe(true);
    expect(isValidISODate("2024-02-29")).toBe(true);
    for (const bad of ["2026-02-31", "2026-13-01", "2026-00-10", "2026-2-1", "hoy", ""]) expect(isValidISODate(bad)).toBe(false);
    expect(transactionSchema.safeParse({ ...ok, date: "2026-02-31" }).success).toBe(false);
  });
  it("importes: enteros positivos y con tope", () => {
    expect(transactionSchema.safeParse(ok).success).toBe(true);
    for (const amount of [0, -1, 1.5, 1e12 + 1, Number.NaN]) expect(transactionSchema.safeParse({ ...ok, amount }).success).toBe(false);
  });
  it("campos de inversión solo donde corresponden", () => {
    expect(transactionSchema.safeParse({ ...ok, quantity: 5 }).success).toBe(false); // gasto con cantidad
    expect(transactionSchema.safeParse({ ...ok, type: "investment", categoryId: undefined, investmentId: "i", quantity: 5 }).success).toBe(true);
    expect(transactionSchema.safeParse({ ...ok, type: "investment", categoryId: undefined, investmentId: "i", closesPosition: true }).success).toBe(false);
    expect(transactionSchema.safeParse({ ...ok, type: "divestment", categoryId: undefined, investmentId: "i", closesPosition: true }).success).toBe(true);
    expect(transactionSchema.safeParse({ ...ok, type: "divestment", categoryId: undefined }).success).toBe(false);
  });
  it("el formulario rechaza fechas futuras, importe 0 y texto", () => {
    const f = toFormValues({ ...(ok as Transaction), amount: 1000 });
    expect(transactionFormSchema.safeParse(f).success).toBe(true);
    expect(transactionFormSchema.safeParse({ ...f, date: "2999-01-01" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...f, amount: "0" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...f, amount: "abc" }).success).toBe(false);
  });
  it("el constructor usa los decimales de la moneda y solo los campos de su tipo", () => {
    const f = toFormValues({ ...(ok as Transaction), amount: 1000 });
    const r = buildTransaction({ ...f, amount: "12,34", description: "  hola " }, base.accounts, "id1");
    expect(r).toEqual({ tx: { id: "id1", type: "expense", date: "2026-02-10", amount: 1234, accountId: "a", categoryId: "food", description: "hola" } });
    const cross = buildTransaction({ ...f, type: "transfer", toAccountId: "c", toAmount: "" }, base.accounts, "id2");
    expect("error" in cross && cross.error.field).toBe("toAmount");
    const sale = buildTransaction({ ...f, type: "divestment", investmentId: "i", quantity: "0,5", closesPosition: true }, base.accounts, "id3");
    expect("tx" in sale && sale.tx).toMatchObject({ type: "divestment", quantity: 50_000_000, closesPosition: true });
    expect("tx" in sale && "categoryId" in sale.tx).toBe(false);
  });
});

describe("MULTIMONEDA 01A · coherencia tasa↔recibido y procedencia inequívoca", () => {
  const form = (over: Partial<TransactionFormValues> = {}): TransactionFormValues => ({
    type: "transfer", amount: "1000", date: "2026-03-10", accountId: "a", toAccountId: "c",
    toAmount: "", categoryId: "", investmentId: "", quantity: "", closesPosition: false,
    description: "", rate: "", rateEffectiveDate: "", rateSource: "", rateVerificationMethod: "",
    rateFxRateId: "",
    fee: "",
    ...over,
  });
  const procedencia = { rateSource: "usuario", rateVerificationMethod: "declarada-usuario" } as const;
  const coherente: Transaction = {
    id: "x1", type: "transfer", date: "2026-03-10", amount: 100_000, accountId: "a", toAccountId: "c",
    toAmount: 3_650_000, rate: "36.5", rateEffectiveDate: "2026-03-10", ...procedencia,
  };

  it("los dominios de procedencia en un movimiento son CERRADOS: «usuario» con verificación declarada o de fx_rates", () => {
    expect(RATE_SOURCES).toEqual(["usuario"]);
    // 01B: el segundo valor SOLO es válido acompañado de rateFxRateId (el
    // servidor y el esquema lo exigen); sigue vedado declarar un tercero.
    expect(RATE_VERIFICATION_METHODS).toEqual(["declarada-usuario", "seleccionada-fx-rates"]);
  });

  it("con tasa explícita el recibido se DERIVA (BigInt) y la procedencia la fija el constructor", () => {
    const r = buildTransaction(form({ rate: "36,5", rateEffectiveDate: "2026-03-10" }), base.accounts, "t-tasa");
    expect("tx" in r && r.tx).toMatchObject({
      amount: 100_000, toAmount: 3_650_000, rate: "36.5",
      rateEffectiveDate: "2026-03-10", rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
    });
    // VES → USD con la MISMA orientación canónica (VES por 1 USD, no la inversa).
    const inv = buildTransaction(form({ amount: "3650", accountId: "c", toAccountId: "a", rate: "36,5", rateEffectiveDate: "2026-03-10" }), base.accounts, "t-inv");
    expect("tx" in inv && inv.tx).toMatchObject({ amount: 365_000, toAmount: 10_000, rate: "36.5" });
  });

  it("un recibido a mano que contradice la tasa se RECHAZA (no se reescribe en silencio)", () => {
    const r = buildTransaction(form({ rate: "36,5", rateEffectiveDate: "2026-03-10", toAmount: "999" }), base.accounts, "t-bad");
    expect("error" in r && r.error.field).toBe("toAmount");
    expect("error" in r && r.error.message).toMatch(/debe recibir/);
  });

  it("modo «Sin tasa»: manda lo recibido y NO se arrastran tasa ni metadatos", () => {
    const r = buildTransaction(form({ toAmount: "3650" }), base.accounts, "t-libre");
    expect("tx" in r && r.tx).toMatchObject({ amount: 100_000, toAmount: 365_000 });
    expect("tx" in r && "rate" in r.tx).toBe(false);
    expect("tx" in r && "rateSource" in r.tx).toBe(false);
    expect("tx" in r && "rateVerificationMethod" in r.tx).toBe(false);
  });

  it("la tasa del servidor (NUMERIC de12 decimales) se normaliza al formulario y al volver a guardar", () => {
    const desdeServidor: Transaction = {
      ...coherente, rate: "36.500000000000",
    };
    const f = toFormValues(desdeServidor, "USD", "VES");
    expect(f.rate).toBe("36.5"); // el campo de edición sigue siendo1–8 decimales
    expect(transactionFormSchema.safeParse(f).success).toBe(true);
    const r = buildTransaction(f, base.accounts, "t-vuelta");
    expect("tx" in r && r.tx).toMatchObject({ rate: "36.5", toAmount: 3_650_000, rateSource: "usuario" });
  });

  it("checkTransaction valida la coherencia con las monedas REALES de las cuentas del servidor", () => {
    expect(checkTransaction(coherente, base)).toBeNull();
    expect(checkTransaction({ ...coherente, toAmount: 3_650_001 }, base)).toMatch(/no corresponde/);
    expect(checkTransaction({ ...coherente, toAmount: undefined }, base)).toMatch(/no corresponde/);
    // Misma moneda con tasa (a → b, ambas USD): rechazado aunque los importes cuadren.
    expect(checkTransaction({ ...coherente, toAccountId: "b", toAmount: 100_000 }, base)).toMatch(/solo aplica/);
    // Tasa con un par distinto de USD↔VES (aquí USDT→VES): rechazado.
    const conUsdt: AppData = { ...base, accounts: [...base.accounts, { id: "u", name: "USDT", type: "wallet", currency: "USDT", openingBalance: 0 }] };
    expect(checkTransaction({ ...coherente, accountId: "u" }, conUsdt)).toMatch(/solo aplica/);
    // Y se detecta también sobre TODO el conjunto (nada se aplica a medias).
    expect(checkIntegrity(withTx(coherente))).toBeNull();
    expect(checkIntegrity(withTx({ ...coherente, toAmount: 1 }))).toMatch(/no corresponde/);
  });

  it("el esquema canónico exige procedencia válida y rechaza la de fx_rates (01B)", () => {
    const sinProcedencia = { ...coherente };
    delete sinProcedencia.rateSource;
    delete sinProcedencia.rateVerificationMethod;
    expect(transactionSchema.safeParse(coherente).success).toBe(true);
    expect(transactionSchema.safeParse(sinProcedencia).success).toBe(false); // tasa sin procedencia
    for (const fuente of ["manual-operador", "automatico-tercero", "bcv"]) {
      expect(transactionSchema.safeParse({ ...coherente, rateSource: fuente }).success, fuente).toBe(false);
    }
    for (const metodo of ["manual-operador", "automatico-verificado"]) {
      expect(transactionSchema.safeParse({ ...coherente, rateVerificationMethod: metodo }).success, metodo).toBe(false);
    }
    // Sin tasa no hay metadatos que admitir…
    const libre: Transaction = { id: "x2", type: "transfer", date: "2026-03-10", amount: 100, accountId: "a", toAccountId: "b", toAmount: 100 };
    expect(transactionSchema.safeParse(libre).success).toBe(true);
    // …y metadatos SIN tasa se rechazan.
    expect(transactionSchema.safeParse({ ...libre, rateSource: "usuario" }).success).toBe(false);
    // La tasa solo pertenece a transferencias.
    expect(transactionSchema.safeParse({ ...coherente, id: "x3", type: "income", categoryId: "food" }).success).toBe(false);
    // NUMERIC(30,12): el relleno de ceros vale (mismo valor),9+ decimales reales no.
    expect(transactionSchema.safeParse({ ...coherente, rate: "36.500000000000" }).success).toBe(true);
    expect(transactionSchema.safeParse({ ...coherente, rate: "36.123456789" }).success).toBe(false);
    expect(transactionSchema.safeParse({ ...coherente, rate: "0" }).success).toBe(false);
  });

  it("el formulario acepta el relleno del servidor, exige coherencia y no ofrece procedencias automáticas", () => {
    const f = form({ rate: "36.500000000000", rateEffectiveDate: "2026-03-10" });
    expect(transactionFormSchema.safeParse(f).success).toBe(true); // relleno de NUMERIC,8 significativos
    expect(transactionFormSchema.safeParse({ ...f, rate: "36.123456789" }).success).toBe(false); //9 reales
    expect(transactionFormSchema.safeParse({ ...f, rate: "", rateEffectiveDate: "" }).success).toBe(true); // modo sin tasa
    expect(transactionFormSchema.safeParse({ ...f, rate: "" }).success).toBe(false); // metadatos sin tasa
    expect(transactionFormSchema.safeParse({ ...f, rateEffectiveDate: "2026-03-11" }).success).toBe(false); // fecha posterior al movimiento
    expect(transactionFormSchema.safeParse({ ...f, type: "expense", categoryId: "food" }).success).toBe(false); // tasa fuera de transferencias
  });
});

describe("MULTIMONEDA 01A.2 · par tasable (solo USD↔VES), límites y positividad", () => {
  const conUsdt: Account[] = [...base.accounts, { id: "u", name: "USDT", type: "wallet", currency: "USDT", openingBalance: 0 }];
  const form = (over: Partial<TransactionFormValues> = {}): TransactionFormValues => ({
    type: "transfer", amount: "1000", date: "2026-03-10", accountId: "a", toAccountId: "c",
    toAmount: "", categoryId: "", investmentId: "", quantity: "", closesPosition: false,
    description: "", rate: "", rateEffectiveDate: "", rateSource: "", rateVerificationMethod: "",
    rateFxRateId: "",
    fee: "",
    ...over,
  });
  const fecha = "2026-03-10";

  it("la tasa se RECHAZA en pares que no son USD↔VES (USDT u otros)", () => {
    const r = buildTransaction(form({ toAccountId: "u", rate: "36,5", rateEffectiveDate: fecha }), conUsdt, "t-usdt");
    expect("error" in r && r.error.field).toBe("rate");
    expect("error" in r && r.error.message).toBe("La tasa solo aplica a transferencias entre USD y VES");
    // Incluso con el par en orden invers (USDT→VES: from no es USD/VES tasable).
    const r2 = buildTransaction(form({ amount: "10", accountId: "u", toAccountId: "c", rate: "36,5", rateEffectiveDate: fecha }), conUsdt, "t-usdt2");
    expect("error" in r2 && r2.error.field).toBe("rate");
  });

  it("las transferencias MANUALES con USDT siguen funcionando sin tasa", () => {
    const r = buildTransaction(form({ toAccountId: "u", toAmount: "9.90" }), conUsdt, "t-usdt-libre");
    expect("tx" in r && r.tx).toMatchObject({ amount: 100_000, toAmount: 990 });
    expect("tx" in r && "rate" in r.tx).toBe(false);
  });

  it("el importe derivado de la tasa respeta MAX_MINOR (sin desbordar)", () => {
    // 1000 USD × 999.999.999 VES/USD = 999.999.999.000 céntimos VES > MAX_MINOR.
    const r = buildTransaction(form({ rate: "999999999", rateEffectiveDate: fecha }), base.accounts, "t-overflow");
    expect("error" in r && r.error.field).toBe("rate");
    expect("error" in r && r.error.message).toMatch(/supera el máximo/);
    // Por debajo del límite sigue derivando sin error.
    const ok = buildTransaction(form({ amount: "10", rate: "99999999", rateEffectiveDate: fecha }), base.accounts, "t-limite");
    expect("tx" in ok && ok.tx).toMatchObject({ toAmount: 99_999_999_000 });
  });

  it("el formulario rechaza tasa cero, negativa y con más de 8 decimales significativos", () => {
    const f = form({ rate: "36,5", rateEffectiveDate: fecha });
    expect(transactionFormSchema.safeParse(f).success).toBe(true);
    expect(transactionFormSchema.safeParse({ ...f, rate: "0" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...f, rate: "0.000" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...f, rate: "-5" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...f, rate: "abc" }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...f, rate: "876.797612345678" }).success).toBe(false); // 12 significativos
    expect(transactionFormSchema.safeParse({ ...f, rate: "876.797600000000" }).success).toBe(true); // relleno NUMERIC
  });

  it("el constructor también rechaza tasa cero y negativa (defensa en profundidad)", () => {
    const cero = buildTransaction(form({ rate: "0", rateEffectiveDate: fecha }), base.accounts, "t-cero");
    expect("error" in cero && cero.error.field).toBe("rate");
    const neg = buildTransaction(form({ rate: "-5", rateEffectiveDate: fecha }), base.accounts, "t-neg");
    expect("error" in neg && neg.error.field).toBe("rate");
  });
});

describe("MULTIMONEDA 01B · referencia histórica en cliente (esquemas y constructor)", () => {
  const REF = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
  const form = (over: Partial<TransactionFormValues> = {}): TransactionFormValues => ({
    type: "transfer", amount: "1000", date: "2026-03-10", accountId: "a", toAccountId: "c",
    toAmount: "", categoryId: "", investmentId: "", quantity: "", closesPosition: false,
    description: "", rate: "", rateEffectiveDate: "", rateSource: "", rateVerificationMethod: "",
    rateFxRateId: "",
    fee: "",
    ...over,
  });
  const conUsdt: Account[] = [...base.accounts, { id: "u", name: "USDT", type: "wallet", currency: "USDT", openingBalance: 0 }];
  const conRef: Transaction = {
    id: "r1", type: "transfer", date: "2026-03-10", amount: 100_000, accountId: "a", toAccountId: "c",
    toAmount: 3_650_000, rate: "36.5", rateEffectiveDate: "2026-03-10",
    rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF,
  };
  const issues = (parse: { success: boolean; error?: { issues: { message: string }[] } }) =>
    parse.error?.issues.map((i) => i.message).join(" | ") ?? "";

  it("el esquema canónico espeja las CHECK: referencia ↔ verificación en AMBAS direcciones", () => {
    expect(transactionSchema.safeParse(conRef).success).toBe(true);
    // Referencia SIN tasa: imposible de comprobar.
    const sinTasa = issues(transactionSchema.safeParse({
      ...conRef, rate: undefined, rateEffectiveDate: undefined, rateSource: undefined,
      rateVerificationMethod: undefined, toAmount: 100_000,
    }));
    expect(sinTasa).toMatch(/requiere la tasa/);
    // Referencia con verificación «declarada-usuario»: incoherente.
    expect(issues(transactionSchema.safeParse({ ...conRef, rateVerificationMethod: "declarada-usuario" })))
      .toMatch(/exige verificación seleccionada-fx-rates/);
    // «Seleccionada» SIN referencia: procedencia falsificada.
    expect(issues(transactionSchema.safeParse({ ...conRef, rateFxRateId: undefined }))).toMatch(/exige su referencia/);
    // Referencia con formato no UUID.
    expect(transactionSchema.safeParse({ ...conRef, rateFxRateId: "fx-1" }).success).toBe(false);
    // El id no salva una fuente forjada de fx_rates.
    expect(transactionSchema.safeParse({ ...conRef, rateSource: "manual-operador" }).success).toBe(false);
    // La tasa (y su referencia) siguen exclusivas de transferencias.
    expect(transactionSchema.safeParse({ ...conRef, id: "r2", type: "income", categoryId: "food" }).success).toBe(false);
  });

  it("el formulario valida la coherencia de la referencia sin ofrecer procedencias automáticas", () => {
    const f = form({ rate: "36,5", rateEffectiveDate: "2026-03-10", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF });
    expect(transactionFormSchema.safeParse(f).success).toBe(true);
    // «Seleccionada» sin id → rechazo (nada de afirmar verificación sin registro).
    expect(issues(transactionFormSchema.safeParse({ ...f, rateFxRateId: "" }))).toMatch(/exige su referencia/);
    // Referencia sin tasa → rechazo.
    expect(issues(transactionFormSchema.safeParse({ ...f, rate: "" }))).toMatch(/exige la tasa/);
    // Referencia con método declarado incoherente → rechazo.
    expect(issues(transactionFormSchema.safeParse({ ...f, rateVerificationMethod: "declarada-usuario" })))
      .toMatch(/exige verificación seleccionada-fx-rates/);
    // Con referencia y método vacío el constructor fija el canónico: admitido.
    expect(transactionFormSchema.safeParse({ ...f, rateVerificationMethod: "" }).success).toBe(true);
    // Modo manual: sin referencia ni método → todo coherente.
    expect(transactionFormSchema.safeParse({ ...f, rateVerificationMethod: "", rateFxRateId: "" }).success).toBe(true);
    // Los dominios de fx_rates siguen vedados en movimientos.
    expect(transactionFormSchema.safeParse({ ...f, rateVerificationMethod: "automatico-verificado" }).success).toBe(false);
  });

  it("buildTransaction distingue A (declarada) de B (seleccionada) y exige coherencia", () => {
    // B: con referencia → seleccionada-fx-rates + id, recibido derivado con BigInt.
    const b = buildTransaction(
      form({ rate: "36,5", rateEffectiveDate: "2026-03-10", rateVerificationMethod: "seleccionada-fx-rates", rateFxRateId: REF }),
      base.accounts, "t-ref",
    );
    expect("tx" in b && b.tx).toMatchObject({
      rate: "36.5", rateSource: "usuario", rateVerificationMethod: "seleccionada-fx-rates",
      rateFxRateId: REF, toAmount: 3_650_000,
    });
    // A: sin referencia → declarada-usuario y SIN id.
    const a = buildTransaction(form({ rate: "36,5", rateEffectiveDate: "2026-03-10" }), base.accounts, "t-manual");
    expect("tx" in a && a.tx.rateVerificationMethod).toBe("declarada-usuario");
    expect("tx" in a && "rateFxRateId" in a.tx).toBe(false);
    // Referencia sin tasa (llamada sin pasar por el esquema) → error del constructor.
    const sinTasa = buildTransaction(form({ rateFxRateId: REF, toAmount: "3650" }), base.accounts, "t-ref-notasa");
    expect("error" in sinTasa && sinTasa.error.message).toBe("La referencia de tasa exige la tasa");
    // Referencia con par no tasable (USDT) → se rechaza la tasa, nunca se aplica a ciegas.
    const usdt = buildTransaction(
      form({ toAccountId: "u", rate: "36,5", rateEffectiveDate: "2026-03-10", rateFxRateId: REF }),
      conUsdt, "t-ref-usdt",
    );
    expect("error" in usdt && usdt.error.message).toMatch(/entre USD y VES/);
  });

  it("el ciclo completo ida y vuelta conserva la referencia (toFormValues ↔ buildTransaction)", () => {
    const f = toFormValues(conRef, "USD", "VES");
    expect(f.rateFxRateId).toBe(REF);
    expect(f.rateVerificationMethod).toBe("seleccionada-fx-rates");
    expect(f.rate).toBe("36.5"); // el relleno de NUMERIC se recorta al editar
    expect(transactionFormSchema.safeParse(f).success).toBe(true);
    const back = buildTransaction(f, base.accounts, "t-vuelta-ref");
    expect("tx" in back && back.tx).toMatchObject({
      rateFxRateId: REF, rateVerificationMethod: "seleccionada-fx-rates",
      rate: "36.5", toAmount: 3_650_000, rateSource: "usuario",
    });
  });
});

describe("MULTIMONEDA 02 · comisión opcional en transferencias", () => {
  const form = (over: Partial<TransactionFormValues> = {}): TransactionFormValues => ({
    type: "transfer", amount: "1000", date: "2026-03-10", accountId: "a", toAccountId: "b",
    toAmount: "", categoryId: "", investmentId: "", quantity: "", closesPosition: false,
    description: "", rate: "", rateEffectiveDate: "", rateSource: "", rateVerificationMethod: "",
    rateFxRateId: "",
    fee: "",
    ...over,
  });
  const conComision: Transaction = {
    id: "f1", type: "transfer", date: "2026-03-10", amount: 100_000, accountId: "a", toAccountId: "b",
    toAmount: 100_000, feeAmount: 250,
  };

  it("sin comisión el resultado es idéntico a 01A/01B (comportamiento histórico)", () => {
    const sin = tx({ type: "transfer", amount: 30000, toAmount: 30000, accountId: "a", toAccountId: "b" });
    const conCero = tx({ type: "transfer", amount: 30000, toAmount: 30000, accountId: "a", toAccountId: "b", feeAmount: 0 });
    // Ausente o 0: saldos y presentación canónica son exactamente los mismos.
    expect(accountBalances(withTx(sin))).toEqual(accountBalances(withTx(conCero)));
    expect(toFormValues(sin, "USD", "USD").fee).toBe("");
    expect(toFormValues(conCero, "USD", "USD").fee).toBe("");
  });

  it("el origen debita principal + comisión y el destino recibe intacto", () => {
    const bal = accountBalances(withTx(conComision));
    expect(bal.get("a")).toBe(100000 - 100_000 - 250);
    expect(bal.get("b")).toBe(100_000); // la comisión jamás toca al destino
    // Disponible por moneda: total USD = aperturas (100.000) − comisión (250).
    expect(availableByCurrency(withTx(conComision))).toEqual({ USD: 99_750, VES: 0 });
  });

  it("la comisión no crea gasto ni ingreso (fuera del resumen del periodo)", () => {
    const s = periodSummary(withTx(conComision), "2026-03", "2026-03");
    expect(s.income).toEqual({});
    expect(s.expense).toEqual({});
    expect(s.result).toEqual({}); // ni el egreso se duplica ni la comisión es gasto
  });

  it("el constructor parsea la comisión en la moneda de origen y la omite si es cero", () => {
    const conFee = buildTransaction(form({ fee: "2,50" }), base.accounts, "t-fee-1");
    expect("tx" in conFee && conFee.tx).toMatchObject({ amount: 100_000, feeAmount: 250, toAmount: 100_000 });
    const cero = buildTransaction(form({ fee: "0" }), base.accounts, "t-fee-0");
    expect("tx" in cero && cero.tx.amount).toBe(100_000);
    expect("tx" in cero && "feeAmount" in cero.tx).toBe(false); // ausente = cero
  });

  it("el constructor rechaza comisión negativa y no numérica (defensa en profundidad)", () => {
    const neg = buildTransaction(form({ fee: "-1" }), base.accounts, "t-neg");
    expect("error" in neg && neg.error.field).toBe("fee");
    expect("error" in neg && neg.error.message).toMatch(/negativa/);
    const txt = buildTransaction(form({ fee: "abc" }), base.accounts, "t-txt");
    expect("error" in txt && txt.error.field).toBe("fee");
  });

  it("el formulario valida la comisión: vacío/cero admitidos, negativa y texto rechazados", () => {
    expect(transactionFormSchema.safeParse(form({ fee: "" })).success).toBe(true);
    expect(transactionFormSchema.safeParse(form({ fee: "0" })).success).toBe(true);
    expect(transactionFormSchema.safeParse(form({ fee: "1,23" })).success).toBe(true);
    const neg = transactionFormSchema.safeParse(form({ fee: "-1" }));
    expect(neg.success).toBe(false);
    expect(!neg.success && neg.error.issues.some((i) => i.path[0] === "fee" && /negativa/.test(i.message))).toBe(true);
    const txt = transactionFormSchema.safeParse(form({ fee: "abc" }));
    expect(txt.success).toBe(false);
    // La comisión es exclusiva de transferencias.
    const gasto = transactionFormSchema.safeParse(form({ type: "expense", categoryId: "food", fee: "1" }));
    expect(gasto.success).toBe(false);
    expect(!gasto.success && gasto.error.issues.some((i) => i.path[0] === "fee" && /transferencias/.test(i.message))).toBe(true);
  });

  it("el esquema canónico espeja las CHECK: comisión ≥ 0 y solo en transferencias", () => {
    const gasto: Transaction = { id: "c1", type: "expense", date: "2026-03-10", amount: 1000, accountId: "a", categoryId: "food" };
    expect(transactionSchema.safeParse({ ...gasto, feeAmount: 10 }).success).toBe(false);
    expect(transactionSchema.safeParse({ ...conComision, feeAmount: -1 }).success).toBe(false);
    expect(transactionSchema.safeParse(conComision).success).toBe(true);
    expect(transactionSchema.safeParse({ ...conComision, feeAmount: 0 }).success).toBe(true);
  });

  it("USD→VES con tasa manual: la comisión NO entra en la tasa de cambio", () => {
    const sinFee = buildTransaction(form({ toAccountId: "c", rate: "36.5", rateEffectiveDate: "2026-03-10" }), base.accounts, "t-tasa-a");
    const conFee = buildTransaction(form({ toAccountId: "c", rate: "36.5", rateEffectiveDate: "2026-03-10", fee: "5" }), base.accounts, "t-tasa-b");
    if (!("tx" in sinFee) || !("tx" in conFee)) throw new Error("esperaba transferencias válidas");
    // toAmount se deriva SOLO de amount × tasa: idéntico con y sin comisión.
    expect(conFee.tx.toAmount).toBe(sinFee.tx.toAmount);
    expect(conFee.tx.toAmount).toBe(3_650_000);
    expect(conFee.tx.feeAmount).toBe(500); // 5,00 USD = 500 centavos, en la moneda de origen
  });

  it("VES→USD con referencia histórica 01B: conviven referencia y comisión", () => {
    const REF = "3f2b9c1e-5a4d-4e8f-9b7c-1d2e3f4a5b6c";
    const r = buildTransaction(
      form({ accountId: "c", toAccountId: "a", amount: "365", rate: "36.5", rateEffectiveDate: "2026-03-10", rateFxRateId: REF, fee: "100" }),
      base.accounts,
      "t-ref-fee",
    );
    if (!("tx" in r)) throw new Error("esperaba transferencia válida");
    expect(r.tx).toMatchObject({ rateFxRateId: REF, rateVerificationMethod: "seleccionada-fx-rates", toAmount: 1000, feeAmount: 10000 });
    // El recibido sigue derivándose del PRINCIPAL: 36500 VES ÷ 36,5 = 1000 centavos.
  });

  it("USDT sin tasa BCV: la comisión se registra junto al importe manual", () => {
    const conUsdt: Account[] = [...base.accounts, { id: "u", name: "USDT", type: "wallet", currency: "USDT", openingBalance: 0 }];
    const r = buildTransaction(form({ toAccountId: "u", toAmount: "1000", fee: "1" }), conUsdt, "t-usdt");
    if (!("tx" in r)) throw new Error("esperaba transferencia válida");
    expect(r.tx).toMatchObject({ amount: 100_000, toAmount: 100_000, feeAmount: 100 }); // 1,00 USDT = 100 centavos
  });

  it("editar la comisión recalcula sin residuos y quitarla vuelve al comportamiento base", () => {
    expect(accountBalances(withTx({ ...conComision, feeAmount: 500 })).get("a")).toBe(100000 - 100_000 - 500);
    expect(accountBalances(withTx({ ...conComision, feeAmount: 0 })).get("a")).toBe(100000 - 100_000);
  });

  it("fondos insuficientes: la comisión se suma al débito del origen", () => {
    // El sistema no bloquea saldos negativos (regla vigente, también sin comisión):
    // el saldo resultante refleja exactamente principal + comisión debitados.
    const t = tx({ type: "transfer", amount: 99_000, toAmount: 99_000, accountId: "a", toAccountId: "b", feeAmount: 5_000 });
    const bal = accountBalances(withTx(t));
    expect(bal.get("a")).toBe(100_000 - 99_000 - 5_000); // −4.000: negativo, sin bloqueo (comportamiento existente)
    expect(bal.get("b")).toBe(99_000);
  });

  it("el ciclo ida y vuelta conserva la comisión (toFormValues ↔ buildTransaction)", () => {
    const f = toFormValues(conComision, "USD", "USD");
    expect(f.fee).toBe("2.50");
    const back = buildTransaction(f, base.accounts, "t-rt-fee");
    expect("tx" in back && back.tx).toMatchObject({ amount: 100_000, feeAmount: 250, toAmount: 100_000 });
  });
});

describe("estadísticas y presupuestos", () => {
  it("datos vacíos devuelven ceros, no NaN", () => {
    const e: AppData = { ...base, accounts: [], transactions: [], investments: [] };
    expect(availableByCurrency(e)).toEqual({});
    expect(expenseByCategory(e, "2026-01", "2026-12", "USD")).toEqual([]);
    expect(monthlySeries(e, ["2026-01"], "USD")[0]).toMatchObject({ income: 0, expense: 0, netWorth: 0, portfolio: 0 });
  });
  it("categorías por moneda con porcentajes", () => {
    const data = withTx(tx({ type: "expense", amount: 3000, accountId: "a", categoryId: "food" }), tx({ type: "expense", amount: 999999, accountId: "c", categoryId: "food" }));
    const r = expenseByCategory(data, "2026-03", "2026-03", "USD");
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ value: 3000, pct: 100 });
  });
  it("uso de presupuesto", () => {
    const data = withTx(tx({ type: "expense", amount: 6000, accountId: "a", categoryId: "food" }));
    expect(budgetUsage({ id: "b", categoryId: "food", currency: "USD", limit: 5000 }, data, "2026-03")).toMatchObject({ spent: 6000, remaining: -1000, over: true });
  });
  it("serie mensual: aportes netos y valor de portafolio por mes", () => {
    const d: AppData = { ...withTx(buy("2026-01-10", 1000, UNIT)), investments: [{ ...base.investments[0], valuations: [{ date: "2026-01-31", value: 1200, netFlow: 1000 }], currentValue: 1200 }] };
    const [jan, feb] = monthlySeries(d, ["2026-01", "2026-02"], "USD");
    expect(jan).toMatchObject({ portfolio: 1200, contributed: 1000 });
    expect(feb).toMatchObject({ portfolio: 1200, contributed: 1000 });
    expect(jan.netWorth).toBe(100000 - 1000 + 1200);
  });
  it("addMonths cruza años", () => {
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
  });
});

describe("datos demo y repositorio", () => {
  const demo = buildDemoData(new Date(2026, 9, 10));
  it("son válidos, coherentes, cubren 12 meses y no tienen fechas futuras", () => {
    expect(appDataSchema.safeParse(demo).success).toBe(true);
    expect(checkIntegrity(demo)).toBeNull();
    expect(new Set(demo.transactions.map((t) => t.date.slice(0, 7))).size).toBe(12);
    expect(demo.transactions.every((t) => t.date <= "2026-10-10")).toBe(true);
  });
  it("las cuentas demo no quedan en negativo y es determinista", () => {
    for (const [, v] of accountBalances(demo)) expect(v).toBeGreaterThanOrEqual(0);
    expect(buildDemoData(new Date(2026, 9, 10))).toEqual(demo);
  });
  it("demo: el ETF tiene venta parcial con resultado realizado; las valoraciones cuadran con las compras", () => {
    const by = txsByInvestment(demo.transactions);
    const etf = positionOf(demo.investments.find((i) => i.id === "inv-etf")!, by.get("inv-etf")!);
    expect(etf.realized).not.toBeNull();
    expect(etf.proceeds).toBeGreaterThan(0);
    expect(etf.quantity).toBeGreaterThan(0);
    for (const i of demo.investments) {
      const p = positionOf(i, by.get(i.id) ?? []);
      expect(p.value).toBe(i.currentValue); // valoración de hoy = valor mostrado
      expect(p.problems).toEqual([]);
    }
  });

  const memory = () => {
    const store = new Map<string, string>();
    return { store, storage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } };
  };
  it("persiste, valida y restablece", async () => {
    const { store, storage } = memory();
    const repo = createLocalStorageRepository(storage);
    const first = await repo.loadAll();
    await repo.transactions.create({ id: "new", type: "expense", date: "2026-01-01", amount: 100, accountId: "acc-cash", categoryId: first.categories[0].id });
    expect((await repo.transactions.list()).some((t) => t.id === "new")).toBe(true);
    await repo.resetData();
    expect((await repo.transactions.list()).some((t) => t.id === "new")).toBe(false);
    await expect(repo.transactions.create({ id: "bad", type: "expense", date: "2026-01-01", amount: -5, accountId: "x" })).rejects.toThrow();
    store.set(STORAGE_KEY, "{no json");
    await expect(repo.loadAll()).rejects.toThrow();
  });
  it("el repositorio rechaza escrituras que rompen la integridad (nada se aplica a medias)", async () => {
    const { store, storage } = memory();
    const repo = createLocalStorageRepository(storage);
    await repo.loadAll();
    const before = store.get(STORAGE_KEY);
    const cat = (await repo.categories.list())[0].id;
    await expect(repo.transactions.create({ id: "orphan", type: "expense", date: "2026-01-01", amount: 100, accountId: "NOPE", categoryId: cat })).rejects.toThrow(/cuenta/);
    await expect(repo.accounts.create({ ...(await repo.accounts.list())[0] })).rejects.toThrow(/duplicado/);
    expect(store.get(STORAGE_KEY)).toBe(before);
  });
  it("migración: datos guardados por la Fase 01 (sin cantidades ni netFlow) siguen cargando con los mismos valores", async () => {
    const { storage } = memory();
    const legacy = {
      accounts: [{ id: "a", name: "Banco", type: "bank", currency: "USD", openingBalance: 100000 }],
      categories: [{ id: "c", name: "Comida", kind: "expense" }],
      transactions: [{ id: "t", type: "investment", date: "2026-02-20", amount: 4000, accountId: "a", investmentId: "i", description: "Aporte" }],
      investments: [{ id: "i", name: "ETF", kind: "etf", currency: "USD", currentValue: 5000, valuations: [{ date: "2026-02-28", value: 5000 }] }],
      budgets: [],
      settings: { mainCurrency: "USD", hideAmounts: false },
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(legacy));
    const d = await createLocalStorageRepository(storage).loadAll();
    const p = positionOf(d.investments[0], txsByInvestment(d.transactions).get("i")!);
    expect(p).toMatchObject({ value: 5000, contributed: 4000, costBasis: 4000, quantity: null, unrealized: 1000 });
    expect(accountBalances(d).get("a")).toBe(96000);
  });
});
