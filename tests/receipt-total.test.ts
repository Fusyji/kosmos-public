import { describe, expect, it } from "vitest";
import { receiptTotal } from "@/modules/transactions/receipt-total";

describe("total de factura", () => {
  it("reconoce un total explícito con separadores habituales", () => {
    expect(receiptTotal("Subtotal 900,00\nTOTAL Bs 1.234,56")).toBe("1234.56");
    expect(receiptTotal("TOTAL $ 1,234.56")).toBe("1234.56");
  });
  it("no elige entre importes distintos ni confunde subtotal con total", () => {
    expect(receiptTotal("SUB TOTAL 23,00")).toBeNull();
    expect(receiptTotal("TOTAL 23,00\nTOTAL USD 3,50")).toBeNull();
  });
});
