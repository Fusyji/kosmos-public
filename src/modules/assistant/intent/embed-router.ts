// Clasificador de herramienta por embeddings: compara la pregunta con ejemplos etiquetados.
// Módulo puro (sin React ni transformers.js) para poder probarlo sin navegador.
import type { Tool } from "./tools";
import { EXAMPLES } from "./train-examples";

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

export type Hit = { label: Tool; sim: number; q: string };
export type Result = { label: Tool; sim: number; top: Hit[] };

/** Coincidencia casi exacta con un ejemplo: se fía de él solo, sin dejar que vecinos de otra etiqueta le ganen el voto. */
export const NEAR_EXACT = 0.97;

// kNN con los k vecinos más parecidos (vectores normalizados: producto escalar = coseno), ponderado por similitud.
export function classify(trainVecs: ArrayLike<number>[], v: ArrayLike<number>, k = 3): Result {
  const top = trainVecs
    .map((t, i): Hit => ({ label: EXAMPLES[i].label, sim: dot(t, v), q: EXAMPLES[i].q }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, k);
  if (top[0].sim >= NEAR_EXACT) return { label: top[0].label, sim: top[0].sim, top };
  const w = new Map<Tool, number>();
  for (const h of top) w.set(h.label, (w.get(h.label) ?? 0) + h.sim);
  const [label] = [...w.entries()].sort((a, b) => b[1] - a[1])[0];
  return { label, sim: top[0].sim, top };
}
