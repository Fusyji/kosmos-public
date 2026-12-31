"use client";

import { RepoError } from "@/repositories/transport";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { sortTransactions } from "@/domain/calculations";
import { todayISO } from "@/domain/dates";
import { newValuation, txsByInvestment } from "@/domain/investments";
import { formatMoney, HIDDEN, MAX_MINOR } from "@/domain/money";
import { newId } from "@/lib/id";
import { fetchSession } from "@/lib/session-client";
import { accountHasMovements, categoryInUse, checkIntegrity, checkTransaction, investmentHasContributions } from "@/domain/rules";
import type { Account, AppData, Budget, Category, Currency, Investment, Settings, Transaction } from "@/domain/types";
import { createLocalStorageRepository, STORAGE_KEY, resolveDemoKey } from "@/repositories/local-storage-repository";
import { createBffRepository } from "@/repositories/bff-repository";
import type { FinanceRepository } from "@/repositories/types";
import { accountSchema, budgetSchema, categorySchema, investmentSchema, transactionSchema } from "@/validation/schemas";

type State = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: AppData };

/** null = éxito; string = mensaje de error para mostrar al usuario. */
type Result = Promise<string | null>;

export type Actions = {
  saveTransaction(t: Transaction): Result;
  deleteTransaction(id: string): Result;
  saveAccount(a: Account): Result;
  setAccountBalance(accountId: string, target: number): Result;
  deleteAccount(id: string): Result;
  saveInvestment(i: Investment): Result;
  /** Anota una valoración manual (valor TOTAL estimado de la posición) con fecha de hoy. */
  addValuation(investmentId: string, value: number): Result;
  deleteInvestment(id: string): Result;
  saveBudget(b: Budget): Result;
  deleteBudget(id: string): Result;
  saveCategory(c: Category): Result;
  deleteCategory(id: string): Result;
  updateSettings(patch: Partial<Settings>): Result;
  resetData(): Result;
  /** Reintenta la carga (modo real tras un error recuperable). */
  retryLoad(): Promise<void>;
};

const Ctx = createContext<State | null>(null);
const ActionsCtx = createContext<Actions | null>(null);
const VisibilityCtx = createContext<{ hidden: boolean; setHidden(hidden: boolean): Result } | null>(null);
const PreviewCtx = createContext(false);

/** true dentro de la vista previa sin cuenta (`/explorar`): datos de ejemplo, sin servidor. */
export const usePreview = () => useContext(PreviewCtx);

const PREVIEW_KEY = "kosmos-preview-v1";

/** sessionStorage (se borra al cerrar la pestaña); si el navegador lo bloquea, memoria. */
function previewStorage(): Pick<Storage, "getItem" | "setItem"> {
  try {
    window.sessionStorage.setItem(`${PREVIEW_KEY}:probe`, "1");
    return window.sessionStorage;
  } catch {
    const mem = new Map<string, string>();
    return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) };
  }
}

