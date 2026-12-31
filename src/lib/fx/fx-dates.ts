/**
 * Fechas de vigencia FX. Zona horaria única del BCV: una tasa se vigila
 * por dia habil venezolano, nunca por fecha UTC del servidor.
 */

export const FX_TIME_ZONE = "America/Caracas";

/** Fecha actual (AAAA-MM-DD) en el huso del BCV. */
export function todayCaracas(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: FX_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Suma dias a una fecha AAAA-MM-DD (sin hora: evita sorpresas de zona horaria). */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
