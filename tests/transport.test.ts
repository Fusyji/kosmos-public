import { describe, expect, it } from "vitest";
import {
  RepoError,
  accountToRow,
  categoryToRow,
  diagnoseSnapshot,
  extractTxVersions,
  sanitizeSnapshot,
  mapRepoError,
  toRepoHttp,
  settingsToRow,
  snapshotToAppData,
  transactionToWire,
  wireInt,
  withoutId,
} from "@/repositories/transport";

describe("Transporte (sin red)", () => {
  describe("wireInt", () => {
    it("convierte texto entero exacto dentro de rango", () => {
      expect(wireInt("1500", 1_000_000_000_000)).toBe(1500);
      expect(wireInt("-42", 1_000_000_000_000)).toBe(-42);
    });

    it("rechaza decimales, notacion cientifica y basura", () => {
      for (const v of ["15.5", "1e3", "abc", "", 1500, null]) {
        expect(() => wireInt(v, 1_000_000_000_000), JSON.stringify(v)).toThrow(RepoError);
      }
    });

    it("rechaza fuera de rango del dominio", () => {
      expect(() => wireInt("1000000000001", 1_000_000_000_000)).toThrow(RepoError);
    });
  });

  describe("mapRepoError", () => {
    it("401 indica sesion expirada sin filtrar detalles", () => {
      const e = mapRepoError(401, "cualquiera");
      expect(e.code).toBe("no-auth");
      expect(e.message).not.toContain("cualquiera");
    });

    it("traduce not_found, conflictos y validacion", () => {
      expect(mapRepoError(404, null).code).toBe("no-encontrado");
      expect(mapRepoError(500, "not_found").code).toBe("no-encontrado");
      expect(mapRepoError(400, "validation").code).toBe("validacion");
      expect(mapRepoError(500, "conflict").code).toBe("conflicto");
      expect(mapRepoError(403, null).code).toBe("rechazado");
      expect(mapRepoError(500, "raro").code).toBe("no-disponible");
      expect(mapRepoError(0, null).code).toBe("no-red");
    });

    it("un 400 con texto de dominio se explica; un código sigue genérico (01B)", () => {
      const explicado = mapRepoError(400, "P0001", "La tasa no coincide con el registro de referencia");
      expect(explicado.code).toBe("validacion");
      expect(explicado.message).toBe("La tasa no coincide con el registro de referencia");
      // Códigos (o ausencia de texto) → mensaje centralizado, sin novedad.
      expect(mapRepoError(400, "validation").message).toBe("Los datos no son válidos.");
      expect(mapRepoError(400, null, "conflict").message).toBe("Los datos no son válidos.");
      expect(mapRepoError(400, "validation", "   ").message).toBe("Los datos no son válidos.");
    });
  });

  describe("toRepoHttp: el texto de dominio (details) se superficiea (01B)", () => {
    it("prefiere `details` (texto propio de la RPC) sobre el código en `message`", () => {
      expect(
        toRepoHttp({ statusCode: 400, code: "P0001", message: "validation", details: "La tasa no coincide con el registro de referencia" })
      ).toEqual({ status: 400, code: "P0001", message: "La tasa no coincide con el registro de referencia" });
    });

    it("PostgrestError sin estado HTTP: lo deduce del SQLSTATE como PostgREST", () => {
      expect(toRepoHttp({ code: "P0001", message: "validation" }).status).toBe(400);
      expect(toRepoHttp({ code: "42501", message: "permission denied" }).status).toBe(403);
      expect(toRepoHttp({ code: "23505", message: "duplicate" }).status).toBe(409);
      expect(toRepoHttp({ code: "PGRST301", message: "JWT expired" }).status).toBe(401);
      expect(toRepoHttp({ code: "PGRST116", message: "0 rows" }).status).toBe(404);
      expect(toRepoHttp({ code: "XX000", message: "interno" }).status).toBe(500);
      expect(toRepoHttp({ statusCode: 404, code: "P0001" }).status).toBe(404);
    });

    it("un 400 de PostgREST con not_found / conflict conserva su significado (no se degrada a validación)", () => {
      expect(mapRepoError(400, "P0001", "not_found").code).toBe("no-encontrado");
      expect(mapRepoError(400, "P0001", "conflict").code).toBe("conflicto");
      expect(mapRepoError(400, "P0001", "validation").code).toBe("validacion");
    });

    it("sin details conserva message; sin nada, null; details vacío no manda", () => {
      expect(toRepoHttp({ statusCode: 400, code: "validation", message: "validation" }).message).toBe("validation");
      expect(toRepoHttp({ statusCode: 400, message: "validation", details: "  " }).message).toBe("validation");
      expect(toRepoHttp(null)).toEqual({ status: 500, code: null, message: null });
    });
  });

  describe("snapshotToAppData", () => {
    it("convierte el contrato real (texto→number, camelCase)", () => {
      const data = snapshotToAppData({
        accounts: [{ id: "a1", name: "Banco", type: "bank", currency: "USD", openingBalance: "100000" }],
        categories: [{ id: "c1", name: "Comida", kind: "expense" }],
        transactions: [{ id: "t1", type: "expense", date: "2026-10-11", amount: "1500", accountId: "a1", categoryId: "c1", rowVersion: "3" }],
        investments: [{
          id: "i1", name: "ETF", kind: "etf", currency: "USD", currentValue: "5000",
          valuations: [{ date: "2026-10-11", value: "5000", includedTxIds: [] }],
        }],
        budgets: [{ id: "b1", categoryId: "c1", currency: "USD", limit: "20000" }],
        settings: { mainCurrency: "USD", hideAmounts: false },
      });
      expect(data.accounts[0]).toEqual({ id: "a1", name: "Banco", type: "bank", currency: "USD", openingBalance: 100000 });
      expect(data.transactions[0]).toEqual({
        id: "t1", type: "expense", date: "2026-10-11", amount: 1500, accountId: "a1", categoryId: "c1",
      });
      expect(data.investments[0]?.currentValue).toBe(5000);
      expect(data.budgets[0]?.limit).toBe(20000);
    });

    it("rechaza snapshot malformado sin colapsar", () => {
      expect(() => snapshotToAppData(null)).toThrow(RepoError);
      expect(() => snapshotToAppData({ accounts: [{ id: "a", openingBalance: "12.5" }] })).toThrow(RepoError);
    });
  });

  describe("filas PostgREST (sin user_id del navegador)", () => {
    it("accountToRow/categoryToRow/settingsToRow no incluyen user_id ni rowVersion", () => {
      const a = accountToRow({ id: "a", name: "B", type: "bank", currency: "USD", openingBalance: 10 });
      expect(a).toEqual({ id: "a", name: "B", type: "bank", currency: "USD", opening_balance: 10 });
      expect("user_id" in a).toBe(false);
      const c = categoryToRow({ id: "c", name: "C", kind: "income" });
      expect(c).toEqual({ id: "c", name: "C", kind: "income" });
      expect(settingsToRow({ mainCurrency: "VES", hideAmounts: true })).toEqual({ main_currency: "VES", hide_amounts: true });
    });
  });

  describe("withoutId", () => {
    it("el cuerpo de un UPDATE no lleva id (authenticated no tiene GRANT UPDATE sobre id)", () => {
      const row = withoutId(accountToRow({ id: "a", name: "B", type: "wallet", currency: "USDT", openingBalance: 1374 }));
      expect(row).toEqual({ name: "B", type: "wallet", currency: "USDT", opening_balance: 1374 });
    });
  });

  describe("diagnoseSnapshot: solo formas, nunca valores", () => {
    it("payload vacio valido no reporta", () => {
      expect(diagnoseSnapshot({ accounts: [], settings: {} })).toBeNull();
      expect(diagnoseSnapshot(null)).toEqual({ path: "$", expected: "object", received: "null" });
    });

    it("detecta numerico donde se exige texto-entero", () => {
      expect(
        diagnoseSnapshot({ accounts: [{ id: "a", name: "B", openingBalance: 100 }] })
      ).toEqual({ path: "accounts[0].openingBalance", expected: "texto-entero", received: "number" });
    });

    it("detecta arreglo con tipo erroneo y no incluye valores", () => {
      const out = JSON.stringify(diagnoseSnapshot({ transactions: { id: "SECRETO-XYZ" }, settings: {} }));
      expect(out).toContain("transactions");
      expect(out).not.toContain("SECRETO-XYZ");
    });
  });
  it("sanitizeSnapshot elimina metadatos sin tocar el contrato", () => {
    const out = sanitizeSnapshot({
      accounts: [{ id: "a", rowVersion: "1" }],
      investments: [{ id: "i", valuations: [{ date: "d", value: "1", includedTxIds: [], recordedAt: "x", reviewNeededAt: null, otro: 1 }] }],
    });
    expect(out.accounts[0].rowVersion).toBe("1");
    expect(out.investments[0].valuations[0]).toEqual({ date: "d", value: "1", includedTxIds: [], otro: 1 });
  });

  describe("diagnoseSnapshot: paridad con snapshotToAppData", () => {
    const malformados: unknown[] = [
      null,
      42,
      { accounts: [{ id: "a", name: "B", openingBalance: 100 }] },
      { accounts: [{ id: 7, name: "B", openingBalance: "1" }] },
      { transactions: [{ id: "t", date: "2026-01-01", amount: "12.5" }] },
      { investments: [{ id: "i", name: "E", currentValue: 9, valuations: [] }] },
      { budgets: [{ id: "b", categoryId: "c", limit: "x" }] },
      { accounts: "no-array" },
    ];
    it("todo lo que rompe la conversion queda localizado, lo valido pasa limpio", () => {
      for (const m of malformados) {
        let rompe = false;
        try {
          snapshotToAppData(m);
        } catch {
          rompe = true;
        }
        const diag = diagnoseSnapshot(m);
        expect(rompe, JSON.stringify(m)).toBe(true);
        expect(diag, JSON.stringify(m)).not.toBeNull();
        expect(diag?.path).toBeTruthy();
      }
      expect(diagnoseSnapshot({ accounts: [], settings: {} })).toBeNull();
    });
  });
  describe("movimientos: wire y versiones", () => {
    it("transactionToWire convierte importes a texto y conserva transferencia", () => {
      const row = transactionToWire({
        id: "t", type: "transfer", date: "2026-10-11", amount: 100,
        accountId: "a", toAccountId: "b", toAmount: 3650, description: "Cambio",
      });
      expect(row).toEqual({
        id: "t", type: "transfer", date: "2026-10-11", amount: "100",
        accountId: "a", toAccountId: "b", toAmount: "3650", description: "Cambio",
      });
      expect("user_id" in row || "rowVersion" in row).toBe(false);
    });

    it("transactionToWire conserva la trazabilidad de la tasa para save_transaction", () => {
      const row = transactionToWire({
        id: "t", type: "transfer", date: "2026-10-11", amount: 100,
        accountId: "a", toAccountId: "b", toAmount: 87679,
        rate: "876.7976", rateEffectiveDate: "2026-10-11",
        rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
      });
      expect(row).toMatchObject({
        amount: "100", toAmount: "87679",
        rate: "876.7976", rateEffectiveDate: "2026-10-11",
        rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
      });
      // Sin tasa: los campos no se inventan ni viajan vacíos.
      const sinTasa = transactionToWire({
        id: "t2", type: "transfer", date: "2026-10-11", amount: 100, accountId: "a", toAccountId: "b", toAmount: 100,
      });
      expect("rate" in sinTasa).toBe(false);
      expect("rateSource" in sinTasa).toBe(false);
      expect("rateVerificationMethod" in sinTasa).toBe(false);
      expect("rateEffectiveDate" in sinTasa).toBe(false);
    });

    it("MULTIMONEDA 02: la comisión viaja como texto y se omite si no existe", () => {
      const conFee = transactionToWire({
        id: "t", type: "transfer", date: "2026-10-11", amount: 100,
        accountId: "a", toAccountId: "b", toAmount: 100, feeAmount: 250,
      });
      expect(conFee.feeAmount).toBe("250"); // entero exacto como texto (nunca JSON number)
      const sinFee = transactionToWire({
        id: "t2", type: "transfer", date: "2026-10-11", amount: 100, accountId: "a", toAccountId: "b", toAmount: 100,
      });
      expect("feeAmount" in sinFee).toBe(false); // ausente = cero, sin campos inventados
      // Recepción: el wire del servidor se convierte a unidades menores enteras.
      const data = snapshotToAppData({
        accounts: [{ id: "a1", name: "Banco", type: "bank", currency: "USD", openingBalance: "0" }],
        categories: [],
        transactions: [
          { id: "t1", type: "transfer", date: "2026-10-11", amount: "100", accountId: "a1", toAccountId: "a1", toAmount: "100", feeAmount: "250", rowVersion: "1" },
          { id: "t2", type: "transfer", date: "2026-10-10", amount: "100", accountId: "a1", toAccountId: "a1", toAmount: "100", rowVersion: "1" },
        ],
        investments: [], budgets: [], settings: { mainCurrency: "USD", hideAmounts: false },
      });
      expect(data.transactions[0].feeAmount).toBe(250);
      expect("feeAmount" in data.transactions[1]).toBe(false); // transferencia histórica
      // Diagnóstico del contrato: valida feeAmount como texto entero (incluido «0»).
      const ok = diagnoseSnapshot({ transactions: [{ id: "t", date: "2026-10-11", amount: "1", feeAmount: "0" }] });
      expect(ok).toBeNull();
      const mal = diagnoseSnapshot({ transactions: [{ id: "t", date: "2026-10-11", amount: "1", feeAmount: "1.5" }] });
      expect(mal?.path).toBe("transactions[0].feeAmount");
    });

    it("snapshotToAppData conserva la tasa de12 decimales y sus metadatos", () => {
      const data = snapshotToAppData({
        accounts: [
          { id: "a1", name: "Banco", type: "bank", currency: "USD", openingBalance: "100000" },
          { id: "a2", name: "Bs", type: "bank", currency: "VES", openingBalance: "0" },
        ],
        categories: [],
        transactions: [{
          id: "t1", type: "transfer", date: "2026-10-11", amount: "100000", accountId: "a1", toAccountId: "a2",
          toAmount: "87679760", rowVersion: "1", rate: "876.797600000000", rateEffectiveDate: "2026-10-11",
          rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
        }],
        investments: [], budgets: [], settings: { mainCurrency: "USD", hideAmounts: false },
      });
      expect(data.transactions[0]).toMatchObject({
        amount: 100_000, toAmount: 87_679_760,
        rate: "876.797600000000", rateEffectiveDate: "2026-10-11",
        rateSource: "usuario", rateVerificationMethod: "declarada-usuario",
      });
      expect("rowVersion" in data.transactions[0]).toBe(false);
    });

    it("extractTxVersions indexa rowVersion por id", () => {
      const map = extractTxVersions({ transactions: [{ id: "a", rowVersion: "2" }, { id: "b" }] });
      expect(map.get("a")).toBe("2");
      expect(map.has("b")).toBe(false);
      expect(extractTxVersions(null).size).toBe(0);
    });
  });
});
