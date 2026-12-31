import { describe, expect, it } from "vitest";
import { answer } from "@/domain/assistant";
import { parseOrder } from "@/domain/assistant-order";
import { formatMoney } from "@/domain/money";
import { CASES } from "@/modules/assistant/intent/tools";
import { EXAMPLES } from "@/modules/assistant/intent/train-examples";
import type { Account, AppData } from "@/domain/types";
import { base } from "./helpers";

const TODAY = "2026-03-15";
const account = (id: string, name: string, currency: Account["currency"], type: Account["type"] = "bank") =>
  ({ ...base.accounts[0], id, name, currency, type });
const data: AppData = {
  ...base,
  accounts: [account("usd", "Banco principal", "USD"), account("cash", "Efectivo", "USD", "cash"), account("ves", "Provincial", "VES")],
  categories: [
    { ...base.categories[0], id: "food", name: "Comida", kind: "expense" },
    { ...base.categories[0], id: "move", name: "Transporte", kind: "expense" },
    { ...base.categories[0], id: "pay", name: "Salario", kind: "income" },
  ],
};
const parse = (q: string) => parseOrder(q, data, TODAY);

describe("asistente: órdenes → borrador", () => {
  it("gasto con importe, categoría, cuenta en efectivo y fecha de hoy", () => {
    expect(parse("Gasté 20,50 en comida en efectivo")).toEqual({
      type: "expense", amount: "20,50", date: TODAY, accountId: "cash", toAccountId: "", categoryId: "food", description: "",
    });
  });
  it("ingreso: sinónimo de categoría, moneda que decide la cuenta y fecha de ayer", () => {
    expect(parse("Ayer cobré mi quincena, 1.200 bolívares")).toMatchObject({ type: "income", amount: "1.200", date: "2026-03-14", accountId: "ves", categoryId: "pay" });
  });
  it("transferencia con origen y destino, también por una sola palabra del nombre", () => {
    expect(parse("pasa 50 del banco a efectivo")).toMatchObject({ type: "transfer", amount: "50", accountId: "usd", toAccountId: "cash", categoryId: "" });
    expect(parse("pasa 50 al banco principal desde efectivo")).toMatchObject({ accountId: "cash", toAccountId: "usd" });
    expect(parse("transferí 30 a Provincial desde Efectivo")).toMatchObject({ accountId: "cash", toAccountId: "ves" });
  });
  it("lo que no está claro queda vacío para que lo complete la persona", () => {
    expect(parse("gasté 20 en comida")).toMatchObject({ accountId: "", amount: "20" });
    expect(parse("gasté 20 en comida y 5 en taxi")).toMatchObject({ amount: "" });
    expect(parse("el lunes pagué 10 en efectivo")).toMatchObject({ date: "", amount: "10" });
    expect(parse("gasté 10 en efectivo el 3 de abril de 2026")).toMatchObject({ date: "" });
    // «en bolívares» con la única cuenta en efectivo en dólares: no se elige otra moneda por la persona.
    expect(parse("pagué 100 bs en efectivo")).toMatchObject({ accountId: "" });
    // En una transferencia tampoco: 100 dólares no son 100 bolívares.
    expect(parse("pasa 100 dólares de Provincial a efectivo")).toMatchObject({ amount: "", accountId: "ves", toAccountId: "cash" });
    expect(parse("registra un gasto")).toMatchObject({ type: "expense", amount: "", accountId: "" });
  });
  it("importes con «mil», fechas con nombre de mes y descripción", () => {
    expect(parse("anota un gasto de 2 mil bs en repuestos el 10 de marzo")).toMatchObject({ amount: "2000", date: "2026-03-10", accountId: "ves", description: "repuestos" });
    expect(parse("pagué 15 en Farmatodo con efectivo")).toMatchObject({ amount: "15", description: "Farmatodo", accountId: "cash" });
  });
  it("un importe dudoso o una cantidad no se rellenan", () => {
    for (const q of [
      "gasté 20 y medio", "gasté 20 dólares y medio", "gasté 2 millones y medio", "gasté 100 mil quinientos", "gasté 3 mil millones", "gasté mil 500",
      "gasté 20 con cincuenta", "compré 3 cervezas", "compré 2 kilos de carne", "compré 1 pan", "pagué 2 entradas", "pagué 2 meses de alquiler",
    ]) expect(parse(q), q).toMatchObject({ amount: "" });
    for (const [q, amount] of [["compré pan por 3", "3"], ["compré 15 en comida", "15"], ["pagué 20 con una tarjeta", "20"], ["registra gasto 40 comida", "40"], ["gasté $5 cafés", "5"], ["gasté 2 mil bolívares", "2000"]])
      expect(parse(q), q).toMatchObject({ amount });
  });
  it("fechas: anoche y antes de ayer se calculan; las imprecisas quedan vacías", () => {
    expect(parse("gasté 20 anoche")).toMatchObject({ date: "2026-03-14", description: "" });
    expect(parse("gasté 20 antes de ayer")).toMatchObject({ date: "2026-03-13", description: "" });
    for (const q of ["gasté 300 en enero", "gasté 20 el fin de semana", "gasté 20 a principios de mes", "gasté 20 el otro día"])
      expect(parse(q), q).toMatchObject({ date: "", description: "" });
  });
  it("las consultas y lo que no es un movimiento no preparan nada", () => {
    for (const q of [
      "¿Cuánto gasté este mes?", "¿Cuánto pagué en comida?", "gasto en comida", "gastos de 2025", "gasto del 5", "gasto en 3 meses", "gasto de 3 meses", "ingresos del 3 de marzo",
      "gasto más de 100", "gasté 20?", "¿Cómo registro un gasto?", "muéstrame lo último que anoté", "elimina el gasto de 20",
      "crea un presupuesto de 100", "registra una inversión de 50", "agrega una cuenta", "anota un abono de 20",
      ...CASES.map((c) => c.q), ...EXAMPLES.map((e) => e.q),
    ]) expect(parse(q), q).toBeNull();
  });
  it("la respuesta resume el borrador y deja claro que aún no se guardó", () => {
    const a = answer("gasté 20 en comida en efectivo", data, TODAY, (m, c) => formatMoney(m, c, { locale: "es-VE", currencyDisplay: "code" }));
    expect(a.draft).toMatchObject({ accountId: "cash" });
    expect(a.lines.join("\n")).toMatch(/Todavía no se guardó nada[\s\S]*USD 20,00[\s\S]*Efectivo[\s\S]*Comida/);
    expect(answer("gasté 20", { ...data, accounts: [] }, TODAY, String)).toMatchObject({ href: "/cuentas" });
  });
});
