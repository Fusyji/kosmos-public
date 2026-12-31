// Aislamiento A/B y puerta de sesión Kosmos en TODAS las tablas de usuario con acceso de cliente, y comportamiento de las RPC de
// negocio que el catálogo solo describe: reset_my_data, pay_estimated_expense, set_account_balance y pending_income_snapshot.
import { beforeAll, describe, expect, it } from "vitest";
import { ADMIN, call, expectErr, patch, remove, rpc, select, signUp, sql, today, uuid, withKosmos, withoutSession, insert, type Session } from "./local-env";
import { save, seedEverything, visibleRows, type Everything } from "./seed";

let A: Session, B: Session, a: Everything, b: Everything;
beforeAll(async () => {
  [A, B] = await Promise.all([signUp("iso-a"), signUp("iso-b")]);
  [a, b] = await Promise.all([seedEverything(A), seedEverything(B)]);
});

// del/upd: lo que PostgreSQL concede a authenticated (pg_class/has_column_privilege); sin concesión → 403 42501, con concesión → 200 y 0 filas ajenas.
const SPECS: { t: string; del: boolean; upd: Record<string, unknown> | null; patchWith: Record<string, unknown> }[] = [
  { t: "valuations", del: false, upd: null, patchWith: { value: "1" } },
  { t: "valuation_transactions", del: false, upd: null, patchWith: { transaction_id: "00000000-0000-4000-8000-000000000001" } },
  { t: "ledger_revisions", del: false, upd: null, patchWith: { action: "delete" } },
  { t: "budgets", del: true, upd: { limit: 1 }, patchWith: { limit: 1 } },
  { t: "user_settings", del: false, upd: { hide_amounts: true }, patchWith: { hide_amounts: true } },
  { t: "estimated_expenses", del: true, upd: { name: "x" }, patchWith: { name: "x" } },
  { t: "pending_income", del: true, upd: null, patchWith: { amount: 1 } },
  { t: "pending_income_payments", del: true, upd: null, patchWith: { amount: 1 } },
  { t: "account_balance_adjustments", del: false, upd: null, patchWith: { amount: 1 } },
];

describe.each(SPECS)("aislamiento A/B · $t", ({ t, del, upd, patchWith }) => {
  it("cada usuario ve solo filas propias (y tiene al menos una)", async () => {
    for (const [s, id] of [[A, A.id], [B, B.id]] as const) {
      const r = await select(s, t, "?select=user_id");
      expect(r.status).toBe(200);
      expect(r.body.length).toBeGreaterThan(0);
      expect((r.body as { user_id: string }[]).every((x) => x.user_id === id)).toBe(true);
    }
  });
  it("A no lee las filas de B ni filtrando por su user_id", async () => {
    expect((await select(A, t, `?user_id=eq.${B.id}`)).body).toEqual([]);
    expect((await select(B, t, `?user_id=eq.${A.id}`)).body).toEqual([]);
  });
  it("A no puede borrar, modificar ni insertar filas de B", async () => {
    const before = (await visibleRows(B))[t];
    const d = await remove(A, t, `?user_id=eq.${B.id}`);
    if (del) expect([d.status, d.body]).toEqual([200, []]);
    else expectErr(d, 403, "42501");
    const u = await patch(A, t, `?user_id=eq.${B.id}`, patchWith);
    if (upd) expect([u.status, u.body]).toEqual([200, []]);
    else expectErr(u, 403, "42501");
    expectErr(await insert(A, t, [{ user_id: B.id }]), 403, "42501");
    expect((await visibleRows(B))[t]).toBe(before);
  });
});

// ---- puerta de sesión: cada estado inválido deja a TODAS las tablas vacías y a TODAS las RPC de escritura en 403 not_authenticated ----
const WRITE_RPCS = (s: Session, e: Everything): [string, Record<string, unknown>][] => [
  ["save_transaction", { p_request_id: uuid(), p_tx: { id: uuid(), type: "expense", date: today(), amount: "1", accountId: e.bank, categoryId: e.food } }],
  ["delete_transaction", { p_request_id: uuid(), p_id: uuid(), p_expected_version: "1", p_ack: [] }],
  ["add_valuation", { p_request_id: uuid(), p_investment_id: e.etf, p_date: today(), p_value: "1" }],
  ["set_account_balance", { p_account_id: e.bank, p_target: "1", p_request_id: uuid() }],
  ["pay_estimated_expense", { p_id: e.plan, p_month: "2026-12", p_account_id: e.bank, p_date: today(), p_amount: "100", p_request_id: uuid() }],
  ["reset_my_data", {}],
];
const NOT_AUTH = [403, "42501", "not_authenticated"] as const;

