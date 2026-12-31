"use client";

import type { Account, AppData, Budget, Category, Investment, Settings, Transaction } from "@/domain/types";
import { RepoError, extractTxVersions, mapRepoError, snapshotToAppData } from "./transport";
import type { EntityRepository, FinanceRepository } from "./types";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new RepoError("no-red", "No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.");
  }
  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get("content-type") ?? "";
  // El proxy puede redirigir al login (HTML): nunca confundirlo con datos.
  if (!contentType.includes("application/json")) {
    throw new RepoError("no-auth", "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.");
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    // El BFF responde { error, code }; el texto de dominio (si lo hay) explica el
    // rechazo y `code` permite el mapeo centralizado.
    const err = (typeof body === "object" && body !== null ? body : {}) as { code?: unknown; message?: unknown; error?: unknown };
    throw mapRepoError(res.status, err.code, err.message ?? err.error);
  }
  return body as T;
}

function entity<T extends { id: string }>(base: string): EntityRepository<T> {
  return {
    list: () => call<T[]>(base),
    create: async (item) => {
      await call(`${base}`, { method: "POST", body: JSON.stringify(item) });
    },
    update: async (item) => {
      await call(`${base}/${item.id}`, { method: "PATCH", body: JSON.stringify(item) });
    },
    remove: async (id) => {
      await call(`${base}/${id}`, { method: "DELETE" });
    },
  };
}

export function createBffRepository(): FinanceRepository {
  // rowVersion por movimiento para optimistic locking (se refresca en loadAll).
  const versions = new Map<string, string>();
  const transactions: EntityRepository<Transaction> = {
    list: async () => (await loadAll()).transactions,
    create: async (item) => {
      await call(`/api/finance/transactions`, { method: "POST", body: JSON.stringify({ tx: item }) });
    },
    update: async (item) => {
      await call(`/api/finance/transactions/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ tx: item, ...(versions.get(item.id) ? { expectedVersion: versions.get(item.id) } : {}) }),
      });
    },
    remove: async (id) => {
      await call(`/api/finance/transactions/${id}`, {
        method: "DELETE",
        body: JSON.stringify({ ...(versions.get(id) ? { expectedVersion: versions.get(id) } : {}) }),
      });
    },
  };
  async function loadAll(): Promise<AppData> {
    let res: Response;
    try {
      res = await fetch("/api/finance/snapshot");
    } catch {
      throw new RepoError("no-red", "No se pudo conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.");
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new RepoError("no-auth", "Tu sesión ha expirado o no es válida. Recarga la página para iniciar sesión.");
    }
    const raw: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (typeof raw === "object" && raw !== null ? raw : {}) as { code?: unknown; message?: unknown };
      throw mapRepoError(res.status, err.code, err.message);
    }
    for (const [k, v] of extractTxVersions(raw)) versions.set(k, v);
    return snapshotToAppData(raw);
  }
  return {
    accounts: entity<Account>("/api/finance/accounts"),
    setAccountBalance: async (accountId, target, requestId) => {
      await call(`/api/finance/accounts/${accountId}/balance`, { method: "POST", body: JSON.stringify({ target, requestId }) });
    },
    categories: entity<Category>("/api/finance/categories"),
    transactions,
    investments: entity<Investment>("/api/finance/investments"),
    budgets: entity<Budget>("/api/finance/budgets"),
    settings: {
      get: () => call<Settings>("/api/finance/settings"),
      set: async (settings: Settings) => {
        await call("/api/finance/settings", { method: "PATCH", body: JSON.stringify(settings) });
      },
    },
    loadAll,
    resetData: async () => {
      await call(`/api/finance/reset`, { method: "POST", body: JSON.stringify({ confirm: "BORRAR" }) });
    },
  };
}
