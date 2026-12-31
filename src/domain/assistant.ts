// Asistente de KOSMOS. Sin modelo: un intérprete por reglas elige una consulta sobre los datos que la
// app ya tiene en memoria y la responde con los mismos cálculos de la UI, o prepara un movimiento nuevo
// (assistant-order.ts) que solo se guarda si la persona lo confirma en el formulario. Nada sale del dispositivo. Los importes los
// formatea `fmt` (respeta «ocultar importes») y jamás se suman monedas distintas.

import { accountBalances, budgetUsage, expenseByCategory, netWorthByCurrency, periodSummary, sortTransactions } from "./calculations";
import { draftLines, parseOrder, type Draft } from "./assistant-order";
import { askedPeriod } from "./assistant-period";
import { estimatedLines, pendingLines, plannedMonth, plannedTopic, type Planned } from "./assistant-planned";
import { formatDate, monthLong, monthOf } from "./dates";
import { positionOf, txsByInvestment } from "./investments";
import { CURRENCIES, type AppData, type Currency, type MoneyMap } from "./types";

// `unknown`: las reglas no reconocieron la pregunta (la pantalla puede probar el clasificador local).
// `draft`: movimiento preparado a partir de una orden; la pantalla lo abre en el formulario para confirmarlo.
export type Answer = { lines: string[]; href?: string; linkLabel?: string; unknown?: boolean; draft?: Draft };
export type Fmt = (minor: number, currency: Currency) => string;

// Consultas de datos que puede elegir el clasificador local; `ask` es la frase canónica que entienden las reglas.
export const INTENTS = {
  saldos: { label: "tus saldos", ask: "cuanto tengo" },
  gasto_periodo: { label: "tus gastos de un período", ask: "cuanto gaste" },
  gasto_por_categoria: { label: "en qué categorías gastas más", ask: "en que gasto mas" },
  presupuestos: { label: "tus presupuestos", ask: "presupuestos" },
  ultimos_movimientos: { label: "tus últimos movimientos", ask: "ultimos movimientos" },
  inversiones: { label: "tus inversiones", ask: "inversiones" },
} as const;
export type Intent = keyof typeof INTENTS;

export const SUGGESTIONS = [
  "¿Cuánto tengo?",
  "¿Cuánto gasté este mes?",
  "¿En qué gasto más?",
  "¿Cómo van mis presupuestos?",
  "Últimos movimientos",
  "¿Cuánto tengo invertido?",
];

export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const CURRENCY_WORDS: [Currency, RegExp][] = [
  ["USD", /\b(usd|dolar(es)?)\b/],
  ["VES", /\b(ves|bs|bolivar(es)?)\b/],
  ["USDT", /\busdt\b/],
  ["ARS", /\b(ars|peso(s)? argentino(s)?)\b/],
  ["BTC", /\b(btc|bitcoin)\b/],
];