// Un cuerpo de INSERT VÁLIDO para cada una de las 13 tablas protegidas (con FK a datos propios): lo único que puede rechazarlo es la sesión o el privilegio.
// `insertable`: authenticated tiene INSERT por columnas (el rechazo viene de la política restrictiva); el resto no tiene INSERT (rechazo por privilegio).
const INSERTS: { t: string; insertable: boolean; body: (e: Everything) => Record<string, unknown> }[] = [
  { t: "accounts", insertable: true, body: () => ({ id: uuid(), name: "Nueva", type: "bank", currency: "USD", opening_balance: 0 }) },
  { t: "budgets", insertable: true, body: (e) => ({ id: uuid(), category_id: e.food, currency: "VES", limit: 5 }) },
  { t: "categories", insertable: true, body: () => ({ id: uuid(), name: "Nueva", kind: "expense" }) },
  { t: "estimated_expenses", insertable: true, body: (e) => ({ id: uuid(), name: "Otro", kind: "fixed", month: "2026-12", day: 3, amount: 5, currency: "USD", category_id: e.food }) },
  { t: "investments", insertable: true, body: () => ({ id: uuid(), name: "Nueva", kind: "etf", currency: "USD" }) },
  { t: "pending_income", insertable: true, body: () => ({ id: uuid(), name: "Otro", currency: "USD", amount: 5 }) },
  { t: "pending_income_payments", insertable: true, body: (e) => ({ id: uuid(), pending_income_id: e.income, date: today(), amount: 5 }) },
  { t: "user_settings", insertable: true, body: () => ({ main_currency: "VES", hide_amounts: true }) },
  { t: "transactions", insertable: false, body: (e) => ({ id: uuid(), type: "expense", date: today(), amount: 1, account_id: e.bank, category_id: e.food }) },
  { t: "ledger_revisions", insertable: false, body: () => ({ entity: "transaction", entity_id: uuid(), action: "create" }) },
  { t: "valuations", insertable: false, body: (e) => ({ investment_id: e.etf, date: today(), value: 1 }) },
  { t: "valuation_transactions", insertable: false, body: () => ({ valuation_id: uuid(), transaction_id: uuid() }) },
  { t: "account_balance_adjustments", insertable: false, body: (e) => ({ id: uuid(), account_id: e.bank, date: today(), amount: 1, target: 1 }) },
];
const rlsMessage = (t: string) => `new row violates row-level security policy "kosmos_session_required" for table "${t}"`;
/** INSERT directo (POST) con una sesión inválida: 403 42501 exacto en las 13 tablas; las 8 con INSERT dan el rechazo de la política de sesión. */
const expectInsertsDenied = async (s: Session, e: Everything) => {
  for (const { t, insertable, body } of INSERTS) {
    const r = await insert(s, t, [body(e)]);
    expectErr(r, 403, "42501", insertable ? rlsMessage(t) : `permission denied for table ${t}`);
  }
};
const expectLocked = async (s: Session, e: Everything, tables: boolean) => {
  if (tables) expect(Object.values(await visibleRows(s)).every((n) => n === 0), JSON.stringify(await visibleRows(s))).toBe(true);
  for (const [fn, args] of WRITE_RPCS(s, e)) expectErr(await rpc(s, fn, args), ...NOT_AUTH);
  if (tables) {
    const snap = (await rpc(s, "pending_income_snapshot")).body;
    expect([snap.incomes, snap.payments]).toEqual([[], []]); // SECURITY INVOKER: la política de sesión lo deja vacío (200), sin filtrar nada
  }
};

const STATES: { name: string; apply: (u: Session) => Promise<Session>; restore: (u: Session) => Promise<void> }[] = [
  { name: "sin cabecera X-Kosmos-Session", apply: async (u) => withoutSession(u), restore: async () => {} },
  { name: "cabecera de la sesión de otro usuario", apply: async (u) => withKosmos(u, B.kosmos), restore: async () => {} },
  { name: "cabecera con un token inexistente", apply: async (u) => withKosmos(u, "no-existe"), restore: async () => {} },
  {
    name: "sesión revocada",
    apply: async (u) => { await sql(`update public.kosmos_sessions set revoked_at = now() where user_id = '${u.id}'`); return u; },
    restore: async (u) => { await sql(`update public.kosmos_sessions set revoked_at = null where user_id = '${u.id}'`); },
  },
  {
    name: "sesión caducada (expires_at en el pasado)",
    apply: async (u) => { await sql(`update public.kosmos_sessions set expires_at = now() - interval '1 minute' where user_id = '${u.id}'`); return u; },
    restore: async (u) => { await sql(`update public.kosmos_sessions set expires_at = now() + interval '30 days' where user_id = '${u.id}'`); },
  },
  {
    name: "PIN activo y más de 5 minutos de inactividad",
    apply: async (u) => {
      await sql(`update public.kosmos_security_profiles set pin_hash = 'x' where user_id = '${u.id}'; update public.kosmos_sessions set pin_last_activity = now() - interval '6 minutes' where user_id = '${u.id}'`);
      return u;
    },
    restore: async (u) => { await sql(`update public.kosmos_sessions set pin_last_activity = now() where user_id = '${u.id}'`); },
  },
];

