/** Paletas de color elegibles. `default` es el aspecto original y no lleva atributo; el CSS de las demás está en globals.css. */
export const PALETTES = [
  { id: "default", label: "Predeterminada", swatch: ["#421d24", "#d4c7ff"] },
  { id: "azul", label: "Azul", swatch: ["#1b3a6b", "#a9c4f5"] },
  { id: "rojo", label: "Rojo", swatch: ["#8f1d2c", "#f2b6bb"] },
  { id: "verde", label: "Verde", swatch: ["#1f5a3a", "#b4e0c0"] },
  { id: "morado", label: "Morado", swatch: ["#4b2a8a", "#cdb8ff"] },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];
export const PALETTE_KEY = "kosmos:palette";

export const parsePalette = (raw: string | null): PaletteId => PALETTES.find((p) => p.id === raw)?.id ?? "default";