const HELP: { keys: RegExp; text: string; href?: string; linkLabel?: string }[] = [
  { keys: /(por cobrar|pendiente|abono|me deben)/, text: "En Ingresos pendientes anotas quién te debe y cuánto; cada abono reduce el saldo pendiente. No crea movimientos ni cambia tus cuentas.", href: "/ingresos-pendientes", linkLabel: "Ingresos pendientes" },
  { keys: /(estimad|previst|gastos? fijos?)/, text: "En Presupuestos, sección Gastos estimados, pulsa «Nuevo gasto estimado». Al pagarlo se registra como gasto en la cuenta que elijas.", href: "/presupuestos", linkLabel: "Presupuestos" },
  { keys: /transfer/, text: "Pulsa «Nuevo movimiento» (el botón + en el móvil) y elige Transferencia. Si las monedas son distintas, indicas también el importe que recibe la cuenta de destino.", href: "/movimientos", linkLabel: "Movimientos" },
  { keys: /(gasto|ingreso|movimiento|registr)/, text: "Pulsa «Nuevo movimiento» (el botón + en el móvil), elige Gasto o Ingreso, indica cuenta, importe y categoría, y guarda.", href: "/movimientos", linkLabel: "Movimientos" },
  { keys: /(ajust|corregir|no coincide)/, text: "En Cuentas, usa «Ajustar saldo» si el saldo real no coincide con el de KOSMOS.", href: "/cuentas", linkLabel: "Cuentas" },
  { keys: /cuenta/, text: "En Cuentas pulsa «Nueva cuenta» e indica nombre, tipo, moneda y saldo inicial.", href: "/cuentas", linkLabel: "Cuentas" },
  { keys: /presupuesto/, text: "En Presupuestos pulsa «Crear presupuesto»: eliges una categoría y un límite mensual, y KOSMOS te muestra cuánto llevas gastado este mes.", href: "/presupuestos", linkLabel: "Presupuestos" },
  { keys: /(ocult|privad|mostrar)/, text: "Usa el icono del ojo en la parte superior para ocultar o mostrar los importes en toda la app.", },
  { keys: /patrimonio/, text: "El patrimonio es el saldo de tus cuentas más el valor estimado de tus inversiones. Se muestra por moneda: KOSMOS no suma monedas distintas." },
];

// Saludos, agradecimientos y «¿qué puedes hacer?»: la pregunta ENTERA es una de estas frases (si trae una consulta, se responde esa).
const GREETING = /^(hola|hey|buenas|buenos dias|buenas tardes|buenas noches|saludos|que tal|hola que tal|hola como estas|como estas)$/;
const THANKS = /^(muchas |mil )?gracias( .*)?$/;
const CAPABILITIES = /^(que (puedes|sabes|haces|podrias) (hacer|responder|contestar|decirme)|que sabes|que haces|en que (me )?(puedes )?ayudas?|para que sirves|como me ayudas|que te puedo (preguntar|consultar)|que puedo (preguntar|preguntarte|consultar)|ayuda|ayudame|help|opciones|menu)$/;
const CAPABILITY_LINES = [
  "Puedo consultar tus datos de KOSMOS y explicarte cómo usar la app. Prueba con:",
  "• ¿Cuánto tengo? (saldos por moneda)",
  "• ¿Cuánto gasté este mes?",
  "• ¿En qué gasto más?",
  "• ¿Cómo van mis presupuestos?",
  "• Últimos movimientos",
  "• ¿Cuánto tengo invertido?",
  "• ¿Cuánto me deben? (ingresos pendientes)",
  "• ¿Qué me falta por pagar? (gastos estimados)",
  "• ¿Cómo registro un gasto? (guías de uso)",
  "• Gasté 20 en comida (preparo el movimiento y tú lo confirmas)",
  "No edito ni elimino nada, y no guardo nada sin tu confirmación.",
];

const READ_ONLY = "No registré ni cambié nada. Puedo preparar gastos, ingresos y transferencias nuevas para que las confirmes (por ejemplo «gasté 20 en comida»); editar, borrar o crear otras cosas se hace desde su pantalla.";
// Órdenes («regístrame…», «quiero borrar…») y frases que cuentan una operación con su importe («gasté 20 en comida»).
const ACTION_WORDS = /\b(crea|registra|anota|apunta|elimina|borra|cambia|modifica|edita|transfiere|agrega|anade|actualiza|guarda)(r)?(me|lo|la|melo|mela)?\b/;
const STATEMENT = /^((hoy|ayer|anota|ya) )*(gaste|pague|compre|cobre|recibi|ingrese|transferi|deposite|me (pagaron|depositaron|transfirieron)|gasto|ingreso|pago)( de| unos| unas)? (?!20\d\d\b)\d/;
const UNKNOWN_PERIOD = "Todavía no sé calcular ese período. Prueba con «hoy», «ayer», «esta semana», «este mes», un mes («octubre»), «los últimos 30 días» o un año («2025»).";

