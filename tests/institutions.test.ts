import { describe, expect, it } from "vitest";
import { detectInstitution, suggestInstitutions } from "@/domain/institutions";

describe("instituciones", () => {
  it("reconoce los bancos y plataformas del usuario por el nombre de la cuenta", () => {
    expect(detectInstitution("BDV")?.id).toBe("bdv");
    expect(detectInstitution("Banco de Venezuela")?.id).toBe("bdv");
    expect(detectInstitution("Banesco USD")?.id).toBe("banesco");
    expect(detectInstitution("mi BINANCE funding")?.id).toBe("binance");
    expect(detectInstitution("OKX")?.id).toBe("okx");
  });
  it("no confunde palabras que solo contienen un alias", () => {
    expect(detectInstitution("Efectivo")).toBeUndefined();
    expect(detectInstitution("Ahorros wiseman")).toBeUndefined();
    expect(detectInstitution("")).toBeUndefined();
  });
  it("sugiere al escribir y calla cuando ya está reconocido", () => {
    expect(suggestInstitutions("ban").map((i) => i.id)).toEqual(expect.arrayContaining(["banesco", "bdv", "bancamiga"]));
    expect(suggestInstitutions("bi").map((i) => i.id)).toEqual(["binance"]);
    expect(suggestInstitutions("Banesco")).toEqual([]);
    expect(suggestInstitutions("b")).toEqual([]);
  });
});
