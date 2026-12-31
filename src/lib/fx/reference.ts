import { parseRateText } from "@/modules/fx/fx-money";

export type FxReferenceResponse = {
  status: "disponible" | "ausente";
  at: string;
  id: string | null;
  rate: string | null;
  effectiveDate: string | null;
  publishedAt: string | null;
  source: string | null;
  verificationMethod: string | null;
  /** true si la referencia pertenece a una fecha ANTERIOR a la de la operación. */
  stale: boolean;
  /** false si la tasa excede los 8 decimales significativos del motor (no se redondea). */
  compatible: boolean;
};

/** Fila de fx_rates ya normalizada -> respuesta (pura, unitariamente testeable). */
export function buildReference(
  row: { id: string; rate: string; effectiveDate: string; publishedAt: string | null; source: string | null; verificationMethod: string | null } | null,
  at: string
): FxReferenceResponse {
  const empty: FxReferenceResponse = {
    status: "ausente",
    at,
    id: null,
    rate: null,
    effectiveDate: null,
    publishedAt: null,
    source: null,
    verificationMethod: null,
    stale: false,
    compatible: false,
  };
  if (!row) return empty;
  return {
    status: "disponible",
    at,
    id: row.id,
    rate: row.rate,
    effectiveDate: row.effectiveDate,
    publishedAt: row.publishedAt,
    source: row.source,
    verificationMethod: row.verificationMethod,
    stale: row.effectiveDate < at,
    compatible: parseRateText(row.rate) !== null,
  };
}
