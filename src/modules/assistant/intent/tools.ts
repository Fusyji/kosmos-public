// Consultas que puede elegir el clasificador local y banco de frases con su respuesta esperada.
// `CASES` mide el acierto: «dev» sirvió para ajustar ejemplos y «test» se reservó para medir una sola vez.
// Los ejemplos de train-examples.ts NO deben repetir frases de CASES (lo comprueba tests/intent.test.ts).

export const TOOLS = ["saldos", "gasto_periodo", "gasto_por_categoria", "presupuestos", "ultimos_movimientos", "inversiones", "ayuda", "ninguna"] as const;
export type Tool = (typeof TOOLS)[number];

// Modelo de embeddings y prefijo con los que se calculan train-vectors.json y las preguntas (si cambian, regenerar: scripts/build-train-vectors.mjs).
export const EMBED_MODEL = "Xenova/multilingual-e5-small";
export const EMBED_PREFIX = "query: "; // e5 pide el prefijo también en tareas simétricas

export type Case = { q: string; want: Tool; split: "dev" | "test" };
const dev = (want: Tool, ...qs: string[]): Case[] => qs.map((q) => ({ q, want, split: "dev" }));
const test = (want: Tool, ...qs: string[]): Case[] => qs.map((q) => ({ q, want, split: "test" }));

// «dev» sirve para ajustar los ejemplos; «test» se reserva para medir una vez el clasificador ya elegido.
export const CASES: Case[] = [
  ...dev("saldos", "¿Cuánta plata me queda?", "¿Cuánto dinero tengo en total?", "¿Cuál es mi saldo en dólares?", "¿Cuántos bolívares tengo?", "¿Cuál es mi patrimonio?", "¿Cuánto tengo en efectivo?"),
  ...test("saldos", "Dime cuánto tengo ahorrado", "¿Cuánto me queda en el banco?", "¿Cuánta plata tengo en USDT?", "Saldo total por favor"),
  ...dev("gasto_periodo", "¿Cuánto he gastado este mes?", "¿Cuánto gasté el mes pasado?", "¿Cuánto me he gastado en los últimos tres meses?", "¿Cuánto llevo gastado en lo que va de año?", "¿Cuánto gasté en el semestre?"),
  ...test("gasto_periodo", "¿Cuánta plata he gastado en los últimos seis meses?", "Gastos totales de octubre", "¿Cuánto salió de mi bolsillo este mes?", "¿Qué tanto he gastado?"),
  ...dev("gasto_por_categoria", "¿En qué se me va la plata?", "¿En qué categoría gasto más?", "¿Dónde estoy gastando más?", "¿Cuál es mi mayor gasto?", "Desglose de gastos por categoría"),
  ...test("gasto_por_categoria", "¿A qué le dedico más dinero?", "¿Qué es lo que más pago?", "Muéstrame mis gastos por rubro", "¿Qué categoría me consume más?"),
  ...dev("presupuestos", "¿Voy bien con lo presupuestado?", "¿Me pasé del límite de comida?", "¿Cómo van mis presupuestos?", "¿Cuánto me queda del presupuesto de transporte?", "¿Estoy excedido en algún presupuesto?"),
  ...test("presupuestos", "¿Me estoy pasando de lo que planifiqué gastar?", "¿Cuánto falta para llegar al tope de mi presupuesto?", "Estado de mis límites mensuales", "¿Respeté mi presupuesto este mes?"),
  ...dev("ultimos_movimientos", "Quiero ver lo último que pagué", "Muéstrame mis últimas transacciones", "¿Qué compras hice recientemente?", "Últimos movimientos", "Lo último que anoté"),
  ...test("ultimos_movimientos", "¿Qué cobros me han hecho últimamente?", "Enséñame el historial reciente", "¿Cuál fue mi último ingreso?", "Dime las últimas operaciones"),
  ...dev("inversiones", "¿Cómo va mi portafolio?", "¿Cuánto tengo invertido?", "¿Cuánto he ganado con mis inversiones?", "¿Cómo van mis acciones?"),
  ...test("inversiones", "¿Cuánto vale hoy mi inversión en bitcoin?", "Resumen de mis inversiones", "¿Estoy ganando o perdiendo con lo que invertí?"),
  ...dev("ayuda", "¿Cómo anoto una transferencia?", "¿Cómo creo una cuenta nueva?", "¿Dónde configuro los presupuestos?", "¿Cómo oculto los importes?"),
  ...test("ayuda", "¿Cómo corrijo un saldo que no cuadra?", "¿Cómo registro un ingreso?", "¿Cómo creo un presupuesto?"),
  ...dev("ninguna", "¿Qué diferencia hay entre ahorrar e invertir?", "¿Qué es un presupuesto y para qué sirve?", "Dame un consejo para gastar menos", "¿Qué hora es?", "Cuéntame un chiste", "¿Quién ganó el partido de ayer?", "Hola", "¿Cuál es la capital de Francia?", "Escribe un poema"),
  ...test("ninguna", "¿Qué tiempo hará mañana?", "Gracias", "Tradúceme esto al inglés", "Recomiéndame una película", "¿Cómo se hace una arepa?"),
];
