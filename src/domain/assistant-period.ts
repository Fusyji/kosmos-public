// Período que pide una pregunta del asistente. Recibe el texto ya normalizado (minúsculas, sin acentos ni signos).
// `null` = menciona un período que no sabemos calcular: se avisa en vez de responder con las cifras de otro.
import { addMonths, formatDate, isValidISODate, monthEnd, monthLong, monthOf } from "./dates";
import { PERIODS, periodRange, type PeriodKey } from "./periods";

export type AskedPeriod = {
  from: string; // fecha ISO, ambas incluidas (`to` puede ser «-31»: comparación de texto)
  to: string;
  label: string;
  explicit: boolean; // la pregunta nombró un período
  month?: string; // el período es exactamente ese mes
};

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MONTH = `(${MONTHS.join("|")}|setiembre)`;
const NUMBERS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, treinta: 30 };
const N = `(\\d{1,3}|${Object.keys(NUMBERS).join("|")})`;

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const pad = (n: number | string) => String(n).padStart(2, "0");
const monthIndex = (name: string) => (name === "setiembre" ? 9 : MONTHS.indexOf(name) + 1);

export function askedPeriod(question: string, today: string): AskedPeriod | null {
  const q = question.replace(/\bbuen(os)? dias?\b/g, " ");
  const cur = monthOf(today);
  const year = Number(today.slice(0, 4));
  const monthly = (m: string, label = monthLong(m), explicit = true): AskedPeriod => ({ from: `${m}-01`, to: monthEnd(m), label, explicit, month: m });
  const days = (from: string, to: string, label: string): AskedPeriod => ({ from, to, label, explicit: true });
  const preset = (key: PeriodKey): AskedPeriod => {
    const { from, to } = periodRange(key, today);
    const label = PERIODS.find((p) => p.key === key)!.label.toLowerCase();
    return from === to ? monthly(from, label) : { from: `${from}-01`, to: monthEnd(to), label, explicit: true };
  };

  // Formas que no calculamos (rangos, comparaciones, futuro, días de la semana…).
  if (/\b(desde|hasta|entre|hace|antes|despues|proxim[oa]|que viene|antepasad[oa]|anteanoche|quincena|finde?|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(q)) return null;
  if (/\b(trimestre|semestre) (pasado|anterior)\b/.test(q)) return null;
  const named = q.match(new RegExp(`\\b${MONTH}\\b`, "g")) ?? [];
  if (named.length > 1) return null;

  const last = q.match(new RegExp(`\\b${N} (dias|semanas|meses)\\b`));
  if (last) {
    const n = NUMBERS[last[1]] ?? Number(last[1]);
    if (!n || !/\b(ultim[oa]s|pasad[oa]s)\b/.test(q)) return null;
    if (last[2] === "meses") return n <= 120 ? { from: `${addMonths(cur, 1 - n)}-01`, to: monthEnd(cur), label: `últimos ${n} meses`, explicit: true } : null;
    const span = last[2] === "semanas" ? n * 7 : n;
    return days(addDays(today, 1 - span), today, `últimos ${n} ${last[2] === "dias" ? "días" : "semanas"}`);
  }

  if (named.length) {
    const m = monthIndex(named[0]!);
    const y = q.match(new RegExp(`\\b${MONTH} (?:de |del )?(20\\d\\d)\\b`))?.[2];
    const day = q.match(new RegExp(`\\b(\\d{1,2}) de ${MONTH}\\b`))?.[1];
    // Sin año: la última vez que ocurrió, nunca una fecha futura.
    const future = `${year}-${pad(m)}${day ? `-${pad(day)}` : ""}` > (day ? today : cur);
    const when = /\bano (pasado|anterior)\b/.test(q) ? year - 1 : y ? Number(y) : future ? year - 1 : year;
    if (!day) return monthly(`${when}-${pad(m)}`);
    const date = `${when}-${pad(m)}-${pad(day)}`;
    return isValidISODate(date) ? days(date, date, formatDate(date)) : null;
  }

  if (/\bel (dia )?\d{1,2}\b/.test(q)) return null;
  if (/\b(anteayer|antier)\b/.test(q)) return days(addDays(today, -2), addDays(today, -2), "anteayer");
  if (/\bayer\b/.test(q)) return days(addDays(today, -1), addDays(today, -1), "ayer");
  if (/\bhoy\b/.test(q)) return days(today, today, "hoy");

  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  if (/\bsemana (pasada|anterior)\b/.test(q)) return days(addDays(monday, -7), addDays(monday, -1), "semana pasada");
  if (/\besta semana\b/.test(q)) return days(monday, today, "esta semana");
  if (/\bultima semana\b/.test(q)) return days(addDays(today, -6), today, "últimos 7 días");

  if (/\bmes (pasado|anterior)\b/.test(q)) return preset("last-month");
  if (/\bultimo mes\b/.test(q)) return days(addDays(today, -29), today, "últimos 30 días");
  if (/\btrimestre\b/.test(q)) return preset("3m");
  if (/\bsemestre\b/.test(q)) return preset("6m");
  if (/\bultimo ano\b/.test(q)) return preset("12m");

  const yearly = (y: number): AskedPeriod => ({ from: `${y}-01-01`, to: `${y}-12-31`, label: `año ${y}`, explicit: true });
  if (/\bano (pasado|anterior)\b/.test(q)) return yearly(year - 1);
  const numbered = q.match(/\b(?:en|de|del|ano) (20\d\d)\b/)?.[1];
  if (numbered) return yearly(Number(numbered));
  if (/\bano\b/.test(q)) return preset("year");

  if (/\b(dias?|semanas?|meses|fecha)\b/.test(q)) return null;
  return monthly(cur, monthLong(cur), /\beste mes\b/.test(q));
}
