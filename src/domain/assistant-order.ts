// Fase 2: convierte «gasté 20 en comida» en un borrador de movimiento. Solo prepara los campos: guardar lo hace la persona
// desde el formulario de siempre (con sus validaciones). Reglas fijas, sin modelo; lo que no está claro se deja VACÍO.
import { formatDate, isValidISODate } from "./dates";
import { MAX_MINOR, parseDecimal, parseMoney } from "./money";
import type { Account, AppData, Currency, TransactionType } from "./types";

export type Draft = {
  type: Extract<TransactionType, "expense" | "income" | "transfer">;
  amount: string;
  date: string;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  description: string;
};

// Mismo largo que el original (los acentos desaparecen): así la descripción se recorta del texto con acentos.
const plain = (s: string) => s.normalize("NFC").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const words = (s: string) => plain(s).replace(/[^a-z0-9]+/g, " ").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PREFIX = /^((oye|hola|por favor|porfa|ya|(quiero|necesito|puedes|podrias|me puedes)( que)?)[ ,]+)*/;
const QUESTION = /^(cuanto|cuanta|cuantos|como|que|en que|donde|cual|cuales|cuando|por que|quien|a quien)\b/;
const COMMAND = /^(registra|registrame|registrar|registre|registres|anota|anotame|anotar|anote|apunta|apuntame|apuntar|agrega|agregame|agregar|anade|anademe|anadir|guarda|guardar|crea|crear)(me|lo)?\b/;
const MOVE = /^(transfiere|transfiereme|transferir|transferi|transferencia|pasa|pasar|pase|mueve|mover|movi)\b/;
const INCOME = /^(cobre|recibi|ingrese|ingreso|me (pagaron|depositaron|transfirieron|ingresaron|dieron|abonaron))\b/;
const EXPENSE = /^(gaste|pague|compre|gasto|pago)\b/;
// Otras cosas que no son un movimiento (o son de otra pantalla).
const NOT_MOVEMENT = /\b(presupuesto|categoria|inversion(es)?|invert\w*|acciones|abono|pendientes?|estimados?|cuenta nueva|nueva cuenta|(crea|crear|agrega|agregar|anade|anadir) (una |otra )?cuenta)\b/;

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CURRENCY_WORDS: [Currency, RegExp][] = [
  ["USD", /\b(usd|dolar(es)?)\b/],
  ["VES", /\b(ves|bs|bolivar(es)?)\b/],
  ["USDT", /\busdt\b/],
  ["ARS", /\b(ars|pesos?)\b/],
  ["BTC", /\b(btc|bitcoins?)\b/],
];
// Palabras habituales → trozos de nombre de categoría con los que suele coincidir.
const SYNONYMS: [RegExp, RegExp][] = [
  [/\b(comida|supermercado|mercado|almuerzo|almorce|cena|cene|desayuno|restaurante|cafe|panaderia)\b/, /comida|aliment|mercado|restaur/],
  [/\b(gasolina|taxi|uber|bus|autobus|pasaje|metro|estacionamiento)\b/, /transport|vehic|carro/],
  [/\b(alquiler|renta|condominio)\b/, /vivienda|alquiler|hogar|casa/],
  [/\b(luz|agua|internet|telefono|gas|electricidad)\b/, /servicio|hogar|vivienda/],
  [/\b(medicina|medicinas|medico|farmacia|consulta)\b/, /salud/],
  [/\b(cine|juego|juegos|fiesta|streaming|netflix)\b/, /ocio|entreten|diversion/],
  [/\b(sueldo|salario|nomina|quincena)\b/, /salario|sueldo|nomina/],
];

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Fecha del movimiento («» si menciona una que no sabemos calcular) y el texto sin esas palabras. */
function takeDate(said: string, today: string): { date: string; rest: string } {
  const text = said.replace(/\b(antes de (ayer|anoche)|anteanoche)\b/g, "anteayer").replace(/\banoche\b/g, "ayer");
  const named = text.match(new RegExp(`\\b(?:el )?(\\d{1,2}) de (${MONTHS.join("|")})(?: (?:de|del) (20\\d\\d))?`));
  if (named) {
    const at = (year: number) => `${year}-${String(MONTHS.indexOf(named[2]) + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
    const year = Number(today.slice(0, 4));
    const date = named[3] ? at(Number(named[3])) : at(year) > today ? at(year - 1) : at(year);
    return { date: isValidISODate(date) && date <= today ? date : "", rest: text.replace(named[0], " ") };
  }
  // Un mes sin día, «el fin de semana», «a principios de…»: no se sabe qué día fue.
  const unknown = text.match(
    new RegExp(`\\b((el )?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(semana|mes|ano) (pasad[oa]|anterior)|hace \\w+ (dias?|semanas?|meses)|el (dia )?\\d{1,2}(?![.,]?\\d)|manana|(en|de|durante) (${MONTHS.join("|")})|(el )?(fin de semana|finde|fin de mes|otro dia)|(principios|finales|mediados) de \\w+)\\b`),
  );
  if (unknown) return { date: "", rest: text.replace(unknown[0], " ") };
  const rel = text.match(/\b(anteayer|antier|ayer|hoy)\b/);
  const offset = !rel ? 0 : rel[1] === "ayer" ? -1 : rel[1] === "hoy" ? 0 : -2;
  return { date: addDays(today, offset), rest: text.replace(/\b(anteayer|antier|ayer|hoy|este mes|esta semana)\b/g, " ") };
}

// Palabras que continúan una cifra («20 y medio», «100 mil quinientos», «mil 500»): no sabemos sumarlas.
const BIG = "mil|millon(?:es)?|cien(?:to)?|\\w+cientos|quinientos|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa";
const NUMBER_WORD = `(?:${BIG}|un[ao]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\\w+|veinti\\w+|medio|media|pico)`;
const CURRENCY_AFTER = "(?:dolar(?:es)?|usd|usdt|ves|bs|bolivar(?:es)?|pesos?|ars|btc|bitcoins?)";
const CONTINUES = new RegExp(`^\\s*(?:${CURRENCY_AFTER}\\s+)?(?:y\\s+|con\\s+(?!un[ao]?\\b))?${NUMBER_WORD}\\b`);
// Lo que puede seguir a un importe; otra palabra en plural («3 cervezas») o tras «compré» indica una cantidad.
const AFTER_MONEY = new RegExp(`^(?:${CURRENCY_AFTER}|de|en|por|con|desde|hacia|a|al|para|hoy|ayer|anteayer|antier|el|la|este|esta|mas|menos)$`);
const MEASURE = /^(kilos?|kg|gramos?|litros?|unidad(es)?|mes(es)?|dias?|semanas?|anos?|horas?|minutos?|veces|personas?)$/;

/** Un único importe, tal como se escribió («20», «1.234,50», «20 mil»); «» si no hay, hay varios o es dudoso. */
function takeAmount(text: string, buying: boolean): string {
  const found = [...text.matchAll(/(\d+(?:[.,]\d+)*)(\s*(mil|millon(?:es)?|k)\b)?/g)];
  if (found.length !== 1) return "";
  const [match, number, , unit] = found[0];
  const before = text.slice(0, found[0].index);
  const after = text.slice(found[0].index + match.length);
  if (new RegExp(`\\b(?:${BIG})\\s+(?:y\\s+)?$`).test(before) || CONTINUES.test(after)) return "";
  const next = /^\s*([a-z]+)/.exec(after)?.[1];
  if (next && !/\$\s*$/.test(before) && !AFTER_MONEY.test(next) && (buying || MEASURE.test(next) || next.endsWith("s"))) return "";
  if (!unit) return number;
  const minor = parseDecimal(number, 2, MAX_MINOR);
  const total = minor === null ? null : minor * (unit.startsWith("millon") ? 1_000_000 : 1_000);
  return total !== null && total <= MAX_MINOR ? String(total / 100).replace(".", ",") : "";
}

type Mention = { account: Account; at: number; to: boolean; from: boolean };

/** Cuentas nombradas: por el nombre completo y, si no, por una palabra que solo tenga una cuenta. Devuelve el texto sin ellas. */
function takeAccounts(text: string, accounts: Account[]): { mentions: Mention[]; rest: string } {
  let rest = text;
  const mentions: Mention[] = [];
  const take = (account: Account, name: string) => {
    const m = new RegExp(`\\b${escape(name)}\\b`).exec(rest);
    if (!m || mentions.some((x) => x.account.id === account.id)) return;
    const before = rest.slice(0, m.index);
    mentions.push({ account, at: m.index, to: /\b(a|al|hacia|para)( (la|mi|el))?( cuenta| banco)?( de)? $/.test(before), from: /\b(de|del|desde)( (la|mi|el))?( cuenta| banco)?( de)? $/.test(before) });
    rest = rest.slice(0, m.index) + " ".repeat(m[0].length) + rest.slice(m.index + m[0].length);
  };
  const byLength = [...accounts].sort((a, b) => words(b.name).length - words(a.name).length);
  for (const a of byLength) if (words(a.name).length > 1) take(a, words(a.name));
  for (const a of byLength) {
    for (const w of words(a.name).split(" ")) {
      if (w.length > 3 && w !== "cuenta" && accounts.filter((o) => words(o.name).split(" ").includes(w)).length === 1) take(a, w);
    }
  }
  return { mentions: mentions.sort((a, b) => a.at - b.at), rest };
}

const only = <T,>(list: T[]) => (list.length === 1 ? list[0] : undefined);

function findCategory(text: string, data: AppData, kind: "income" | "expense") {
  const cats = data.categories.filter((c) => c.kind === kind).sort((a, b) => b.name.length - a.name.length);
  const byName = cats.find((c) => words(c.name).split(" ").some((w) => w.length > 2 && new RegExp(`\\b${escape(w.replace(/s$/, ""))}s?\\b`).test(text)));
  if (byName) return byName;
  for (const [said, name] of SYNONYMS) if (said.test(text)) { const c = cats.find((x) => name.test(words(x.name))); if (c) return c; }
}

function description(original: string, skip: string[]): string {
  const norm = plain(original);
  const found = [...norm.matchAll(/\b(?:en|por|de) (?:(?:el|la|los|las|un|una|mi) )?([a-z ]{3,60}?)(?= (?:en|por|con|desde|hacia|ayer|hoy|anteayer|el \d+)\b|\s*(?:[,.?!\d]|$))/g)];
  for (const m of found.reverse()) {
    const text = words(m[1]);
    if (!text || skip.some((s) => s.includes(text)) || CURRENCY_WORDS.some(([, re]) => re.test(text))) continue;
    const start = m.index + m[0].length - m[1].length;
    return original.normalize("NFC").slice(start, start + m[1].length).trim();
  }
  return "";
}

export function parseOrder(question: string, data: AppData, today: string): Draft | null {
  const text = plain(question).replace(/[¿¡!]/g, " ").replace(/\s+/g, " ").trim();
  // El tipo se busca sin las palabras de fecha («el lunes pagué…»).
  const body = takeDate(text, today).rest.replace(/\s+/g, " ").trim().replace(PREFIX, "");
  if (QUESTION.test(body) || NOT_MOVEMENT.test(text)) return null;
  const command = COMMAND.exec(body);
  // Tras «anota»/«registra» viene el tipo («un gasto de…») o directamente el importe.
  const what = command ? body.slice(command[0].length).trim().replace(/^(un|una|el|la|otro|otra|nuevo|nueva) /, "") : body;
  let type: Draft["type"];
  if (MOVE.test(what)) type = "transfer";
  else if (INCOME.test(what)) type = "income";
  else if (EXPENSE.test(what)) type = "expense";
  else if (command && /^(movimiento|\$? ?\d|que (gaste|pague|compre))/.test(what)) type = "expense";
  else if (command && /^que (cobre|recibi|me pagaron)/.test(what)) type = "income";
  else return null;

  // «gasto de 12…» cuenta una operación; «gasto del 5» o «gasto en 3 meses» son consultas.
  if (!command && /^(gasto|ingreso|pago)\b/.test(what) && (!/^(gasto|ingreso|pago)( movil)?( de)? ?\$? ?\d/.test(what) || /\d (mes(es)?|dias?|semanas?|anos?)\b/.test(what)))
    return null;

  const accounts = takeAccounts(text, data.accounts);
  const dated = takeDate(accounts.rest, today);
  const amount = takeAmount(dated.rest, /\bcompre\b/.test(what));
  // «gasto de 2025» pregunta por un año.
  if (!command && /\b(de|en|del|ano) 20\d\d[ ?.]*$/.test(dated.rest)) return null;
  // Sin «anota/registra», una frase sin importe o que compara («más de 100») es una pregunta.
  if (!command && (!/\d/.test(dated.rest) || /\?\s*$/.test(question) || /\b(mas|menos) de\b|\bultim[oa]s\b/.test(text))) return null;

  const currency = CURRENCY_WORDS.find(([, re]) => re.test(dated.rest))?.[0];
  const fits = (a?: Account) => (a && (!currency || a.currency === currency) ? a : undefined);
  const named = accounts.mentions;
  let from: Account | undefined;
  let to: Account | undefined;
  if (type === "transfer") {
    const destination = named.find((m) => m.to) ?? named.find((m) => !m.from && m !== named[0]);
    from = (named.find((m) => m.from) ?? named.find((m) => m !== destination))?.account;
    to = destination?.account;
    if (to?.id === from?.id) to = undefined;
  } else if (named.length) {
    from = fits(only(named)?.account);
  } else if (/\befectivo\b/.test(text)) {
    from = fits(only(data.accounts.filter((a) => a.type === "cash" && (!currency || a.currency === currency))));
  } else {
    from = currency ? only(data.accounts.filter((a) => a.currency === currency)) : only(data.accounts);
  }
  const category = type === "transfer" ? undefined : findCategory(dated.rest, data, type);
  const skip = [...data.accounts.map((a) => words(a.name)), ...(category ? [words(category.name)] : []), ...MONTHS, "efectivo", "fin de semana", "fin de mes", "antes de ayer", "anoche"];
  return {
    type,
    // «pasa 100 dólares de Provincial…» (cuenta en bolívares): el importe no es de esa moneda, no se reinterpreta.
    amount: type === "transfer" && from && currency && from.currency !== currency ? "" : amount,
    date: dated.date,
    accountId: from?.id ?? "",
    toAccountId: to?.id ?? "",
    categoryId: category?.id ?? "",
    description: type === "transfer" ? "" : description(question, skip),
  };
}

const KIND = { expense: "gasto", income: "ingreso", transfer: "transferencia" } as const;

/** Resumen legible del borrador; lo que falta se dice para que se complete en el formulario. */
export function draftLines(d: Draft, data: AppData, fmt: (minor: number, currency: Currency) => string): string[] {
  const account = (id: string) => data.accounts.find((a) => a.id === id);
  const from = account(d.accountId);
  const to = account(d.toAccountId);
  const minor = from && d.amount ? parseMoney(d.amount, from.currency) : null;
  const amount = from && minor ? fmt(minor, from.currency) : d.amount || "falta";
  return [
    `Preparé ${d.type === "transfer" ? "esta transferencia" : `este ${KIND[d.type]}`}. Todavía no se guardó nada: revísalo antes.`,
    `• Importe: ${amount}`,
    ...(d.type === "transfer"
      ? [`• Desde: ${from?.name ?? "falta"}`, `• Hacia: ${to?.name ?? "falta"}`, ...(from && to && from.currency !== to.currency ? [`• Importe recibido en ${to.currency}: falta`] : [])]
      : [`• Cuenta: ${from?.name ?? "falta"}`, `• Categoría: ${data.categories.find((c) => c.id === d.categoryId)?.name ?? "falta"}`]),
    `• Fecha: ${d.date ? formatDate(d.date) : "falta"}`,
    ...(d.description ? [`• Descripción: ${d.description}`] : []),
  ];
}
