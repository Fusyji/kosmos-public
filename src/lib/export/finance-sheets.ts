/**
 * EXPORT E01 — Construcción de las hojas Excel a partir de AppData.
 *
 * Reglas (documentadas en docs/fase-export-e01.md):
 *  - Los importes se exportan DOS veces: como número entero exacto en unidades
 *    menores (columna «… (menor)», fiel al dato almacenado) y como texto
 *    legible con su moneda (columna «… (formato)», solo para lectura humana).
 *    Nunca se convierten monedas ni se suman importes de monedas distintas.
 *  - Las fechas se exportan como texto AAAA-MM-DD: sin zona horaria, sin
 *    ambigüedad ni desplazamientos por serialización de Excel.
 *  - Cada fila conserva el UUID original y las referencias (IDs) para poder
 *    reconstruir las relaciones.
 *  - La tasa de una transferencia se exporta como TEXTO EXACTO (el valor
 *    guardado, con todos sus decimales: NUMERIC(30,12) trae 12). Nunca se
 *    convierte a número ni se escala: cero aritmética en coma flotante.
 *  - Las transferencias son UNA fila contable: se exportan solo en su hoja,
 *    nunca duplicadas en «Movimientos».
 */

import { formatMoney } from "@/domain/money";
import { pendingRemaining, type PendingData } from "@/domain/pending-income";
import type { EstimatedExpense } from "@/domain/estimated-expenses";
import type { AppData, Currency } from "@/domain/types";
import type { Sheet } from "./xlsx";

/** Columna con formato visual y ancho discreto para identificadores técnicos. */
function col(header: string, width: number) {
  const formato = FORMATO[header] ?? "text";
  const esId = formato === "id";
  return { header, width: esId ? Math.min(width, 22) : width, format: formato };
}

/** Formato por nombre de columna: presentación sin alterar datos (EXPORT E03). */
const FORMATO: Record<string, "text" | "number" | "money" | "date" | "id"> = {
  "ID": "id",
  "Inversión (ID)": "id",
  "Cuenta (ID)": "id",
  "Categoría (ID)": "id",
  "Pendiente (ID)": "id",
  "Cuenta origen (ID)": "id",
  "Cuenta destino (ID)": "id",
  "Movimientos incluidos (IDs)": "text",
  "Importe (menor)": "number",
  "Pendiente (menor)": "number",
  "Día de pago": "number",
  "Ajuste (menor)": "number",
  "Saldo fijado (menor)": "number",
  "Importe enviado (menor)": "number",
  "Importe recibido (menor)": "number",
  // MULTIMONEDA 02: comisión (moneda de origen) y total debitado del origen.
  "Comisión (menor)": "number",
  "Comisión (formato)": "money",
  "Total debitado (menor)": "number",
  "Total debitado (formato)": "money",
  "Valor (menor)": "number",
  "Límite mensual (menor)": "number",
  "Saldo inicial (menor)": "number",
  "Valor actual (menor)": "number",
  "Importe (formato)": "money",
  "Pendiente (formato)": "money",
  "Ajuste (formato)": "money",
  "Saldo fijado (formato)": "money",
  "Importe enviado (formato)": "money",
  "Importe recibido (formato)": "money",
  "Valor (formato)": "money",
  "Límite mensual (formato)": "money",
  "Saldo inicial (formato)": "money",
  "Valor actual (formato)": "money",
  "Fecha": "date",
  "Moneda": "date",
  // Texto exacto: conserva los 12 decimales de NUMERIC(30,12) sin parsear.
  "Tasa (VES por 1 USD)": "text",
  "Fecha de la tasa": "date",
  "Método de verificación": "text",
  "Referencia FX (ID)": "id",
};



const EXPORTED_AT_NOTE = "Columna numérica = unidades menores enteras (100 = 1,00 de la moneda). Las columnas «(formato)» son texto legible y no deben usarse para calcular.";

/** Etiquetas legibles sin perder el código original. */
const TX_TYPE: Record<string, string> = {
  income: "Ingreso",
  expense: "Gasto",
  transfer: "Transferencia",
  investment: "Inversión (aporte)",
  divestment: "Desinversión (venta)",
};
const ACCOUNT_TYPE: Record<string, string> = { cash: "Efectivo", bank: "Banco", wallet: "Cartera", savings: "Ahorro" };
const INVEST_KIND: Record<string, string> = { stock: "Acción", etf: "ETF", crypto: "Cripto", other: "Otro" };

