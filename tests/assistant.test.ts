import { describe, expect, it } from "vitest";
import { answer, answerAs, INTENTS, SUGGESTIONS, type Intent } from "@/domain/assistant";
import type { AppData } from "@/domain/types";
import { formatMoney, HIDDEN } from "@/domain/money";
import { base, tx, withTx } from "./helpers";

const fmt = (m: number, c: Parameters<typeof formatMoney>[1]) => formatMoney(m, c, { locale: "es-VE", currencyDisplay: "code" });
const TODAY = "2026-03-15";
const data: AppData = {
  ...withTx(
    tx({ type: "expense", amount: 2500, accountId: "a", categoryId: "food", date: "2026-03-10" }),
    tx({ type: "expense", amount: 700, accountId: "c", categoryId: "food", date: "2026-03-11" }),
    tx({ type: "income", amount: 5000, accountId: "a", categoryId: "pay", date: "2026-03-01" }),
  ),
  budgets: [{ id: "b", categoryId: "food", currency: "USD", limit: 2000 }],
};
const ask = (q: string, d = data, f = fmt) => answer(q, d, TODAY, f).lines.join("\n");

describe("asistente (solo lectura)", () => {
  it("saldos por moneda, sin sumar monedas distintas", () => {
    const t = ask("¿Cuánto tengo?");
    expect(t).toContain("USD:");
    expect(t).toContain("VES:");
    expect(t).toContain("Banco: USD 1.025,00"); // 1000,00 + 50,00 − 25,00
    expect(t).toContain("Bs: −VES 7,00");
  });
  it("filtra por moneda y por cuenta", () => {
    expect(ask("saldo en bolívares")).not.toContain("USD");
    expect(ask("saldo de Ahorro")).toBe("Saldo de Ahorro: USD 0,00");
  });
  it("gastos del mes por moneda, con filtro de categoría y top de categorías", () => {
    expect(ask("¿Cuánto gasté este mes?")).toMatch(/• USD 25,00\n• VES 7,00/);
    expect(ask("gasto en comida")).toContain("USD 25,00");
    expect(ask("¿En qué gasto más?")).toContain("Comida: USD 25,00 (100 %)");
  });
  it("respeta el período pedido", () => {
    expect(ask("gastos del mes pasado")).toContain("Sin gastos");
  });
  it("presupuestos con exceso", () => {
    expect(ask("¿Cómo van mis presupuestos?")).toContain("Comida: USD 25,00 de USD 20,00 (125 %) — excedido por USD 5,00");
  });
  it("respeta «ocultar importes»", () => {
    const t = ask("¿Cuánto tengo?", data, () => HIDDEN);
    expect(t).not.toMatch(/\d{2},\d{2}/);
    expect(t).toContain(HIDDEN);
  });
  it("no ejecuta acciones: ni borra ni guarda, como mucho prepara un borrador", () => {
    expect(ask("elimina todos mis gastos")).toContain("No registré ni cambié nada");
    expect(ask("registra un gasto de 5 dólares")).toContain("Todavía no se guardó nada");
  });
  it("ayuda «cómo»: explica sin actuar", () => {
    expect(ask("¿Cómo registro un gasto?")).toContain("Nuevo movimiento");
    expect(answer("cómo hago una transferencia", data, TODAY, fmt).href).toBe("/movimientos");
  });
  it("sin datos o fuera de alcance: no inventa", () => {
    expect(ask("¿Cuánto tengo?", { ...base, accounts: [] })).toContain("Aún no tienes cuentas");
    expect(ask("¿cuál será el dólar mañana?")).toContain("No entendí esa pregunta");
  });
  it("todas las sugerencias reciben una respuesta con datos", () => {
    for (const s of SUGGESTIONS) expect(ask(s), s).not.toContain("No entendí esa pregunta");
  });
  it("saluda, agradece y explica qué puede hacer sin marcar la pregunta como desconocida", () => {
    for (const q of ["hola", "¡Buenas tardes!", "¿Qué tal?"]) {
      const a = answer(q, data, TODAY, fmt);
      expect(a.lines[0], q).toContain("Hola");
      expect(a.unknown, q).toBeUndefined();
    }
    for (const q of ["¿Qué puedes responder?", "que puedes hacer", "ayuda", "¿Para qué sirves?"]) {
      const a = answer(q, data, TODAY, fmt);
      expect(a.lines.join("\n"), q).toContain("¿Cuánto tengo?");
      expect(a.unknown, q).toBeUndefined();
    }
    expect(ask("gracias")).toContain("Con gusto");
  });
  it("un saludo con una consulta se responde con la consulta", () => {
    expect(ask("hola, ¿cuánto tengo?")).toContain("Saldo disponible por moneda");
  });
  it("marca como desconocida solo la pregunta que no entiende", () => {
    expect(answer("¿cuál será el dólar mañana?", data, TODAY, fmt).unknown).toBe(true);
    expect(answer("¿Cuánto tengo?", data, TODAY, fmt).unknown).toBeUndefined();
    expect(answer("elimina todo", data, TODAY, fmt).unknown).toBeUndefined();
  });
  it("answerAs responde como la consulta elegida y conserva período y moneda de la pregunta", () => {
    const as = (i: Intent, q: string) => answerAs(i, q, data, TODAY, fmt).lines.join("\n");
    expect(as("saldos", "cuánta plata me queda ahorita")).toContain("Saldo disponible por moneda");
    expect(as("gasto_periodo", "cuánta plata salió del bolsillo")).toContain("Gastos (");
    expect(as("gasto_periodo", "cuánta plata salió del bolsillo el mes pasado")).toContain("Sin gastos");
    expect(as("saldos", "plata en bolívares")).not.toContain("USD");
    expect(as("presupuestos", "mis topes")).toContain("Comida: USD 25,00 de USD 20,00");
  });
  it("cada consulta del clasificador tiene respuesta con datos", () => {
    for (const i of Object.keys(INTENTS) as Intent[]) {
      const a = answerAs(i, "esto no lo entiendo", data, TODAY, fmt);
      expect(a.unknown, i).toBeUndefined();
    }
  });
  it("usa el período pedido, no el mes actual", () => {
    // TODAY = domingo 15/03/2026
    const d = withTx(
      ...[["2025-07-01", 100], ["2026-01-05", 200], ["2026-03-02", 400], ["2026-03-09", 800], ["2026-03-14", 1600], ["2026-03-15", 3200]].map(([date, amount]) =>
        tx({ type: "expense", accountId: "a", categoryId: "food", date: date as string, amount: amount as number }),
      ),
    );
    const cases: [string, string][] = [
      ["hoy", "32,00"],
      ["ayer", "16,00"],
      ["esta semana", "56,00"],
      ["la semana pasada", "4,00"],
      ["en los últimos 7 días", "56,00"],
      ["en enero", "2,00"],
      ["en julio", "1,00"], // sin año: el último julio ya ocurrido (2025)
      ["el 9 de marzo", "8,00"],
      ["en 2025", "1,00"],
      ["el año pasado", "1,00"],
      ["este año", "62,00"],
    ];
    for (const [when, total] of cases) expect(ask(`¿Cuánto gasté ${when}?`, d), when).toContain(`USD ${total}`);
    expect(ask("¿Cuánto gasté en octubre?", d)).toContain("Sin gastos");
    expect(ask("movimientos de ayer", d)).toContain("(ayer)");
    expect(ask("saldo en enero", d)).toContain("Banco: USD 997,00"); // 1000 − 1 − 2
  });
  it("avisa si no sabe calcular el período, sin dar cifras", () => {
    for (const q of ["desde enero", "el lunes", "hace dos meses", "entre marzo y abril", "la quincena", "el 31 de febrero", "el 5"]) {
      const t = ask(`¿Cuánto gasté ${q}?`);
      expect(t, q).toContain("no sé calcular ese período");
      expect(t, q).not.toContain("USD");
    }
  });
  it("una orden o una operación contada no se responde como consulta", () => {
    for (const q of ["Gasté 20 en comida", "Regístrame un gasto de 5 dólares", "ayer pagué 15 de luz", "me pagaron 500", "gasto de 12 en transporte"])
      expect(answer(q, data, TODAY, fmt).draft, q).toBeDefined();
    expect(ask("quiero borrar un movimiento")).toContain("No registré ni cambié nada");
    for (const q of ["¿Cuánto gasté este mes?", "¿Cuánto pagué en comida?", "lo último que anoté", "gasto de 2025"]) expect(answer(q, data, TODAY, fmt).draft, q).toBeUndefined();
  });
  it("ingresos pendientes: lo que falta por cobrar, no los ingresos del mes", () => {
    const planned = {
      pending: {
        incomes: [
          { id: "p1", name: "Préstamo a Ana", currency: "USD" as const, amount: 10000 },
          { id: "p2", name: "Venta de moto", currency: "VES" as const, amount: 5000 },
          { id: "p3", name: "Luis", currency: "USD" as const, amount: 100 },
        ],
        payments: [
          { id: "x", pendingIncomeId: "p1", date: "2026-03-01", amount: 4000 },
          { id: "y", pendingIncomeId: "p3", date: "2026-03-01", amount: 100 },
        ],
      },
    };
    const said = (q: string) => answer(q, data, TODAY, fmt, planned).lines.join("\n");
    for (const q of ["¿Cuánto me falta por cobrar?", "¿Cuánto me deben?", "ingresos pendientes"]) {
      expect(said(q), q).toContain("Préstamo a Ana: USD 60,00 (de USD 100,00)");
      expect(said(q), q).toContain("Venta de moto: VES 50,00");
      expect(said(q), q).not.toContain("Luis"); // ya cobrado
    }
    expect(said("¿Cuánto me debe Ana?")).not.toContain("moto");
    expect(ask("¿Cuánto me deben?")).toContain("No pude cargar");
    expect(ask("¿Cómo anoto un ingreso pendiente?")).toContain("En Ingresos pendientes");
    expect(ask("¿Cuánto debo?")).toContain("no registra deudas tuyas");
  });
  it("gastos estimados: pagados y por pagar del mes pedido", () => {
    const base = { currency: "USD" as const, categoryId: "food" };
    const planned = {
      estimated: {
        expenses: [
          { ...base, id: "e1", name: "Alquiler", kind: "fixed" as const, month: "2026-01", day: 5, amount: 30000 },
          { ...base, id: "e2", name: "Internet", kind: "fixed" as const, month: "2026-01", day: 31, amount: 2000 },
          { ...base, id: "e3", name: "Regalo", kind: "variable" as const, month: "2026-04", day: 1, amount: 900 },
        ],
        paidIds: ["e1"],
      },
    };
    const said = (q: string) => answer(q, data, TODAY, fmt, planned).lines.join("\n");
    const now = said("¿Qué me falta por pagar?");
    expect(now).toContain("marzo");
    expect(now).toContain("Alquiler: USD 300,00 — pagado");
    expect(now).toContain("Internet: USD 20,00 — pendiente (día 31)");
    expect(now).toContain("Por pagar:\n• USD 20,00");
    expect(now).not.toContain("Regalo");
    expect(said("gastos estimados del mes que viene")).toContain("Regalo");
    expect(said("gastos fijos de abril")).toContain("abril de 2026");
    expect(said("gastos estimados de esta semana")).toContain("por mes");
    expect(ask("gastos estimados")).toContain("No pude cargar");
  });
});