export function DataProvider({ children, preview = false }: { children: ReactNode; preview?: boolean }) {
  const [state, setState] = useState<State>({ state: "loading" });
  const [visibilityOverride, setVisibilityOverride] = useState<{ scope: string | null; hidden: boolean } | null>(null);
  const visibilityRequest = useRef(0);
  const [activeScope, setActiveScope] = useState<string | null>(null);
  const [retrySession, setRetrySession] = useState(0);
  const repoRef = useRef<FinanceRepository | null>(null);
  const dataRef = useRef<AppData | null>(null);
  const activeKeyRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const loaded = await repoRef.current!.loadAll();
      const data = { ...loaded, transactions: sortTransactions(loaded.transactions) };
      dataRef.current = data;
      setState({ state: "ready", data });
    } catch (e) {
      dataRef.current = null;
      setState({ state: "error", message: e instanceof Error ? e.message : "No se pudieron cargar los datos." });
    }
  }, []);

  useEffect(() => {
    // localStorage solo existe en el navegador: se inicializa tras montar.
    // Alcance por identidad: con sesión se usa una clave propia del usuario
    // para no heredar movimientos de otra cuenta en el mismo navegador.
    // Sin sesión se conserva la clave global histórica (sin migraciones).
    // En despliegue real con sesión, PostgreSQL es la fuente de verdad.
    let alive = true;
    const resolve = async () => {
      // Vista previa: nunca consulta la sesión ni el BFF; solo datos ficticios de esta pestaña.
      if (preview) {
        if (activeKeyRef.current) return;
        activeKeyRef.current = PREVIEW_KEY;
        setActiveScope(PREVIEW_KEY);
        repoRef.current = createLocalStorageRepository(previewStorage(), PREVIEW_KEY);
        await refresh();
        return;
      }
      let userId: string | null = null;
      try {
        const session = await fetchSession(); // compartida con la cabecera: una sola petición al abrir
        if (!session.ok && process.env.NEXT_PUBLIC_APP_MODE !== "demo") throw new Error();
        if (session.ok) userId = session.data?.user?.id ?? null;
      } catch {
        if (process.env.NEXT_PUBLIC_APP_MODE !== "demo") {
          if (alive) {
            repoRef.current = null;
            dataRef.current = null;
            activeKeyRef.current = null;
            setState({ state: "error", message: "No se pudo comprobar tu sesión. Comprueba la conexión y vuelve a intentarlo. Este error no elimina tus datos guardados." });
          }
          return;
        }
      }
      if (!alive) return;
      if (process.env.NEXT_PUBLIC_APP_MODE !== "demo" && !userId) {
        repoRef.current = null;
        dataRef.current = null;
        activeKeyRef.current = null;
        setState({ state: "error", message: "No se pudo comprobar tu sesión. Vuelve a iniciar sesión o inténtalo de nuevo." });
        return;
      }
      const useReal = process.env.NEXT_PUBLIC_APP_MODE !== "demo" && userId !== null;
      const scopeKey = useReal ? `bff:${userId}` : resolveDemoKey(userId);
      if (scopeKey !== activeKeyRef.current) {
        activeKeyRef.current = scopeKey;
        setActiveScope(scopeKey);
        repoRef.current = useReal
          ? createBffRepository()
          : createLocalStorageRepository(window.localStorage, scopeKey);
        await refresh();
      }
    };
    void resolve();
    // Otra pestaña modificó los datos: recarga para no operar sobre un estado obsoleto.
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key?.startsWith(`${STORAGE_KEY}:u:`)) void refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      alive = false;
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh, retrySession, preview]); // sin `pathname`: el proveedor vive en (app)/layout y sobrevive a la navegación

  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const actions = useMemo<Actions>(() => {
    /**
     * Las mutaciones se ejecutan de una en una (cola): cada una valida contra los datos YA actualizados
     * por la anterior. `fn` devuelve el estado resultante; si no cumple las invariantes no se escribe nada.
     */
    const mutate = (fn: (repo: FinanceRepository, data: AppData) => Promise<string | null>): Result => {
      const run = queueRef.current.then(async (): Result => {
        const repo = repoRef.current;
        const data = dataRef.current;
        if (!repo || !data) return "Los datos todavía no están disponibles.";
        try {
          const err = await fn(repo, data);
          if (err) return err;
          await refresh();
          return null;
        } catch (e) {
          // Si el dato cambió o ya no existe, se recarga para que el siguiente intento parta de lo vigente.
          if (e instanceof RepoError && (e.code === "conflicto" || e.code === "no-encontrado")) await refresh();
          return e instanceof Error ? e.message : "Error inesperado.";
        }
      });
      queueRef.current = run;
      return run;
    };
    const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]);
    const write = <T extends { id: string }>(repo: { create(i: T): Promise<void>; update(i: T): Promise<void> }, list: T[], item: T) =>
      list.some((x) => x.id === item.id) ? repo.update(item) : repo.create(item);
    const zodError = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? null : r.error!.issues[0].message);

    return {
      saveTransaction: (t) =>
        mutate(async (repo, d) => {
          const prev = d.transactions.find((x) => x.id === t.id);
          // La fecha futura solo se rechaza si cambia (no bloquea editar otros datos de algo ya guardado).
          const bad = zodError(transactionSchema.safeParse(t)) ?? checkTransaction(t, d, prev?.date === t.date ? undefined : todayISO()) ?? checkIntegrity({ ...d, transactions: upsert(d.transactions, t) });
          if (bad) return bad;
          await write(repo.transactions, d.transactions, t);
          return null;
        }),
      deleteTransaction: (id) =>
        mutate(async (repo, d) => {
          const bad = checkIntegrity({ ...d, transactions: d.transactions.filter((t) => t.id !== id) });
          if (bad) return `No se puede eliminar: ${bad}`;
          await repo.transactions.remove(id);
          return null;
        }),
      saveAccount: (a) =>
        mutate(async (repo, d) => {
          const bad = zodError(accountSchema.safeParse(a));
          if (bad) return bad;
          const prev = d.accounts.find((x) => x.id === a.id);
          if (prev && prev.currency !== a.currency && accountHasMovements(d, a.id)) return "No se puede cambiar la moneda de una cuenta con movimientos o ajustes de saldo.";
          await write(repo.accounts, d.accounts, a);
          return null;
        }),
      setAccountBalance: (accountId, target) =>
        mutate(async (repo, data) => {
          if (!data.accounts.some((account) => account.id === accountId)) return "La cuenta no existe.";
          if (!Number.isSafeInteger(target) || Math.abs(target) > MAX_MINOR) return "El saldo no es válido.";
          try {
            await repo.setAccountBalance(accountId, target, newId());
          } catch {
            await refresh();
            return "No se pudo confirmar el ajuste. Revisa el saldo actualizado antes de volver a intentarlo.";
          }
          return null;
        }),
      deleteAccount: (id) =>
        mutate(async (repo, d) => {
          if ((d.balanceAdjustments ?? []).some((adjustment) => adjustment.accountId === id)) return "No se puede borrar una cuenta con ajustes de saldo.";
          if (accountHasMovements(d, id)) return "La cuenta tiene movimientos. Elimínalos o muévelos antes de borrarla.";
          await repo.accounts.remove(id);
          return null;
        }),
      saveInvestment: (inv) =>
        mutate(async (repo, d) => {
          const prev = d.investments.find((x) => x.id === inv.id);
          if (prev && prev.currency !== inv.currency && investmentHasContributions(d, inv.id)) return "No se puede cambiar la moneda de una inversión con movimientos.";
          const next = prev ? { ...inv, valuations: prev.valuations, currentValue: prev.currentValue } : inv; // las valoraciones solo cambian con addValuation
          const bad = zodError(investmentSchema.safeParse(next)) ?? checkIntegrity({ ...d, investments: upsert(d.investments, next) });
          if (bad) return bad;
          await write(repo.investments, d.investments, next);
          return null;
        }),
      addValuation: (investmentId, value) =>
        mutate(async (repo, d) => {
          const inv = d.investments.find((x) => x.id === investmentId);
          if (!inv) return "La inversión no existe.";
          const by = txsByInvestment(d.transactions);
          const today = todayISO();
          const valuations = [...inv.valuations.filter((v) => v.date !== today), newValuation(today, value, by.get(inv.id) ?? [])].sort((a, b) => a.date.localeCompare(b.date));
          const next = { ...inv, valuations, currentValue: value };
          const bad = zodError(investmentSchema.safeParse(next)) ?? checkIntegrity({ ...d, investments: upsert(d.investments, next) });
          if (bad) return bad;
          await repo.investments.update(next);
          return null;
        }),
      deleteInvestment: (id) =>
        mutate(async (repo, d) => {
          if (investmentHasContributions(d, id)) return "La inversión tiene movimientos registrados. Elimina esos movimientos antes.";
          await repo.investments.remove(id);
          return null;
        }),
      saveBudget: (b) =>
        mutate(async (repo, d) => {
          const bad = zodError(budgetSchema.safeParse(b));
          if (bad) return bad;
          if (d.budgets.some((x) => x.id !== b.id && x.categoryId === b.categoryId && x.currency === b.currency))
            return "Ya existe un presupuesto para esa categoría y moneda.";
          const broken = checkIntegrity({ ...d, budgets: upsert(d.budgets, b) });
          if (broken) return broken;
          await write(repo.budgets, d.budgets, b);
          return null;
        }),
      deleteBudget: (id) => mutate(async (repo) => (await repo.budgets.remove(id), null)),
      saveCategory: (c) =>
        mutate(async (repo, d) => {
          const bad = zodError(categorySchema.safeParse(c));
          if (bad) return bad;
          if (d.categories.some((x) => x.id !== c.id && x.kind === c.kind && x.name.toLowerCase() === c.name.toLowerCase())) return "Esa categoría ya existe.";
          const prev = d.categories.find((x) => x.id === c.id);
          if (prev && prev.kind !== c.kind && categoryInUse(d, c.id)) return "No se puede cambiar el tipo de una categoría en uso.";
          await write(repo.categories, d.categories, c);
          return null;
        }),
      deleteCategory: (id) =>
        mutate(async (repo, d) => {
          if (categoryInUse(d, id)) return "La categoría tiene movimientos o presupuestos asociados.";
          await repo.categories.remove(id);
          return null;
        }),
      updateSettings: (patch) => mutate(async (repo, d) => (await repo.settings.set({ ...d.settings, ...patch }), null)),
      retryLoad: async () => {
        if (repoRef.current) await refresh();
        else { setState({ state: "loading" }); setRetrySession((n) => n + 1); }
      },
      // Debe funcionar también con los datos dañados (estado de error), por eso no pasa por `mutate`.
      resetData: () => {
        const run = queueRef.current.then(async (): Result => {
          try {
            await repoRef.current!.resetData();
            await refresh();
            return null;
          } catch (e) {
            return e instanceof Error ? e.message : "Error inesperado.";
          }
        });
        queueRef.current = run;
        return run;
      },
    };
  }, [refresh]);

  // Solo presentación: ocultar no espera a guardar ni a recargar el snapshot.
  // La persistencia conserva la misma cola y contrato. Si falla, no revelamos
  // importes que el usuario acaba de ocultar; mantenemos su elección en sesión.
  const setHidden = useCallback(async (hidden: boolean): Result => {
    if (!dataRef.current) return "Los datos todavía no están disponibles.";
    const scope = activeKeyRef.current;
    const request = ++visibilityRequest.current;
    setVisibilityOverride({ scope, hidden });
    if (scope !== activeKeyRef.current) return null;
    const error = await actions.updateSettings({ hideAmounts: hidden });
    if (!error && request === visibilityRequest.current && scope === activeKeyRef.current) {
      setVisibilityOverride(null);
    }
    return error;
  }, [actions]);
  const hidden = visibilityOverride && visibilityOverride.scope === activeScope
    ? visibilityOverride.hidden
    : state.state === "ready" && state.data.settings.hideAmounts;
  const visibility = useMemo(() => ({ hidden, setHidden }), [hidden, setHidden]);
  return (
    <PreviewCtx.Provider value={preview}>
      <ActionsCtx.Provider value={actions}>
        <Ctx.Provider value={state}>
          <VisibilityCtx.Provider value={visibility}>{children}</VisibilityCtx.Provider>
        </Ctx.Provider>
      </ActionsCtx.Provider>
    </PreviewCtx.Provider>
  );
}

function useCtx() {
  const c = useContext(Ctx);
  if (!c) throw new Error("DataProvider ausente");
  return c;
}

export const useDataState = () => useCtx();
export function useActions(): Actions {
  const actions = useContext(ActionsCtx);
  if (!actions) throw new Error("DataProvider ausente");
  return actions;
}
export function useAmountVisibility() {
  const visibility = useContext(VisibilityCtx);
  if (!visibility) throw new Error("DataProvider ausente");
  return visibility;
}

/** Solo dentro de <DataGate>, que garantiza datos listos. */
export function useData(): AppData {
  const s = useCtx();
  if (s.state !== "ready") throw new Error("Datos no listos");
  return s.data;
}

/** Formateador que respeta el modo "ocultar importes". */
export function useFormat() {
  const { hidden: hide } = useAmountVisibility();
  // Un solo formato para todos: coma decimal y punto de miles, sin depender del idioma del navegador.
  return useCallback(
    (minor: number, currency: Currency) => (hide ? HIDDEN : formatMoney(minor, currency, { locale: "es-VE", currencyDisplay: "code" })),
    [hide],
  );
}
