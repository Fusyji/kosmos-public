import type { Account, AppData, Budget, Category, Investment, Settings, Transaction } from "@/domain/types";

export interface EntityRepository<T extends { id: string }> {
  list(): Promise<T[]>;
  create(item: T): Promise<void>;
  update(item: T): Promise<void>;
  remove(id: string): Promise<void>;
}

/**
 * Contrato de persistencia. La UI solo conoce esta interfaz: la fase de InsForge
 * implementará otra clase con el mismo contrato (sin tocar componentes).
 */
export interface FinanceRepository {
  accounts: EntityRepository<Account>;
  setAccountBalance(accountId: string, target: number, requestId: string): Promise<void>;
  categories: EntityRepository<Category>;
  transactions: EntityRepository<Transaction>;
  investments: EntityRepository<Investment>;
  budgets: EntityRepository<Budget>;
  settings: { get(): Promise<Settings>; set(settings: Settings): Promise<void> };
  loadAll(): Promise<AppData>;
  /** Solo modo demo: vuelve a generar los datos ficticios. */
  resetData(): Promise<void>;
}