const used = (data: AppData) => CURRENCIES.filter((c) => data.accounts.some((a) => a.currency === c));
const mapLines = (map: MoneyMap, fmt: Fmt, only?: Currency) =>
  CURRENCIES.filter((c) => map[c] !== undefined && (!only || c === only)).map((c) => `• ${fmt(map[c]!, c)}`);

function txTitle(t: AppData["transactions"][number], data: AppData) {
  const acc = (id?: string) => data.accounts.find((a) => a.id === id)?.name ?? "—";
  if (t.type === "transfer") return `Transferencia a ${acc(t.toAccountId)}`;
  if (t.type === "investment") return `Aporte a ${data.investments.find((i) => i.id === t.investmentId)?.name ?? "inversión"}`;
  if (t.type === "divestment") return `Venta de ${data.investments.find((i) => i.id === t.investmentId)?.name ?? "inversión"}`;
  return data.categories.find((c) => c.id === t.categoryId)?.name ?? "Sin categoría";
}

// «¿Cuánto debo?»: KOSMOS no registra deudas propias.
const OWED_BY_ME = /^(cuanto (le )?debo( en total)?|a quien(es)? le debo|(cuales son )?mis deudas)$/;
const NOT_LOADED = "No pude cargar esos datos ahora. Revisa tu conexión y vuelve a preguntar.";

