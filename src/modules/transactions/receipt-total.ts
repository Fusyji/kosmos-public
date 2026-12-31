// Solo propone un total explícito; los subtotales y valores ambiguos requieren revisión manual.
export function receiptTotal(text: string): string | null {
  const candidates = text.split(/\r?\n/).flatMap((line) => {
    if (!/\btotal\b/i.test(line) || /\b(?:sub\s*total|subtotal)\b/i.test(line)) return [];
    const amounts = line.match(/\b\d{1,3}(?:[.,]\d{3})*[.,]\d{2}\b|\b\d+[.,]\d{2}\b/g) ?? [];
    return amounts.map((amount) => amount.replace(/[.,](?=\d{3}(?:[.,]|$))/g, "").replace(",", "."));
  });
  const unique = [...new Set(candidates)];
  return unique.length === 1 ? unique[0] : null;
}
