import { afterEach, describe, expect, it, vi } from "vitest";
import { createBffRepository } from "@/repositories/bff-repository";
import { RepoError } from "@/repositories/transport";

const okJson = (body: unknown, status = 200, contentType = "application/json") =>
  ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (n: string) => (n.toLowerCase() === "content-type" ? contentType : null) },
    json: async () => body,
  }) as unknown as Response;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BffRepository (fetch simulado, sin red)", () => {
  it("loadAll trae el snapshot del BFF", async () => {
    const appData = { accounts: [], balanceAdjustments: [], categories: [], transactions: [], investments: [], budgets: [], settings: { mainCurrency: "USD", hideAmounts: false } };
    const fetchMock = vi.fn(async () => okJson(appData));
    vi.stubGlobal("fetch", fetchMock);
    const repo = createBffRepository();
    await expect(repo.loadAll()).resolves.toEqual(appData);
    expect(fetchMock).toHaveBeenCalledWith("/api/finance/snapshot");
  });

  it("401 del BFF se traduce a sesion expirada", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ error: "x", code: "no-auth" }, 401)));
    const repo = createBffRepository();
    const err = await repo.loadAll().catch((e) => e);
    expect(err).toBeInstanceOf(RepoError);
    expect((err as RepoError).code).toBe("no-auth");
  });

  it("redireccion del proxy (HTML) se traduce a sesion expirada", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okJson("<html>...</html>", 200, "text/html"))
    );
    const repo = createBffRepository();
    const err = await repo.loadAll().catch((e) => e);
    expect(err).toBeInstanceOf(RepoError);
    expect((err as RepoError).code).toBe("no-auth");
  });

  it("fallo de red no expone detalles tecnicos", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const repo = createBffRepository();
    const err = await repo.accounts.list().catch((e) => e);
    expect(err).toBeInstanceOf(RepoError);
    expect((err as RepoError).code).toBe("no-red");
  });

  it("crear cuenta usa POST sin user_id en el cuerpo", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return okJson([{ id: "a" }], 201);
    }));
    const repo = createBffRepository();
    await repo.accounts.create({ id: "a", name: "B", type: "bank", currency: "USD", openingBalance: 1 });
    expect(seen[0]?.url).toBe("/api/finance/accounts");
    expect(String(seen[0]?.init?.body)).not.toContain("user_id");
  });

  it("inversiones y presupuestos usan sus rutas BFF", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      seen.push(url);
      return okJson({ ok: true }, 201);
    }));
    const repo = createBffRepository();
    await repo.investments.create({ id: "i", name: "ETF", kind: "etf", currency: "USD", currentValue: 0, valuations: [] });
    await repo.budgets.remove("b");
    expect(seen).toEqual(["/api/finance/investments", "/api/finance/budgets/b"]);
  });

  it("borrar datos usa POST /api/finance/reset con la confirmación", async () => {
    const fetchMock = vi.fn(async () => okJson({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await createBffRepository().resetData();
    expect(fetchMock).toHaveBeenCalledWith("/api/finance/reset", expect.objectContaining({ method: "POST", body: '{"confirm":"BORRAR"}' }));
  });

  it("crear movimiento usa POST con tx y sin user_id", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return okJson({ ok: true }, 201);
    }));
    const repo = createBffRepository();
    await repo.transactions.create({
      id: "t", type: "expense", date: "2026-10-11", amount: 1500, accountId: "a", categoryId: "c",
    });
    expect(seen[0]?.url).toBe("/api/finance/transactions");
    const body = String(seen[0]?.init?.body);
    expect(body).toContain('"tx"');
    expect(body).not.toContain("user_id");
  });

  it("actualizar movimiento envia la version conocida y borrar tambien", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      if (url === "/api/finance/snapshot") {
        return okJson({
          accounts: [], categories: [], investments: [], budgets: [],
          transactions: [{ id: "t", type: "expense", date: "2026-10-11", amount: "5", accountId: "a", rowVersion: "7" }],
          settings: { mainCurrency: "USD", hideAmounts: false },
        });
      }
      return okJson({ ok: true });
    }));
    const repo = createBffRepository();
    await repo.loadAll();
    await repo.transactions.update({
      id: "t", type: "expense", date: "2026-10-11", amount: 6, accountId: "a",
    });
    await repo.transactions.remove("t");
    expect(String(seen[1]?.init?.body)).toContain('"expectedVersion":"7"');
    expect(String(seen[2]?.init?.body)).toContain('"expectedVersion":"7"');
  });

  it("conflicto del servidor se traduce a mensaje de recarga", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ error: "x", code: "conflicto" }, 409)));
    const repo = createBffRepository();
    const err = await repo.transactions.remove("t").catch((e) => e);
    expect((err as RepoError).code).toBe("conflicto");
  });

  it("el texto de dominio del BFF (campo error) explica el rechazo (01B)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ error: "La tasa no coincide con el registro de referencia", code: "validacion" }, 400)));
    const repo = createBffRepository();
    const err = await repo.transactions.remove("t").catch((e) => e);
    expect((err as RepoError).code).toBe("validacion");
    expect((err as RepoError).message).toBe("La tasa no coincide con el registro de referencia");
  });
});