describe.each(STATES)("puerta de sesión en todas las tablas y RPC · $name", ({ apply, restore }) => {
  it("0 filas visibles, RPC de escritura y INSERT directo (POST) denegados con 403 en las 13 tablas; al restaurar todo reaparece intacto y sin filas nuevas", async () => {
    const U = await signUp("gate");
    const e = await seedEverything(U);
    const before = await visibleRows(U);
    expect(Object.values(before).every((n) => n > 0), JSON.stringify(before)).toBe(true);
    const locked = await apply(U);
    await expectLocked(locked, e, true);
    await expectInsertsDenied(locked, e); // escritura directa: ni 201 ni fila nueva en ninguna de las 13 tablas
    await restore(U);
    expect(await visibleRows(U)).toEqual(before); // ninguna RPC rechazada (reset_my_data incluida) llegó a borrar nada
  });
});

describe("_require_user: usuario anónimo (auth.users.is_anonymous)", () => {
  it("las RPC de escritura devuelven 403 not_authenticated aunque la sesión Kosmos sea válida; al quitar la marca vuelven a funcionar", async () => {
    const U = await signUp("anon-user");
    const e = await seedEverything(U);
    await sql(`update auth.users set is_anonymous = true where id = '${U.id}'`);
    await expectLocked(U, e, false);
    await sql(`update auth.users set is_anonymous = false where id = '${U.id}'`);
    expect((await save(U, { id: uuid(), type: "expense", date: today(), amount: 1, accountId: e.bank, categoryId: e.food })).status).toBe(200);
  });
});

// ---- comportamiento de las RPC de negocio ----
describe("reset_my_data", () => {
  it("borra TODOS los datos del llamante y ninguno de otro usuario; su sesión y su cuenta siguen", async () => {
    const [R1, R2] = await Promise.all([signUp("reset-1"), signUp("reset-2")]);
    await Promise.all([seedEverything(R1), seedEverything(R2)]);
    const before2 = await visibleRows(R2);
    const r = await rpc(R1, "reset_my_data");
    expect(r.status).toBeLessThan(300);
    expect(Object.values(await visibleRows(R1)).every((n) => n === 0), JSON.stringify(await visibleRows(R1))).toBe(true);
    expect(await visibleRows(R2)).toEqual(before2);
    expect(await sql(`select count(*) from public.kosmos_sessions where user_id in ('${R1.id}', '${R2.id}')`)).toBe("2");
    expect(await sql(`select count(*) from auth.users where id in ('${R1.id}', '${R2.id}')`)).toBe("2");
    expect((await rpc(R1, "app_bootstrap")).status).toBe(200); // R1 puede volver a empezar
  });
});

describe("pay_estimated_expense", () => {
  it("no puede pagar el gasto estimado de otro usuario (not_found) y paga el propio una sola vez", async () => {
    const ajeno = await rpc(A, "pay_estimated_expense", { p_id: b.plan, p_month: "2026-12", p_account_id: a.bank, p_date: today(), p_amount: "100", p_request_id: uuid() });
    expectErr(ajeno, 400, "P0001", "not_found");
    expect((await select(B, "transactions", "?select=id&description=eq.Alquiler")).body).toEqual([]);
    const own = { p_id: a.plan, p_month: "2026-12", p_account_id: a.bank, p_date: today(), p_amount: "100", p_request_id: uuid() };
    const r = await rpc(A, "pay_estimated_expense", own);
    expect(r.status).toBe(200);
    expect(r.body.transaction.accountId).toBe(a.bank);
    expect((await select(A, "transactions", "?select=id&description=eq.Alquiler")).body).toHaveLength(1);
    expect((await select(B, "transactions", "?select=id&description=eq.Alquiler")).body).toEqual([]);
  });
});

