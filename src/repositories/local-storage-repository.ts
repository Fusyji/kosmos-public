import { buildDemoData } from "@/demo/seed";
import type { AppData } from "@/domain/types";
import { checkIntegrity } from "@/domain/rules";
import { appDataSchema } from "@/validation/schemas";
import { estimatedExpensesSchema } from "@/domain/estimated-expenses";
import { accountBalances } from "@/domain/calculations";
import { todayISO } from "@/domain/dates";
import type { z } from "zod";
import type { EntityRepository, FinanceRepository } from "./types";

export const STORAGE_KEY = "finanzas-demo-v1";

/**
 * Aislamiento temporal de la demo entre identidades (Fase 02.2.5).
 * - Sin sesión: clave global histórica (sin cambios de comportamiento).
 * - Con sesión: clave propia por usuario; dos cuentas NO comparten movimientos.
 * No migra ni borra nada: los datos existentes permanecen intactos en su clave.
 * El aislamiento definitivo será PostgreSQL con RLS (InsForgeRepository).
 */
export function resolveDemoKey(userId: string | null | undefined): string {
  if (!userId) return STORAGE_KEY;
  const safe = userId.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64) || "anon";
  return `${STORAGE_KEY}:u:${safe}`;
}

type Collections = Exclude<keyof AppData, "settings" | "balanceAdjustments">;

/**
 * Repositorio SOLO PARA DEMO: guarda datos ficticios en localStorage.
 * Todo lo leído y escrito pasa por Zod; si lo almacenado es inválido se lanza un error.
 */
export function createLocalStorageRepository(
  storage: Pick<Storage, "getItem" | "setItem"> = window.localStorage,
  key: string = STORAGE_KEY
): FinanceRepository {
  function read(): AppData {
    const raw = storage.getItem(key);
    if (raw === null) {
      const seed = buildDemoData();
      write(seed);
      return seed;
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error("Los datos locales de la demo están dañados.");
    }
    const parsed = appDataSchema.safeParse(json);
    if (!parsed.success) throw new Error("Los datos locales de la demo no tienen el formato esperado.");
    const broken = checkIntegrity(parsed.data);
    if (broken) throw new Error(`Los datos locales de la demo son incoherentes: ${broken}.`);
    return parsed.data;
  }

  function write(data: AppData): void {
    // Una sola escritura del documento completo (atómica) y solo si el resultado es coherente.
    const valid = appDataSchema.parse(data);
    const broken = checkIntegrity(valid);
    if (broken) throw new Error(broken);
    storage.setItem(key, JSON.stringify(valid));
  }

  function collection<K extends Collections>(key: K, schema: z.ZodType<AppData[K][number]>): EntityRepository<AppData[K][number]> {
    type T = AppData[K][number];
    const mutate = async (fn: (items: T[]) => T[]) => {
      const data = read();
      write({ ...data, [key]: fn(data[key] as T[]) });
    };
    return {
      list: async () => read()[key] as T[],
      create: (item) => mutate((xs) => [...xs, schema.parse(item)]),
      update: (item) => mutate((xs) => xs.map((x) => (x.id === item.id ? schema.parse(item) : x))),
      remove: (id) => mutate((xs) => xs.filter((x) => x.id !== id)),
    };
  }

  const shape = appDataSchema.shape;
  const categories = collection("categories", shape.categories.element);
  const suffix = key.startsWith(`${STORAGE_KEY}:u:`) ? key.slice(`${STORAGE_KEY}:u:`.length) : "anon";
  const estimatedKey = `kosmos-estimated-expenses-demo:${suffix}`;
  const pendingKey = `kosmos-pending-income-demo:${suffix}`;
  function estimatedCategoryInUse(id: string) {
    const raw = storage.getItem(estimatedKey);
    return raw ? estimatedExpensesSchema.parse(JSON.parse(raw)).some((item) => item.categoryId === id) : false;
  }
  return {
    accounts: collection("accounts", shape.accounts.element),
    setAccountBalance: async (accountId, target, requestId) => {
      const data = read();
      const account = data.accounts.find((item) => item.id === accountId);
      if (!account) throw new Error("La cuenta no existe.");
      const prior = (data.balanceAdjustments ?? []).find((item) => item.id === requestId);
      if (prior) {
        if (prior.accountId !== accountId || prior.target !== target) throw new Error("La solicitud ya fue utilizada.");
        return;
      }
      const current = accountBalances(data).get(accountId)!;
      const amount = target - current;
      if (!Number.isSafeInteger(amount)) throw new Error("El saldo excede el rango admitido.");
      write({ ...data, balanceAdjustments: [...(data.balanceAdjustments ?? []), { id: requestId, accountId, date: todayISO(), amount, target }] });
    },
    categories: {
      ...categories,
      update: async (category) => {
        const previous = read().categories.find((item) => item.id === category.id);
        if (previous && previous.kind !== category.kind && estimatedCategoryInUse(category.id)) throw new Error("No se puede cambiar el tipo de una categoría en uso.");
        await categories.update(category);
      },
      remove: async (id) => {
        if (estimatedCategoryInUse(id)) throw new Error("La categoría tiene gastos estimados asociados.");
        await categories.remove(id);
      },
    },
    transactions: collection("transactions", shape.transactions.element),
    investments: collection("investments", shape.investments.element),
    budgets: collection("budgets", shape.budgets.element),
    settings: {
      get: async () => read().settings,
      set: async (settings) => write({ ...read(), settings }),
    },
    loadAll: async () => read(),
    resetData: async () => {
      write(buildDemoData());
      if (storage.getItem(estimatedKey) !== null) storage.setItem(estimatedKey, "[]");
      if (storage.getItem(pendingKey) !== null) storage.setItem(pendingKey, JSON.stringify({ incomes: [], payments: [] }));
    },
  };
}
