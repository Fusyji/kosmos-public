/**
 * Hace que el botón «atrás» (el del teléfono incluido) cierre la ventana flotante abierta
 * en vez de salir de la pantalla. Cada capa abierta añade una entrada al historial; «atrás»
 * descarta la capa de más arriba y, si la capa se cierra de otra forma (botón, guardar),
 * se retira su entrada. Un único listener `popstate` sirve para todas las capas.
 */
type Layer = { id: number; dismiss: () => void; leaving?: boolean };

const layers: Layer[] = [];
let installed = false;
let nextId = 1;
/** `popstate` provocados por nosotros al retirar una entrada: no son un «atrás» del usuario. */
let ignore = 0;
/** Espera antes de retirar la entrada: da tiempo a que lo que cierra la ventana (abrir otra, navegar) cambie el historial. */
const SETTLE_MS = 120;

/** Un enlace a otra pantalla: la entrada de las capas abiertas NO se retira al cerrarlas. La navegación puede tardar mucho
 *  más que `SETTLE_MS` (red lenta) y un `history.back()` antes de su `pushState` la cancelaba. */
function onClick(event: MouseEvent) {
  const a = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin || a.pathname + a.search === location.pathname + location.search) return;
  for (const layer of layers) layer.leaving = true;
}

function onPop() {
  if (ignore > 0) ignore--;
  else layers.pop()?.dismiss();
  // Una entrada nuestra cuya capa ya no existe (quedó huérfana al navegar) no es una pantalla: se salta.
  const id = window.history.state?.kosmosLayer;
  if (id != null && !layers.some((l) => l.id === id)) {
    ignore++;
    window.history.back();
  }
}

/** Registra una capa abierta; devuelve la función que la retira. `dismiss` cierra la capa. */
export function openBackLayer(dismiss: () => void): () => void {
  if (!installed) {
    window.addEventListener("popstate", onPop);
    // En captura: antes de que el `onClick` del enlace cierre la ventana.
    document.addEventListener("click", onClick, true);
    installed = true;
  }
  const layer: Layer = { id: nextId++, dismiss };
  layers.push(layer);
  // Sin URL: Next.js conserva su estado interno del historial en pushState (ver guía de SPA).
  window.history.pushState({ kosmosLayer: layer.id }, "");
  return () => {
    const i = layers.indexOf(layer);
    if (i === -1) return; // ya la descartó «atrás»
    layers.splice(i, 1);
    if (layer.leaving) return; // la entrada queda huérfana bajo la pantalla nueva y la salta `onPop`
    window.setTimeout(() => {
      // Solo se retira si la entrada actual sigue siendo la de esta capa: si ya se navegó o se abrió otra
      // ventana, deshacerla nos sacaría de la pantalla nueva (la entrada huérfana la salta `onPop`).
      if (window.history.state?.kosmosLayer !== layer.id) return;
      ignore++;
      window.history.back();
    }, SETTLE_MS);
  };
}
