import { describe, expect, it } from "vitest";
import { inflateSync } from "node:zlib";
import { buildPdf, decodePdfPlaceholders, PDF_MIME, safePdfText, toWinAnsiSafe, type PdfSection } from "@/lib/export/pdf";

const HEADER = "%PDF-";
const decoder = new TextDecoder("latin1");

/** Flujos FlateDecode descomprimidos: el contenido real del PDF. */
function contenido(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes).toString("latin1");
  const textos: string[] = [];
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const chunk = Buffer.from(m[1], "latin1");
    try {
      textos.push(inflateSync(chunk).toString("latin1"));
    } catch {
      textos.push(chunk.toString("latin1"));
    }
  }
  return textos.join("\n");
}

/** Texto realmente visible: decodifica los operadores Tj (hex cuando no es ASCII). */
function visible(bytes: Uint8Array): string {
  const content = contenido(bytes);
  const out: string[] = [];
  const re = /\(((?:[^()\\]|\\.)*)\)\s*Tj|<([0-9A-Fa-f\s]+)>\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    out.push(m[1] !== undefined ? m[1].replace(/\\([()\\])/g, "$1") : Buffer.from(m[2].replace(/\s+/g, ""), "hex").toString("latin1"));
  }
  return out.join("\n");
}

function paginas(bytes: Uint8Array): number {
  return Number(/Página 1 de (\d+)/.exec(visible(bytes))?.[1] ?? "1");
}

const seccion = (rows: string[][], columns = [{ header: "A", width: 1 }, { header: "B", width: 1 }]): PdfSection => ({
  title: "Sección",
  tables: [{ columns, rows }],
});

const larga = (n: number, semilla = "texto") => Array.from({ length: n }, (_, i) => `${semilla}-${i}`).join(" ");

describe("motor PDF (pdf-lib)", () => {
  it("genera un PDF real y descargable", async () => {
    const bytes = await buildPdf({ title: "KOSMOS — Exportación", subtitle: "Sub", headerRight: "2026-10-13", footerLeft: "KOSMOS", sections: [seccion([["a", "b"]])] });
    expect(decoder.decode(bytes).slice(0, 5)).toBe(HEADER);
    expect(decoder.decode(bytes)).toContain("%%EOF");
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(PDF_MIME).toBe("application/pdf");
    expect(visible(bytes)).toContain("Sección");
  });

  it("conserva íntegra una descripción de 500 caracteres (inicio y fin)", async () => {
    const texto = larga(80, "palabra"); // ~640 caracteres
    expect(texto.length).toBeGreaterThan(500);
    const bytes = await buildPdf({ title: "Largo", sections: [seccion([[texto, "1"]])] });
    const visto = visible(bytes);
    expect(visto).toContain("palabra-0");
    expect(visto).toContain("palabra-79");
    expect(decodePdfPlaceholders(visto.replace(/\n/g, " "))).toContain(texto);
  });

  it("conserva íntegra una descripción de más de 2.000 caracteres", async () => {
    const texto = larga(320, "bloque"); // ~2.560 caracteres
    expect(texto.length).toBeGreaterThan(2000);
    const bytes = await buildPdf({ title: "Muy largo", sections: [seccion([[texto, "2"]])] });
    const visto = decodePdfPlaceholders(visible(bytes).replace(/\n/g, " "));
    expect(visto).toContain("bloque-0");
    expect(visto).toContain("bloque-319");
    expect(visto).toContain(texto);
  });

  it("un texto largo atraviesa varias páginas sin perder el final", async () => {
    const texto = larga(900, "linea"); // ~7.200 caracteres: muchas páginas
    const bytes = await buildPdf({ title: "Multipágina", sections: [seccion([[texto, "3"]])] });
    const n = paginas(bytes);
    expect(n).toBeGreaterThan(1);
    const visto = decodePdfPlaceholders(visible(bytes));
    expect(visto).toContain("linea-0");
    expect(visto).toContain("linea-899");
    // Numeración completa en todas las páginas.
    for (let i = 1; i <= n; i++) expect(visto).toContain(`Página ${i} de ${n}`);
  });

  it("conserva los saltos de línea como separación de palabras", async () => {
    const bytes = await buildPdf({ title: "Saltos", sections: [seccion([["primera\nsegunda\ntercera", "4"]])] });
    const visto = visible(bytes);
    expect(visto).toContain("primera");
    expect(visto).toContain("segunda");
    expect(visto).toContain("tercera");
  });

  it("emoji y caracteres no soportados se representan como [U+XXXX] reversible", async () => {
    const texto = "Gasto 🧾 en 東京 con ñ y €";
    const bytes = await buildPdf({ title: "Unicode", sections: [seccion([[texto, "5"]])] });
    const visto = visible(bytes);
    expect(visto).toContain("[U+1F9FE]");
    expect(visto).toContain("[U+6771]");
    expect(visto).toContain("[U+4EAC]");
    expect(visto).toContain("ñ"); // los caracteres WinAnsi se conservan tal cual
    // Reversibilidad: el marcador devuelve el carácter original.
    expect(decodePdfPlaceholders("[U+1F9FE]")).toBe("🧾");
    expect(decodePdfPlaceholders("[U+6771][U+4EAC]")).toBe("東京");
  });

  it("PDF sin registros: portada válida y secciones vacías", async () => {
    const bytes = await buildPdf({ title: "Vacío", sections: [{ title: "Sin datos", tables: [{ columns: [{ header: "X", width: 1 }], rows: [] }], emptyText: "Sin registros." }] });
    expect(decoder.decode(bytes).slice(0, 5)).toBe(HEADER);
    expect(visible(bytes)).toContain("Sin registros.");
  });

  it("documento sin secciones y determinismo", async () => {
    expect(decoder.decode(await buildPdf({ title: "Solo portada", sections: [] })).slice(0, 5)).toBe(HEADER);
    const opts = { title: "Determinista", sections: [seccion([["a", "1"]])] };
    expect(await buildPdf(opts)).toEqual(await buildPdf(opts));
  });

  it("conserva importes exactos y registros completos", async () => {
    const filas = Array.from({ length: 50 }, (_, i) => [`registro-${i}`, String(1_000_000 + i)]);
    const bytes = await buildPdf({ title: "Registros", sections: [seccion(filas)] });
    const visto = visible(bytes);
    for (const marca of ["registro-0", "registro-25", "registro-49", "1000000", "1000049"]) expect(visto).toContain(marca);
  });

  it("safePdfText: higiene de control y saltos sin truncar", () => {
    expect(safePdfText("hola\nmundo\tadia")).toBe("hola mundo adia");
    expect(safePdfText("a\u0000b\u007Fc")).toBe("abc");
    expect(safePdfText("x".repeat(5000))).toHaveLength(5000); // nunca trunca
    expect(safePdfText("")).toBe("");
  });

  it("toWinAnsiSafe: sólo sustituye lo no representable", () => {
    expect(toWinAnsiSafe("abc 123 ñ á é í ó ú € … —")).toBe("abc 123 ñ á é í ó ú € … —");
    expect(toWinAnsiSafe("🧾")).toBe("[U+1F9FE]");
    expect(toWinAnsiSafe("东京")).toBe("[U+4E1C][U+4EAC]");
    expect(toWinAnsiSafe("a\u0001b")).toBe("a[U+0001]b"); // control ⇒ marcador, reversible
  });
});

