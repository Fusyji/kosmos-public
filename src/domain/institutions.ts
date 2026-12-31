/**
 * Bancos y plataformas reconocibles por el nombre de una cuenta. No se guarda nada en la base:
 * el reconocimiento se hace al mostrar, así las cuentas existentes también lo reciben.
 * Para añadir una entidad basta una línea aquí.
 */
export type Institution = {
  id: string;
  /** Nombre canónico que se sugiere al crear la cuenta. */
  name: string;
  /** Variantes con las que la gente escribe el nombre (se comparan sin tildes ni signos). */
  aliases: string[];
  color: string;
  /** Texto del logo cuando no tiene glifo propio. */
  initials: string;
  kind: "bank" | "platform";
};

export const INSTITUTIONS: Institution[] = [
  { id: "bdv", name: "BDV", aliases: ["bdv", "banco de venezuela"], color: "#D2232A", initials: "BDV", kind: "bank" },
  { id: "banesco", name: "Banesco", aliases: ["banesco"], color: "#0A7D3E", initials: "BA", kind: "bank" },
  { id: "mercantil", name: "Mercantil", aliases: ["mercantil", "banco mercantil"], color: "#0057A8", initials: "ME", kind: "bank" },
  { id: "provincial", name: "BBVA Provincial", aliases: ["provincial", "bbva provincial", "bbva"], color: "#072146", initials: "BV", kind: "bank" },
  { id: "bancamiga", name: "Bancamiga", aliases: ["bancamiga"], color: "#00A3A1", initials: "BM", kind: "bank" },
  { id: "bnc", name: "BNC", aliases: ["bnc", "banco nacional de credito"], color: "#E87722", initials: "BNC", kind: "bank" },
  { id: "binance", name: "Binance", aliases: ["binance"], color: "#F0B90B", initials: "B", kind: "platform" },
  { id: "okx", name: "OKX", aliases: ["okx", "okex"], color: "#000000", initials: "OKX", kind: "platform" },
  { id: "bybit", name: "Bybit", aliases: ["bybit"], color: "#F7A600", initials: "BY", kind: "platform" },
  { id: "kucoin", name: "KuCoin", aliases: ["kucoin"], color: "#23AF91", initials: "KC", kind: "platform" },
  { id: "kraken", name: "Kraken", aliases: ["kraken"], color: "#5741D9", initials: "K", kind: "platform" },
  { id: "coinbase", name: "Coinbase", aliases: ["coinbase"], color: "#0052FF", initials: "C", kind: "platform" },
  { id: "paypal", name: "PayPal", aliases: ["paypal"], color: "#003087", initials: "PP", kind: "platform" },
  { id: "zinli", name: "Zinli", aliases: ["zinli"], color: "#6C2BD9", initials: "Z", kind: "platform" },
  { id: "reserve", name: "Reserve", aliases: ["reserve"], color: "#1E3A8A", initials: "R", kind: "platform" },
  { id: "wise", name: "Wise", aliases: ["wise"], color: "#9FE870", initials: "W", kind: "platform" },
  { id: "mercadopago", name: "Mercado Pago", aliases: ["mercado pago", "mercadopago"], color: "#00AEEF", initials: "MP", kind: "platform" },
];

/** minúsculas, sin tildes, solo letras/números separados por un espacio. */
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Entidad real a la que corresponde el nombre («Banesco USD», «Mi Binance»…) o undefined. */
export function detectInstitution(name: string): Institution | undefined {
  const words = ` ${norm(name)} `;
  if (words.trim() === "") return undefined;
  return INSTITUTIONS.find((i) => i.aliases.some((a) => words.includes(` ${norm(a)} `)));
}

export const institutionById = (id: string) => INSTITUTIONS.find((i) => i.id === id);

/** Entidades cuyo nombre empieza como lo escrito; vacío si lo escrito ya es una entidad reconocida. */
export function suggestInstitutions(query: string, limit = 4): Institution[] {
  const q = norm(query);
  if (q.length < 2 || detectInstitution(query)) return [];
  return INSTITUTIONS.filter((i) => i.aliases.some((a) => norm(a).startsWith(q))).slice(0, limit);
}
