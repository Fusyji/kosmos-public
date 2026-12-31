export function recoveryCodesText(codes: string[], email: string, generatedAt = new Date()): string {
  return [
    "KOSMOS - Códigos de recuperación", "", `Cuenta: ${email}`,
    `Generado: ${generatedAt.toLocaleString("es-VE", { timeZone: "America/Caracas" })} (Caracas)`, "",
    ...codes.map((code, index) => `${String(index + 1).padStart(2, "0")}. ${code}`), "",
    "Cada código se puede usar una sola vez para acceder o desactivar MFA.",
    "Una nueva configuración de MFA invalida estos códigos.",
    "Guarda este archivo en un lugar privado, preferiblemente fuera de este dispositivo.", "",
  ].join("\n");
}

export async function recoveryCodesPdf(codes: string[], email: string, generatedAt = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  if (codes.length !== 10) throw new Error("Se requieren los diez códigos de recuperación para generar el PDF.");
  const [{ PDFDocument, StandardFonts, rgb, degrees }, { safePdfText, wrapText }] = await Promise.all([import("pdf-lib"), import("./pdf")]);
  const doc = await PDFDocument.create();
  doc.setTitle("Kosmos - Códigos de recuperación");
  doc.setCreator("Kosmos");
  doc.setCreationDate(generatedAt);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const page = doc.addPage([595.28, 841.89]);
  const burgundy = rgb(0.259, 0.114, 0.141);
  const ink = rgb(0.15, 0.14, 0.14);
  const muted = rgb(0.42, 0.40, 0.40);
  const white = rgb(1, 1, 1);
  page.drawRectangle({ x: 0, y: 0, width: 595.28, height: 841.89, color: rgb(0.949, 0.941, 0.922) });
  page.drawRectangle({ x: 0, y: 710, width: 595.28, height: 132, color: burgundy });
  page.drawEllipse({ x: 58, y: 789, xScale: 13, yScale: 7, rotate: degrees(30), borderColor: white, borderWidth: 2 });
  page.drawCircle({ x: 58, y: 789, size: 4, color: white });
  page.drawText("KOSMOS", { x: 84, y: 782, size: 20, font: bold, color: white });
  page.drawText("SEGURIDAD DE TU CUENTA", { x: 42, y: 752, size: 8, font: regular, color: white });
  page.drawText("Códigos de recuperación", { x: 42, y: 726, size: 23, font: bold, color: white });

  page.drawText("CUENTA", { x: 42, y: 679, size: 8, font: bold, color: muted });
  const accountLines = wrapText(safePdfText(email), regular, 10, 511);
  let y = 660;
  for (const line of accountLines) {
    page.drawText(line, { x: 42, y, size: 10, font: regular, color: ink });
    y -= 14;
  }
  page.drawText(safePdfText(`Generado: ${generatedAt.toLocaleString("es-VE", { timeZone: "America/Caracas" })} (Caracas)`), { x: 42, y: y - 8, size: 9, font: regular, color: muted });
  y -= 45;
  page.drawText("Diez accesos de emergencia. Un solo uso por código.", { x: 42, y, size: 11, font: bold, color: ink });
  y -= 24;
  codes.forEach((code, index) => {
    const x = 42 + (index % 2) * 263;
    const bottom = y - Math.floor(index / 2) * 60 - 48;
    page.drawRectangle({ x, y: bottom, width: 248, height: 48, color: white, borderColor: rgb(0.85, 0.83, 0.82), borderWidth: 0.6 });
    page.drawText(String(index + 1).padStart(2, "0"), { x: x + 12, y: bottom + 19, size: 8, font: bold, color: muted });
    page.drawText(code, { x: x + 35, y: bottom + 18, size: 11.4, font: mono, color: ink });
  });
  const noteY = y - Math.ceil(codes.length / 2) * 60 - 106;
  page.drawRectangle({ x: 42, y: noteY, width: 511, height: 100, color: rgb(0.90, 0.87, 0.94) });
  page.drawText("Guárdalos en un lugar seguro", { x: 56, y: noteY + 76, size: 12, font: bold, color: burgundy });
  [
    "Cada código permite acceder o desactivar MFA si pierdes el autenticador.",
    "Marca o elimina cada código después de utilizarlo.",
    "Una nueva configuración de MFA invalida los códigos anteriores.",
    "Conserva una copia privada, preferiblemente fuera de este dispositivo.",
  ].forEach((line, index) => page.drawText(line, { x: 56, y: noteY + 56 - index * 13, size: 9, font: regular, color: ink }));
  page.drawLine({ start: { x: 42, y: 69 }, end: { x: 553, y: 69 }, color: rgb(0.8, 0.78, 0.77), thickness: 0.6 });
  page.drawText("Documento privado · Kosmos", { x: 42, y: 50, size: 8, font: regular, color: muted });
  page.drawText("1 / 1", { x: 532, y: 50, size: 8, font: regular, color: muted });
  return (await doc.save()) as Uint8Array<ArrayBuffer>;
}