export function answer(question: string, data: AppData, today: string, fmt: Fmt, planned: Planned = {}): Answer {
  const q = norm(question);
  const only = CURRENCY_WORDS.find(([, re]) => re.test(q))?.[0];
  const period = askedPeriod(q, today);
  // Período ya cerrado: saldos y patrimonio se calculan a esa fecha.
  const asOf = period?.explicit && period.to < today ? period : undefined;
  const badPeriod: Answer = { lines: [UNKNOWN_PERIOD] };
  const link = (href: string, linkLabel: string) => ({ href, linkLabel });
  const cur = used(data);

  if (GREETING.test(q)) return { lines: ["¡Hola! Soy el asistente de KOSMOS.", ...CAPABILITY_LINES] };
  if (THANKS.test(q)) return { lines: ["¡Con gusto! Si necesitas algo más, pregúntame por tus saldos, gastos o presupuestos."] };
  if (CAPABILITIES.test(q)) return { lines: CAPABILITY_LINES };

  if (/^(como(?! (van|va|voy|vengo|estan|esta|estoy))|donde|que es|para que|cuando)\b/.test(q)) {
    const h = HELP.find((x) => x.keys.test(q));
    if (h) return { lines: [h.text], ...(h.href ? link(h.href, h.linkLabel!) : {}) };
  }
  const draft = parseOrder(question, data, today);
  if (draft) {
    if (!data.accounts.length) return { lines: ["Primero crea una cuenta para poder registrar movimientos."], ...link("/cuentas", "Cuentas") };
    return { lines: draftLines(draft, data, fmt), draft };
  }
  if (ACTION_WORDS.test(q) || STATEMENT.test(q)) return { lines: [READ_ONLY], ...link("/movimientos", "Movimientos") };

  if (OWED_BY_ME.test(q)) return { lines: ["KOSMOS no registra deudas tuyas. Puedo decirte lo que te deben («¿cuánto me deben?») y los gastos estimados que te faltan por pagar («¿qué me falta por pagar?»)."] };
  const topic = plannedTopic(q);
  if (topic === "pending") {
    const more = link("/ingresos-pendientes", "Ingresos pendientes");
    return { lines: planned.pending ? pendingLines(q, planned.pending, fmt, only) : [NOT_LOADED], ...more };
  }
  if (topic === "estimated") {
    const month = plannedMonth(q, today);
    if (!month) return { lines: ["Los gastos estimados se planifican por mes. Pregunta por «este mes», «el mes que viene» o un mes («octubre»)."] };
    return { lines: planned.estimated ? estimatedLines(month, planned.estimated, fmt, only) : [NOT_LOADED], ...link("/presupuestos", "Presupuestos") };
  }

  if (/presupuesto/.test(q)) {
    if (!data.budgets.length) return { lines: ["Aún no tienes presupuestos creados."], ...link("/presupuestos", "Presupuestos") };
    if (!period) return badPeriod;
    // Los presupuestos son mensuales: otro mes solo si se pidió exactamente un mes (el título dice cuál se muestra).
    const month = period.month ?? monthOf(today);
    const lines = data.budgets.filter((b) => !only || b.currency === only).map((b) => {
      const u = budgetUsage(b, data, month);
      const name = data.categories.find((c) => c.id === b.categoryId)?.name ?? "Sin categoría";
      return `• ${name}: ${fmt(u.spent, b.currency)} de ${fmt(b.limit, b.currency)} (${Math.round(u.ratio * 100)} %)${u.over ? ` — excedido por ${fmt(-u.remaining, b.currency)}` : ""}`;
    });
    return { lines: [`Presupuestos de ${monthLong(month)}:`, ...(lines.length ? lines : ["No hay presupuestos en esa moneda."])], ...link("/presupuestos", "Presupuestos") };
  }

  if (/patrimonio/.test(q)) {
    if (!period) return badPeriod;
    const lines = mapLines(netWorthByCurrency(data, asOf?.to), fmt, only);
    return { lines: [`Tu patrimonio (cuentas + valor estimado de inversiones)${asOf ? ` al cierre de ${asOf.label}` : ""}, por moneda:`, ...(lines.length ? lines : ["Sin datos todavía."]), "No sumo monedas distintas."], ...link("/estadisticas", "Estadísticas") };
  }

  if (/inversi|invertid|portafolio/.test(q)) {
    if (!data.investments.length) return { lines: ["Aún no tienes inversiones registradas."], ...link("/inversiones", "Inversiones") };
    const by = txsByInvestment(data.transactions);
    const lines = data.investments.filter((i) => !only || i.currency === only).map((i) => `• ${i.name}: ${fmt(positionOf(i, by.get(i.id) ?? [], today).value, i.currency)}`);
    return { lines: ["Valor estimado actual de tus inversiones (según tus valoraciones manuales):", ...lines], ...link("/inversiones", "Inversiones") };
  }

  if (/(gast|egreso|en que)/.test(q) || /(ingres|cobr|gane|ganancia)/.test(q) || /(ahorr(e|aste)|cuanto ahorro|resultado|balance del)/.test(q)) {
    if (!period) return badPeriod;
    // Los cálculos de la app agrupan por mes: se filtra antes por fecha para días y semanas.
    const scoped = { ...data, transactions: data.transactions.filter((t) => t.date >= period.from && t.date <= period.to) };
    const from = monthOf(period.from);
    const to = monthOf(period.to);
    const label = period.label;
    const s = periodSummary(scoped, from, to);
    const cat = data.categories.find((c) => norm(c.name).length > 2 && q.includes(norm(c.name)));
    if (/(gast|egreso|en que)/.test(q)) {
      if (cat) {
        const lines = cur.filter((c) => !only || c === only).flatMap((c) => {
          const v = expenseByCategory(scoped, from, to, c).find((x) => x.categoryId === cat.id)?.value;
          return v ? [`• ${fmt(v, c)}`] : [];
        });
        return { lines: [`Gasto en ${cat.name} (${label}):`, ...(lines.length ? lines : ["Sin gastos en esa categoría."])], ...link("/estadisticas", "Estadísticas") };
      }
      if (/(en que|categoria|mas)/.test(q)) {
        const lines = cur.filter((c) => !only || c === only).flatMap((c) => {
          const top = expenseByCategory(scoped, from, to, c).slice(0, 3);
          return top.length ? [`${c}:`, ...top.map((x) => `• ${x.name}: ${fmt(x.value, c)} (${Math.round(x.pct)} %)`)] : [];
        });
        return { lines: [`Tus mayores gastos (${label}):`, ...(lines.length ? lines : ["Sin gastos en ese período."])], ...link("/estadisticas", "Estadísticas") };
      }
      const lines = mapLines(s.expense, fmt, only);
      return { lines: [`Gastos (${label}):`, ...(lines.length ? lines : ["Sin gastos en ese período."])], ...link("/movimientos", "Movimientos") };
    }
    const kind = /(ingres|cobr|gane|ganancia)/.test(q) ? "income" : "result";
    const lines = mapLines(s[kind], fmt, only);
    const title = kind === "income" ? "Ingresos" : "Resultado (ingresos − gastos)";
    return { lines: [`${title} (${label}):`, ...(lines.length ? lines : ["Sin movimientos en ese período."])], ...link("/movimientos", "Movimientos") };
  }

  if (/(saldo|tengo|tenia|disponible|cuanto hay|cuentas?)\b/.test(q) && !/(ultim|reciente)/.test(q)) {
    if (!data.accounts.length) return { lines: ["Aún no tienes cuentas. Crea una para empezar."], ...link("/cuentas", "Cuentas") };
    if (!period) return badPeriod;
    const bal = accountBalances(data, asOf?.to);
    const when = asOf ? ` al cierre de ${asOf.label}` : "";
    const named = data.accounts.find((a) => norm(a.name).length > 2 && q.includes(norm(a.name)));
    if (named) return { lines: [`Saldo de ${named.name}${when}: ${fmt(bal.get(named.id) ?? 0, named.currency)}`], ...link("/cuentas", "Cuentas") };
    const lines = cur.filter((c) => !only || c === only).flatMap((c) => {
      const accs = data.accounts.filter((a) => a.currency === c);
      return [`${c}:`, ...accs.map((a) => `• ${a.name}: ${fmt(bal.get(a.id) ?? 0, c)}`)];
    });
    return { lines: [`Saldo disponible${when} por moneda (no se suman monedas distintas):`, ...(lines.length ? lines : ["No tienes cuentas en esa moneda."])], ...link("/cuentas", "Cuentas") };
  }

  if (/(ultim|reciente|movimiento)/.test(q)) {
    if (!period) return badPeriod;
    const scoped = period.explicit ? data.transactions.filter((t) => t.date >= period.from && t.date <= period.to) : data.transactions;
    const last = sortTransactions(scoped).slice(0, 5);
    if (!last.length) return { lines: [period.explicit ? `Sin movimientos (${period.label}).` : "Aún no tienes movimientos."], ...link("/movimientos", "Movimientos") };
    const lines = last.map((t) => {
      const c = data.accounts.find((a) => a.id === t.accountId)?.currency ?? "USD";
      return `• ${formatDate(t.date)} · ${txTitle(t, data)} · ${t.type === "income" || t.type === "divestment" ? "+" : t.type === "expense" || t.type === "investment" ? "−" : ""}${fmt(t.amount, c)}`;
    });
    return { lines: [period.explicit ? `Tus últimos movimientos (${period.label}):` : "Tus últimos movimientos:", ...lines], ...link("/movimientos", "Movimientos") };
  }

  return { lines: ["No entendí esa pregunta. Solo respondo sobre tus datos de KOSMOS (saldos, gastos, ingresos, presupuestos, inversiones, patrimonio y últimos movimientos) o cómo usar la app. Prueba con «¿Cuánto tengo?» o «¿En qué gasto más?»."], unknown: true };
}

// Responde como la consulta `intent`. Solo se usa con preguntas que las reglas no reconocieron (`unknown`), así que
// la frase canónica va delante y gana; la pregunta original aporta período, moneda, categoría o cuenta.
export const answerAs = (intent: Intent, question: string, data: AppData, today: string, fmt: Fmt): Answer =>
  answer(`${INTENTS[intent].ask} ${question}`, data, today, fmt);
