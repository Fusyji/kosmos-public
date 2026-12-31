export const STALE_AFTER_DAYS = 7;

export type FxStatus = "vigente" | "futura" | "desactualizada" | "ausente";

/** NUMERIC de PostgREST puede llegar como numero o texto: normalizar sin float. */
export function normalizeRateText(v: unknown): string | null {
  const t = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim().replace(",", ".") : "";
  if (!/^\d+(\.\d{1,12})?$/.test(t)) return null;
  if (Number(t) <= 0) return null;
  return t;
}

function toDay(s: string): number {
  return Date.parse(`${s}T00:00:00Z`);
}

export type FxLatestResponse = {
  status: FxStatus;
  rate: string | null;
  effectiveDate: string | null;
  publishedAt: string | null;
  source: string | null;
  verificationMethod: string | null;
  next: { rate: string; effectiveDate: string } | null;
};

export function pickFxStatus(
  rows: { rate: string; effectiveDate: string; publishedAt: string | null; source: string; verificationMethod: string }[],
  at: string,
  today: string
): FxLatestResponse {
  const empty: FxLatestResponse = { status: "ausente", rate: null, effectiveDate: null, publishedAt: null, source: null, verificationMethod: null, next: null };
  if (rows.length === 0) return empty;
  const past = rows.filter((r) => r.effectiveDate <= at);
  const future = rows.filter((r) => r.effectiveDate > at).sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : 1));
  const next = future.length > 0 ? { rate: future[0].rate, effectiveDate: future[0].effectiveDate } : null;
  if (past.length === 0) {
    if (!next) return empty;
    const f = future[0];
    return { status: "futura", rate: f.rate, effectiveDate: f.effectiveDate, publishedAt: f.publishedAt, source: f.source, verificationMethod: f.verificationMethod, next: null };
  }
  const vigente = past.sort((a, b) => (a.effectiveDate < b.effectiveDate ? 1 : -1))[0];
  const stale = toDay(today) - toDay(vigente.effectiveDate) > STALE_AFTER_DAYS * 86_400_000;
  return {
    status: stale ? "desactualizada" : "vigente",
    rate: vigente.rate,
    effectiveDate: vigente.effectiveDate,
    publishedAt: vigente.publishedAt,
    source: vigente.source,
    verificationMethod: vigente.verificationMethod,
    next,
  };
}