describe("EXPORT E03 — maquetación del PDF", () => {
  it("portada con banda de marca, resumen legible y notas", async () => {
    const bytes = await buildPdf({
      title: "Exportación de datos financieros",
      brand: "KOSMOS",
      subtitle: "Datos propios del usuario · 2026-10-13 22:00 UTC",
      headerRight: "2026-10-13",
      footerLeft: "KOSMOS",
      summary: [
        { label: "Cuentas", value: "2" },
        { label: "Movimientos", value: "5" },
        { label: "Moneda principal", value: "USD" },
      ],
      notes: ["Primera nota.", "Segunda nota."],
      sections: [{ title: "Cuentas", tables: [{ columns: [{ header: "Nombre", width: 20 }], rows: [["Banco"]] }] }],
    });
    const texto = visible(bytes);
    expect(texto).toContain("KOSMOS"); // marca en la banda
    expect(texto).toContain("2026-10-13"); // fecha en la cabecera
    expect(texto).toContain("Resumen");
    expect(texto).toContain("Cuentas");
    expect(texto).toContain("Movimientos");
    expect(texto).toContain("Moneda principal");
    expect(texto).toContain("Primera nota.");
    expect(texto).toContain("Banco"); // la tabla sigue presente
  });

  it("secciones vacías no desperdician páginas", async () => {
    const bytes = await buildPdf({
      title: "Vacío",
      brand: "KOSMOS",
      sections: [
        { title: "Sin datos 1", tables: [{ columns: [{ header: "A", width: 1 }], rows: [] }], emptyText: "Sin registros." },
        { title: "Sin datos 2", tables: [{ columns: [{ header: "B", width: 1 }], rows: [] }], emptyText: "Sin registros." },
      ],
    });
    expect(paginas(bytes)).toBe(1);
    expect(visible(bytes)).toContain("Sin registros.");
  });

  it("las cabeceras largas se envuelven en lugar de truncarse", async () => {
    const bytes = await buildPdf({
      title: "Cabeceras",
      sections: [
        { title: "Anexo", tables: [{ columns: [{ header: "Importe (menor)", width: 8 }, { header: "Cuenta (ID)", width: 8 }], rows: [["150000", "uuid-largo"]] }] },
      ],
    });
    const texto = visible(bytes);
    expect(texto).toContain("Importe");
    expect(texto).toContain("(menor)");
    expect(texto).toContain("Cuenta");
    expect(texto).toContain("(ID)");
    expect(texto).not.toContain("…"); // ninguna etiqueta cortada
  });
});