/** Importe en unidades menores: entero exacto, seguro como número en Excel. */
const menor = (minor: number) => minor;

/** Importe formateado con su moneda (texto, nunca para calcular). */
const formato = (minor: number, currency: Currency) => formatMoney(minor, currency);

export type ExportMeta = {
  /** Identidad del propietario de los datos (UUID de la sesión). */
  userId: string;
  /** Instante de generación ISO (UTC). */
  generatedAt: string;
};

export function exportFileName(now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return `KOSMOS_Exportacion_${day}.xlsx`;
}

function resumenSheet(data: AppData, meta: ExportMeta): Sheet {
  const movimientos = data.transactions.filter((t) => t.type === "income" || t.type === "expense");
  const transferencias = data.transactions.filter((t) => t.type === "transfer");
  const valoraciones = data.investments.reduce((n, i) => n + i.valuations.length, 0);
  return {
    name: "Resumen",
    columns: [col("Campo", 34), col("Valor", 60)],
    rows: [
      ["Fecha de generación (UTC)", meta.generatedAt],
      ["Aplicación", "KOSMOS — finanzas personales"],
      ["Usuario (identificador)", meta.userId],
      ["Cuentas", data.accounts.length],
      ["Categorías", data.categories.length],
      ["Movimientos (ingresos y gastos)", movimientos.length],
      ["Transferencias", transferencias.length],
      ["Inversiones", data.investments.length],
      ["Valoraciones de inversiones", valoraciones],
      ["Presupuestos", data.budgets.length],
      ["Moneda principal", data.settings.mainCurrency],
      ["Preferencia «ocultar importes»", data.settings.hideAmounts ? "Sí" : "No"],
      ["Nota sobre importes", EXPORTED_AT_NOTE],
      ["Nota sobre fechas", "Fechas en formato AAAA-MM-DD (sin zona horaria)."],
      ["Nota sobre monedas", "Cada importe pertenece a la moneda indicada en su fila; las monedas nunca se suman entre sí."],
      ["Nota sobre procedencia", "Datos propios del usuario, sin conversiones de divisas ni datos de otros usuarios."],
    ],
  };
}


