import { describe, expect, it } from "vitest";
import { buildXlsx, escapeXml, readZipEntry, safeSheetName, safeText, type Sheet } from "@/lib/export/xlsx";

/** Parser ZIP mínimo para verificar de verdad el archivo generado. */
function leerZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // EOCD al final (puede tener comentario de 0 bytes aquí).
  const eocd = bytes.length - 22;
  expect(view.getUint32(eocd, true)).toBe(0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const entradas = new Map<string, Uint8Array>();
  let cursor = centralOffset;
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    // Cabecera local: 30 bytes + nombre + datos.
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataLen = view.getUint32(cursor + 20, true);
    entradas.set(name, bytes.subarray(dataStart, dataStart + dataLen));
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return { count, entradas, eocdValido: view.getUint32(bytes.length - 22, true) === 0x06054b50 };
}

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    let c = crc ^ bytes[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = c >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const SHEET_DEMO: Sheet = {
  name: "Prueba",
  columns: [{ header: "Texto", width: 20 }, { header: "Número", width: 12 }],
  rows: [
    ["hola", 100],
    ['=SUM(A1)+"x"', 1234],
  ],
};

describe("generador XLSX", () => {
  const bytes = buildXlsx([SHEET_DEMO]);
  const zip = leerZip(bytes);

  it("produce un ZIP válido con todas las partes del libro", () => {
    expect(zip.eocdValido).toBe(true);
    expect(zip.count).toBe(6); // content types, rels, workbook, rels workbook, styles, 1 hoja
    for (const parte of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"]) {
      expect(zip.entradas.has(parte), parte).toBe(true);
    }
  });

  it("los CRC-32 de cada entrada son correctos (ZIP íntegro)", () => {
    for (const [name, data] of zip.entradas) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const eocd = bytes.length - 22;
      let cursor = view.getUint32(eocd + 16, true);
      while (view.getUint32(cursor, true) === 0x02014b50) {
        const nameLen = view.getUint16(cursor + 28, true);
        const entryName = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
        if (entryName === name) {
          expect(view.getUint32(cursor + 16, true), name).toBe(crc32(data));
          break;
        }
        cursor += 46 + nameLen + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
      }
    }
  });

  it("la hoja referencia el nombre y contiene cabecera y celdas", () => {
    const xml = readZipEntry(bytes, "xl/worksheets/sheet1.xml")!;
    expect(xml).toContain("<cols>");
    expect(xml).toContain("Texto");
    expect(xml).toContain("Número");
    expect(xml).toContain('r="A2"');
    expect(xml).toContain('r="B2"');
    // Número: valor entero exacto, sin notación científica (puede llevar estilo de banda).
    expect(xml).toMatch(/<c r="B2"[^>]*><v>100<\/v><\/c>/);
    expect(xml).toMatch(/<c r="B3"[^>]*><v>1234<\/v><\/c>/);
  });

  it("el texto se escribe como inlineStr y nunca como fórmula", () => {
    const xml = readZipEntry(bytes, "xl/worksheets/sheet1.xml")!;
    // El valor con '=' queda saneado y como texto: no puede evaluarse.
    expect(xml).toContain("t=\"inlineStr\"");
    expect(xml).not.toContain("<f>");
    expect(xml).toContain("&apos;=SUM(A1)"); // apóstrofo escapado: texto, no fórmula
  });

  it("escapa caracteres XML peligrosos", () => {
    expect(escapeXml('<a href="x">&\'</a>')).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;");
  });

  it("sanea nombres de hoja inválidos", () => {
    expect(safeSheetName("Hoja[1]:*/?\\")).toBe("Hoja 1");
    expect(safeSheetName("x".repeat(50))).toHaveLength(31);
    expect(safeSheetName("")).toBe("Hoja");
  });

  it("sanea texto con posible inyección de fórmula", () => {
    expect(safeText("=1+1")).toBe("'=1+1");
    expect(safeText("+cmd")).toBe("'+cmd");
    expect(safeText("-2")).toBe("'-2");
    expect(safeText("@sum")).toBe("'@sum");
    expect(safeText("\tpos")).toBe("'\tpos");
    expect(safeText("normal")).toBe("normal");
  });

  it("genera varias hojas con sus relaciones y nombres saneados", () => {
    const multi = buildXlsx([
      { name: "Resumen", columns: [{ header: "Campo" }, { header: "Valor" }], rows: [["a", "b"]] },
      { name: "Cuentas[1]", columns: [{ header: "ID" }], rows: [["uuid"]] },
    ]);
    const zipMulti = leerZip(multi);
    expect(zipMulti.entradas.has("xl/worksheets/sheet1.xml")).toBe(true);
    expect(zipMulti.entradas.has("xl/worksheets/sheet2.xml")).toBe(true);
    const wb = readZipEntry(multi, "xl/workbook.xml")!;
    expect(wb).toContain("Resumen");
    expect(wb).toContain("Cuentas 1"); // nombre saneado
    const rels = readZipEntry(multi, "xl/_rels/workbook.xml.rels")!;
    expect(rels).toContain("worksheets/sheet1.xml");
    expect(rels).toContain("worksheets/sheet2.xml");
    const ct = readZipEntry(multi, "[Content_Types].xml")!;
    expect(ct).toContain("/xl/worksheets/sheet1.xml");
    expect(ct).toContain("/xl/worksheets/sheet2.xml");
  });

  it("es determinista: el mismo contenido produce los mismos bytes", () => {
    expect(Array.from(buildXlsx([SHEET_DEMO]))).toEqual(Array.from(buildXlsx([SHEET_DEMO])));
  });

  it("los importes enteros grandes se mantienen exactos", () => {
    const big = buildXlsx([{ name: "N", columns: [{ header: "Importe" }], rows: [[999_999_999_999]] }]);
    const xml = new TextDecoder().decode(leerZip(big).entradas.get("xl/worksheets/sheet1.xml")!);
    expect(xml).toContain("<v>999999999999</v>");
  });
});