describe("set_account_balance", () => {
  it("no ajusta la cuenta de otro usuario (not_found); el ajuste propio es idempotente y request_id no se reutiliza con otro objetivo", async () => {
    const before = (await select(B, "account_balance_adjustments", "?select=id")).body.length;
    expectErr(await rpc(A, "set_account_balance", { p_account_id: b.bank, p_target: "7", p_request_id: uuid() }), 400, "P0001", "not_found");
    expect((await select(B, "account_balance_adjustments", "?select=id")).body).toHaveLength(before);
    const id = uuid();
    for (let i = 0; i < 2; i++) {
      const r = await rpc(A, "set_account_balance", { p_account_id: a.bank, p_target: "7", p_request_id: id });
      expect([r.status, r.body]).toEqual([200, { ok: true }]);
    }
    expect((await select(A, "account_balance_adjustments", `?select=id&id=eq.${id}`)).body).toHaveLength(1);
    expectErr(await rpc(A, "set_account_balance", { p_account_id: a.bank, p_target: "8", p_request_id: id }), 400, "P0001", "request_reused");
  });
});

describe("pending_income_snapshot", () => {
  it("cada usuario obtiene solo sus ingresos pendientes y abonos", async () => {
    for (const [s, e] of [[A, a], [B, b]] as const) {
      const snap = (await rpc(s, "pending_income_snapshot")).body;
      expect(snap.incomes.map((i: { id: string }) => i.id)).toEqual([e.income]);
      expect(snap.payments.map((p: { pendingIncomeId: string }) => p.pendingIncomeId)).toEqual([e.income]);
    }
  });
});

describe("ledger_revisions es de solo anexado", () => {
  it("ni siquiera el administrador (BYPASSRLS, con UPDATE concedido en el arnés) puede modificar una revisión: immutable_history", async () => {
    const rev = (await call(ADMIN, "GET", `/ledger_revisions?select=id&user_id=eq.${A.id}&limit=1`)).body as { id: number }[];
    expect(rev).toHaveLength(1);
    const r = await call(ADMIN, "PATCH", `/ledger_revisions?id=eq.${rev[0].id}`, { action: "delete" }, { Prefer: "return=representation" });
    expectErr(r, 400, "P0001", "immutable_history");
  });
});

describe("cuerpos de INSERT válidos (control positivo de la puerta de sesión)", () => {
  it("con sesión sana las 8 tablas con INSERT lo aceptan (201) y el resto sigue denegado por privilegio", async () => {
    const U = await signUp("ins-ok");
    const e = await seedEverything(U);
    const bare = await signUp("ins-ok-settings"); // sin app_bootstrap: su fila de ajustes aún no existe
    for (const { t, insertable, body } of INSERTS) {
      if (!insertable) { expectErr(await insert(U, t, [body(e)]), 403, "42501", `permission denied for table ${t}`); continue; }
      const who = t === "user_settings" ? bare : U;
      const r = await insert(who, t, [body(e)]);
      expect([t, r.status]).toEqual([t, 201]);
    }
  });
});

describe("app_bootstrap: el CONTENIDO es del llamante", () => {
  it("dos usuarios con ajustes distintos: cada uno recibe solo los suyos (y nunca los del otro)", async () => {
    const [C, D] = await Promise.all([signUp("boot-c"), signUp("boot-d")]);
    expect((await rpc(C, "app_bootstrap")).body).toEqual({ mainCurrency: "USD", hideAmounts: false });
    expect((await rpc(D, "app_bootstrap")).body).toEqual({ mainCurrency: "USD", hideAmounts: false });
    const u = await patch(C, "user_settings", `?user_id=eq.${C.id}`, { main_currency: "VES", hide_amounts: true });
    expect([u.status, u.body.length]).toEqual([200, 1]);
    const [rc, rd] = [await rpc(C, "app_bootstrap"), await rpc(D, "app_bootstrap")];
    expect([rc.status, rc.body]).toEqual([200, { mainCurrency: "VES", hideAmounts: true }]);
    expect([rd.status, rd.body]).toEqual([200, { mainCurrency: "USD", hideAmounts: false }]);
    // Idempotente y sin efectos cruzados: repetirla no cambia nada de nadie.
    expect((await rpc(C, "app_bootstrap")).body).toEqual({ mainCurrency: "VES", hideAmounts: true });
    expect((await select(D, "user_settings", "?select=user_id,main_currency,hide_amounts")).body).toEqual([{ user_id: D.id, main_currency: "USD", hide_amounts: false }]);
  });
  it("sin sesión Kosmos válida no crea ni devuelve ajustes: 403 de la política de sesión", async () => {
    const U = await signUp("boot-gate");
    expectErr(await rpc(withoutSession(U), "app_bootstrap"), 403, "42501", rlsMessage("user_settings"));
    expect(await sql(`select count(*) from public.user_settings where user_id = '${U.id}'`)).toBe("0");
  });
});