export function buildFinanceSheets(data: AppData, meta: ExportMeta, pending?: PendingData, estimated?: EstimatedExpense[]): Sheet[] {
  const accountById = new Map(data.accounts.map((a) => [a.id, a]));
  const categoryById = new Map(data.categories.map((c) => [c.id, c]));
  const movimientos = data.transactions.filter((t) => t.type === "income" || t.type === "expense");
  const transferencias = data.transactions.filter((t) => t.type === "transfer");

  const sheets: Sheet[] = [
    resumenSheet(data, meta),

    {
      name: "Cuentas",
      columns: [
        col("ID", 38),
        col("Nombre", 22),
        col("Tipo", 14),
        col("Tipo (código)", 14),
        col("Moneda", 10),
        col("Saldo inicial (menor)", 20),
        col("Saldo inicial (formato)", 20),
      ],
      rows: data.accounts.map((a) => [
        a.id,
        a.name,
        ACCOUNT_TYPE[a.type] ?? a.type,
        a.type,
        a.currency,
        menor(a.openingBalance),
        formato(a.openingBalance, a.currency),
      ]),
    },

    {
      name: "Categorías",
      columns: [
        col("ID", 38),
        col("Nombre", 24),
        col("Tipo", 12),
      ],
      rows: data.categories.map((c) => [c.id, c.name, c.kind === "income" ? "Ingreso" : "Gasto"]),
    },

    {
      name: "Movimientos",
      columns: [
        col("ID", 38),
        col("Fecha", 12),
        col("Tipo", 12),
        col("Tipo (código)", 14),
        col("Descripción", 30),
        col("Cuenta (ID)", 38),
        col("Cuenta", 20),
        col("Categoría (ID)", 38),
        col("Categoría", 20),
        col("Moneda", 10),
        col("Importe (menor)", 16),
        col("Importe (formato)", 18),
      ],
      rows: movimientos.map((t) => {
        const account = accountById.get(t.accountId);
        const category = t.categoryId ? categoryById.get(t.categoryId) : undefined;
        const currency: Currency = account?.currency ?? data.settings.mainCurrency;
        return [
          t.id,
          t.date,
          TX_TYPE[t.type] ?? t.type,
          t.type,
          t.description ?? "",
          t.accountId,
          account?.name ?? "(cuenta no encontrada)",
          t.categoryId ?? "",
          category?.name ?? "(sin categoría)",
          currency,
          menor(t.amount),
          formato(t.amount, currency),
        ];
      }),
    },

    {
      name: "Transferencias",
      filter: true,
      columns: [
        col("ID", 38),
        col("Fecha", 12),
        col("Descripción", 30),
        col("Cuenta origen (ID)", 38),
        col("Cuenta origen", 20),
        col("Moneda origen", 12),
        col("Importe enviado (menor)", 20),
        col("Importe enviado (formato)", 20),
        // MULTIMONEDA 02: comisión (moneda de origen) y total debitado del origen
        // (principal + comisión; sin comisión, el total ES el principal).
        col("Comisión (menor)", 18),
        col("Comisión (formato)", 18),
        col("Total debitado (menor)", 20),
        col("Total debitado (formato)", 20),
        col("Cuenta destino (ID)", 38),
        col("Cuenta destino", 20),
        col("Moneda destino", 12),
        col("Importe recibido (menor)", 20),
        col("Importe recibido (formato)", 20),
        col("Tasa (VES por 1 USD)", 18),
        col("Fecha de la tasa", 14),
        col("Procedencia de la tasa", 18),
        col("Método de verificación", 18),
        // MULTIMONEDA 01B: distingue la referencia histórica de la tasa manual.
        col("Referencia FX (ID)", 38),
      ],
      rows: transferencias.map((t) => {
        const from = accountById.get(t.accountId);
        const to = t.toAccountId ? accountById.get(t.toAccountId) : undefined;
        return [
          t.id,
          t.date,
          t.description ?? "",
          t.accountId,
          from?.name ?? "(cuenta no encontrada)",
          from?.currency ?? "",
          menor(t.amount),
          from ? formato(t.amount, from.currency) : "",
          // MULTIMONEDA 02: la comisión se exporta SIEMPRE (0 en las
          // transferencias históricas) y el total debitado del origen la suma.
          menor(t.feeAmount ?? 0),
          from ? formato(t.feeAmount ?? 0, from.currency) : "",
          menor(t.amount + (t.feeAmount ?? 0)),
          from ? formato(t.amount + (t.feeAmount ?? 0), from.currency) : "",
          t.toAccountId ?? "",
          to?.name ?? "(cuenta no encontrada)",
          to?.currency ?? "",
          t.toAmount === undefined ? "" : menor(t.toAmount),
          t.toAmount !== undefined && to ? formato(t.toAmount, to.currency) : "",
          // Tasa en TEXTO EXACTO (el valor guardado, con sus decimales completos).
          ...(t.rate !== undefined
            ? [t.rate, t.rateEffectiveDate ?? "", t.rateSource ?? "", t.rateVerificationMethod ?? "", t.rateFxRateId ?? ""]
            : ["", "", "", "", ""]),
        ];
      }),
    },

    {
      name: "Inversiones",
      columns: [
        col("ID", 38),
        col("Nombre", 24),
        col("Tipo", 12),
        col("Tipo (código)", 14),
        col("Moneda", 10),
        col("Valor actual (menor)", 20),
        col("Valor actual (formato)", 20),
        col("Nº de valoraciones", 16),
      ],
      rows: data.investments.map((i) => [
        i.id,
        i.name,
        INVEST_KIND[i.kind] ?? i.kind,
        i.kind,
        i.currency,
        menor(i.currentValue),
        formato(i.currentValue, i.currency),
        i.valuations.length,
      ]),
    },

    {
      name: "Valoraciones",
      columns: [
        col("Inversión (ID)", 38),
        col("Inversión", 24),
        col("Fecha", 12),
        col("Moneda", 10),
        col("Valor (menor)", 16),
        col("Valor (formato)", 18),
        col("Movimientos incluidos (IDs)", 60),
      ],
      rows: data.investments.flatMap((i) =>
        i.valuations.map((v) => [i.id, i.name, v.date, i.currency, menor(v.value), formato(v.value, i.currency), (v.includedTxIds ?? []).join(" | ")])
      ),
    },

    {
      name: "Presupuestos",
      columns: [
        col("ID", 38),
        col("Categoría (ID)", 38),
        col("Categoría", 22),
        col("Moneda", 10),
        col("Límite mensual (menor)", 20),
        col("Límite mensual (formato)", 20),
      ],
      rows: data.budgets.map((b) => [
        b.id,
        b.categoryId,
        categoryById.get(b.categoryId)?.name ?? "(sin categoría)",
        b.currency,
        menor(b.limit),
        formato(b.limit, b.currency),
      ]),
    },

    {
      name: "Preferencias",
      columns: [col("Preferencia", 26), col("Valor", 30)],
      rows: [
        ["Moneda principal", data.settings.mainCurrency],
        ["Ocultar importes", data.settings.hideAmounts ? "Sí" : "No"],
      ],
    },
  ];
  if (data.balanceAdjustments?.length) {
    sheets.push({
      name: "Ajustes de saldo",
      columns: [col("ID", 38), col("Cuenta (ID)", 38), col("Cuenta", 24), col("Fecha", 12), col("Moneda", 10), col("Ajuste (menor)", 18), col("Ajuste (formato)", 18), col("Saldo fijado (menor)", 18), col("Saldo fijado (formato)", 18)],
      rows: data.balanceAdjustments.map((adjustment) => {
        const account = accountById.get(adjustment.accountId);
        return [adjustment.id, adjustment.accountId, account?.name ?? "", adjustment.date, account?.currency ?? "", adjustment.amount,
          account ? formato(adjustment.amount, account.currency) : "", adjustment.target, account ? formato(adjustment.target, account.currency) : ""];
      }),
    });
  }
  if (pending) {
    const incomes = new Map(pending.incomes.map((income) => [income.id, income]));
    sheets.push({
      name: "Ingresos pendientes",
      columns: [col("ID", 38), col("Nombre", 24), col("Moneda", 10), col("Importe (menor)", 18), col("Importe (formato)", 18), col("Pendiente (menor)", 18), col("Pendiente (formato)", 18)],
      rows: pending.incomes.map((income) => [income.id, income.name, income.currency, income.amount, formato(income.amount, income.currency), pendingRemaining(income, pending.payments), formato(pendingRemaining(income, pending.payments), income.currency)]),
    }, {
      name: "Abonos pendientes",
      columns: [col("ID", 38), col("Pendiente (ID)", 38), col("Nombre", 24), col("Fecha", 12), col("Moneda", 10), col("Importe (menor)", 18), col("Importe (formato)", 18)],
      rows: pending.payments.map((payment) => {
        const income = incomes.get(payment.pendingIncomeId);
        return [payment.id, payment.pendingIncomeId, income?.name ?? "", payment.date, income?.currency ?? "", payment.amount, income ? formato(payment.amount, income.currency) : ""];
      }),
    });
  }
  if (estimated) {
    sheets.push({
      name: "Gastos estimados",
      columns: [col("ID", 38), col("Nombre", 24), col("Tipo", 14), col("Mes de inicio", 14), col("Día de pago", 12), col("Categoría (ID)", 38), col("Categoría", 22), col("Moneda", 10), col("Importe (menor)", 18), col("Importe (formato)", 18)],
      rows: estimated.map((expense) => [expense.id, expense.name, expense.kind === "fixed" ? "Fijo" : "Variable", expense.month, expense.day, expense.categoryId, categoryById.get(expense.categoryId)?.name ?? "", expense.currency, expense.amount, formato(expense.amount, expense.currency)]),
    });
  }
  // Filtros solo en hojas tabulares: el resumen y las preferencias son clave/valor.
  for (const sheet of sheets) sheet.filter = sheet.name !== "Resumen" && sheet.name !== "Preferencias";
  return sheets;
}