describe("EXPORT E03 — presentación del Excel", () => {
  const hojaConDatos = {
    name: "Movimientos",
    columns: [
      { header: "ID", width: 20, format: "id" as const },
      { header: "Fecha", width: 12, format: "date" as const },
      { header: "Importe (menor)", width: 16, format: "number" as const },
    ],
    rows: [
      ["uuid-1", "2026-10-01", 150000],
      ["uuid-2", "2026-10-02", 2500],
    ],
    filter: true,
  };
  const bytes = buildXlsx([hojaConDatos]);
  const xml = readZipEntry(bytes, "xl/worksheets/sheet1.xml")!;

  it("inmoviliza la cabecera (pane congelado en A2)", () => {
    expect(xml).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
  });

  it("añade filtro automático sobre el rango con registros", () => {
    expect(xml).toContain('<autoFilter ref="A1:C3"/>');
  });

  it("no añade filtro en hojas sin registros", () => {
    const vacia = buildXlsx([{ name: "Vacia", columns: [{ header: "A" }], rows: [], filter: true }]);
    expect(readZipEntry(vacia, "xl/worksheets/sheet1.xml")!).not.toContain("autoFilter");
  });

  it("aplica estilos distintos por formato: id en gris, número alineado, fecha centrada", () => {
    // s=3 id · s=5 número · s=9 fecha · s=2 banda · s=1 cabecera
    expect(xml).toContain('s="3"'); // UUID discreto
    expect(xml).toMatch(/<c r="C2" s="5"[^>]*><v>150000<\/v>/); // número con formato #,##0
    expect(xml).toMatch(/<c r="B2" s="9"[^>]*>/); // fecha centrada
    expect(xml).toMatch(/<c r="A3" s="4"[^>]*>/); // banda + id
  });

  it("los estilos declaran la paleta KOSMOS y el formato de miles", () => {
    const styles = readZipEntry(bytes, "xl/styles.xml")!;
    expect(styles).toContain('formatCode="#,##0"');
    expect(styles).toContain("FF1F2937"); // cabecera oscura
    expect(styles).toContain("FFF3F4F6"); // banda suave
    expect(styles).toContain("FF6B7280"); // identificadores en gris
  });
});
