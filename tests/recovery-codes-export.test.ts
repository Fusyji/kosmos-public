import { expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { recoveryCodesPdf, recoveryCodesText } from "@/lib/export/recovery-codes";

const codes = Array.from({ length: 10 }, (_, index) => `${String(index).padStart(6, "0")}-abcdef-123456-fedcba`);
const date = new Date("2026-10-27T12:00:00Z");

it("el TXT conserva los diez códigos completos, en orden y asociados a la cuenta", () => {
  const text = recoveryCodesText(codes, "usuario@example.com", date);
  expect(text).toContain("Cuenta: usuario@example.com");
  expect(text).toContain("27/10/2026");
  expect(text.match(/[a-f0-9]{6}(?:-[a-f0-9]{6}){3}/g)).toEqual(codes);
  expect(text).toContain("una sola vez");
  expect(text).toContain("invalida estos códigos");
});

it("crea un PDF A4 de una página con metadatos de Kosmos", async () => {
  const bytes = await recoveryCodesPdf(codes, "usuario+niño@example.com", date);
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBe(1);
  expect(doc.getTitle()).toBe("Kosmos - Códigos de recuperación");
  expect(doc.getCreationDate()).toEqual(date);
  expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28);
});

it("rechaza un PDF que no contenga el conjunto completo de códigos", async () => {
  await expect(recoveryCodesPdf(codes.slice(0, 9), "usuario@example.com", date)).rejects.toThrow("diez códigos");
});
