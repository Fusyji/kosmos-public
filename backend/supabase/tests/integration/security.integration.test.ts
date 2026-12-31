// Aislamiento entre usuarios y acceso anónimo con SESIONES REALES (rol authenticated / anon), nunca project_admin.
import { beforeAll, describe, expect, it } from "vitest";
import { ANON, call, expectErr, insert, patch, remove, rpc, select, signUp, sql, today, uuid, withoutSession, type Session } from "./local-env";
import { buy, save, seedBasics, UNIT, valuate, type Basics } from "./seed";

const TABLES = ["accounts", "categories", "investments", "budgets", "user_settings", "transactions", "valuations", "valuation_transactions", "ledger_revisions", "request_log"];
const anon = { token: ANON };
let A: Session, B: Session, a: Basics, b: Basics;
let aTx: string, bTx: string, aTxVersion: string;

beforeAll(async () => {
  [A, B] = await Promise.all([signUp("sec-a"), signUp("sec-b")]);
  [a, b] = await Promise.all([seedBasics(A), seedBasics(B)]);
  const ta = await save(A, { id: uuid(), type: "expense", date: today(), amount: 1234, accountId: a.bank, categoryId: a.food });
  const tb = await save(B, { id: uuid(), type: "expense", date: today(), amount: 999, accountId: b.bank, categoryId: b.food });
  expect([ta.status, tb.status]).toEqual([200, 200]);
  aTx = ta.body.transaction.id;
  aTxVersion = ta.body.transaction.rowVersion;
  bTx = tb.body.transaction.id;
});

describe("1–4 · cada usuario ve solo lo suyo", () => {
  it("A y B leen sus datos por CRUD y por get_snapshot", async () => {
    for (const [s, mine, tx] of [[A, a, aTx], [B, b, bTx]] as const) {
      const accs = await select(s, "accounts", "?select=id");
      expect(accs.status).toBe(200);
      expect(accs.body.map((r: { id: string }) => r.id).sort()).toEqual([mine.bank, mine.savings, mine.ves].sort());
      const snap = await rpc(s, "get_snapshot");
      expect(snap.status).toBe(200);
      expect(snap.body.transactions.map((t: { id: string }) => t.id)).toEqual([tx]);
    }
  });
  it("A no puede consultar datos de B (ni filtrando por sus ids) y viceversa", async () => {
    for (const t of ["accounts", "transactions", "investments"]) {
      expect((await select(A, t, `?id=in.(${b.bank},${bTx},${b.etf})`)).body).toEqual([]);
      expect((await select(B, t, `?id=in.(${a.bank},${aTx},${a.etf})`)).body).toEqual([]);
    }
  });
});

describe("5–6 · A no modifica ni elimina datos de B", () => {
  it("PATCH y DELETE directos sobre filas de B afectan 0 filas y B no cambia", async () => {
    expect((await patch(A, "accounts", `?id=eq.${b.bank}`, { name: "hackeada" })).body).toEqual([]);
    expect((await remove(A, "categories", `?id=eq.${b.salary}`)).body).toEqual([]);
    const still = await select(B, "accounts", `?id=eq.${b.bank}&select=name`);
    expect(still.body).toEqual([{ name: "Banco" }]);
    expect((await select(B, "categories", `?id=eq.${b.salary}&select=id`)).body).toHaveLength(1);
  });
});

describe("7 · sin relaciones cruzadas", () => {
  it("un movimiento de A con la cuenta/categoría/inversión de B se rechaza (not_found)", async () => {
    const r1 = await save(A, { id: uuid(), type: "expense", date: today(), amount: 1, accountId: b.bank, categoryId: a.food });
    const r2 = await save(A, { id: uuid(), type: "expense", date: today(), amount: 1, accountId: a.bank, categoryId: b.food });
    const r3 = await save(A, buy(a, today(), 100, UNIT, b.etf));
    for (const r of [r1, r2, r3]) expect([r.status, r.body.message]).toEqual([400, "not_found"]);
  });
  it("un presupuesto de A con la categoría de B viola la FK compuesta", async () => {
    const r = await call(A.token, "POST", "/budgets", [{ id: uuid(), category_id: b.food, currency: "USD", limit: 100 }]);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("23503");
  });
  it("add_valuation sobre la inversión de B → not_found", async () => {
    const r = await valuate(A, b.etf, today(), 1000);
    expect([r.status, r.body.message]).toEqual([400, "not_found"]);
  });
});

describe("8 · anónimo sin acceso", () => {
  it("todas las tablas y RPC devuelven 401", async () => {
    for (const t of TABLES) expect((await select(anon, t)).status, t).toBe(401);
    // Con argumentos válidos, para que PostgREST resuelva la firma y el rechazo sea por privilegio (401), no por 404.
    const calls: [string, Record<string, unknown>][] = [
      ["get_snapshot", {}],
      ["app_bootstrap", {}],
      ["save_transaction", { p_request_id: uuid(), p_tx: { id: uuid(), type: "expense", date: today(), amount: "1", accountId: a.bank, categoryId: a.food } }],
      ["delete_transaction", { p_request_id: uuid(), p_id: aTx, p_expected_version: "1" }],
      ["add_valuation", { p_request_id: uuid(), p_investment_id: a.etf, p_date: today(), p_value: "1" }],
    ];
    for (const [fn, args] of calls) {
      const r = await rpc(anon, fn, args);
      expect([r.status, r.body.code], fn).toEqual([401, "42501"]);
    }
    expect((await call(ANON, "POST", "/accounts", [{ id: uuid(), name: "x", type: "bank", currency: "USD", opening_balance: 0 }])).status).toBe(401);
  });
});

describe("9 · user_id no se puede fijar ni cambiar", () => {
  it("INSERT con user_id → denegado por privilegio de columna", async () => {
    const r = await call(A.token, "POST", "/accounts", [{ id: uuid(), user_id: B.id, name: "x", type: "bank", currency: "USD", opening_balance: 0 }]);
    expect([r.status, r.body.code]).toEqual([403, "42501"]);
  });
  it("INSERT con el user_id PROPIO también se deniega: lo impide el privilegio de columna, no solo la RLS", async () => {
    const r = await call(A.token, "POST", "/accounts", [{ id: uuid(), user_id: A.id, name: "x", type: "bank", currency: "USD", opening_balance: 0 }]);
    expect([r.status, r.body.code]).toEqual([403, "42501"]);
  });
  it("UPDATE de user_id, id o row_version → denegado", async () => {
    for (const col of ["user_id", "id", "row_version", "created_at"]) {
      const r = await patch(A, "accounts", `?id=eq.${a.bank}`, { [col]: col === "row_version" ? 99 : col === "created_at" ? "2000-01-01T00:00:00Z" : B.id });
      expect([r.status, r.body.code], col).toEqual([403, "42501"]);
    }
  });
  it("save_transaction rechaza claves no permitidas (userId/user_id)", async () => {
    for (const k of ["userId", "user_id"]) {
      const r = await rpc(A, "save_transaction", { p_request_id: uuid(), p_tx: { id: uuid(), type: "expense", date: today(), amount: "1", accountId: a.bank, categoryId: a.food, [k]: B.id } });
      expect([r.status, r.body.message]).toEqual([400, "validation"]);
    }
  });
});

describe("10 · funciones internas/administrativas no ejecutables", () => {
  // Firmas REALES (nombres de argumento de pg_proc): con argumentos que no resuelven, PostgREST respondería 404 aunque la función tuviera EXECUTE.
  const uidArgs = { p_uid: "00000000-0000-4000-8000-000000000000" };
  const HELPERS: [string, Record<string, unknown>][] = [
    ["_check_position", { ...uidArgs, p_inv: uuid() }],
    ["_require_user", {}],
    ["_parse_tx", { ...uidArgs, p: {} }],
    ["_begin_request", { ...uidArgs, p_request_id: uuid(), p_op: "x", p_fp: "x" }],
    ["_finish_request", { ...uidArgs, p_request_id: uuid(), p_op: "x", p_fp: "x", p_result: {} }],
    ["_affected_valuations", { ...uidArgs, p_old: null, p_has_old: false, p_new: null, p_same_day: false }],
    ["_map_error", { p_state: "P0001", p_message: "x", p_detail: "x" }],
    ["_fail", { p_code: "x", p_detail: "x" }],
    ["_confirmation", { ...uidArgs, p_ids: [] }],
    ["_text_int", { s: "1", p_min: 0, p_max: 2, p_key: "k" }],
    ["_text_numeric", { s: "1", p_key: "k" }],
    ["_wire_date", { p: {}, p_key: "k" }],
    ["_wire_int", { p: {}, p_key: "k", p_min: 0, p_max: 2, p_required: false }],
    ["_wire_uuid", { p: {}, p_key: "k", p_required: false }],
  ];
  it("cada auxiliar interna, con su firma real, se rechaza por falta de EXECUTE: 403 42501 (authenticated) y 401 42501 (anon)", async () => {
    for (const [fn, args] of HELPERS) {
      expectErr(await rpc(A, fn, args), 403, "42501", `permission denied for function ${fn}`);
      expectErr(await rpc(anon, fn, args), 401, "42501", `permission denied for function ${fn}`);
    }
  });
  it("las funciones trigger no existen para PostgREST: 404 PGRST202 (la ausencia de EXECUTE la fija la prueba de catálogo)", async () => {
    for (const fn of ["tg_touch_versioned", "tg_transaction_rate_check", "lock_transaction_accounts"]) {
      expectErr(await rpc(A, fn, {}), 404, "PGRST202");
      expectErr(await rpc(anon, fn, {}), 404, "PGRST202");
    }
  });
  it("las RPC de negocio rechazan a anon con 401 42501 y la función visible (permission denied for function)", async () => {
    for (const fn of ["reset_my_data", "pending_income_snapshot", "kosmos_session_allowed"]) {
      expectErr(await rpc(anon, fn, {}), 401, "42501", `permission denied for function ${fn}`);
    }
    expectErr(await rpc(anon, "set_account_balance", { p_account_id: uuid(), p_target: "1", p_request_id: uuid() }), 401, "42501", "permission denied for function set_account_balance");
    expectErr(await rpc(anon, "pay_estimated_expense", { p_id: uuid(), p_month: "2026-12", p_account_id: uuid(), p_date: today(), p_amount: "1", p_request_id: uuid() }), 401, "42501", "permission denied for function pay_estimated_expense");
    expectErr(await rpc(anon, "fx_insert_rate", { p_rate_text: "1", p_effective_date: today(), p_source: "x", p_source_url: "x" }), 401, "42501", "permission denied for function fx_insert_rate");
  });
  it("kosmos_security / kosmos_pin / kosmos_device / kosmos_login_device (reciben el UUID del sujeto como argumento): solo service_role", async () => {
    for (const fn of ["kosmos_security", "kosmos_pin", "kosmos_device", "kosmos_login_device"]) {
      const args = { operation: "profile", subject: B.id, payload: {} };
      expectErr(await rpc(A, fn, args), 403, "42501", `permission denied for function ${fn}`);
      expectErr(await rpc(anon, fn, args), 401, "42501", `permission denied for function ${fn}`);
    }
  });
  it("DML directo sobre el libro mayor está denegado (solo RPC)", async () => {
    expect((await call(A.token, "POST", "/transactions", [{ id: uuid(), type: "expense", date: today(), amount: 1, account_id: a.bank, category_id: a.food }])).status).toBe(403);
    expect((await patch(A, "transactions", `?id=eq.${aTx}`, { amount: 1 })).status).toBe(403);
    expect((await remove(A, "transactions", `?id=eq.${aTx}`)).status).toBe(403);
    expect((await call(A.token, "POST", "/valuations", [{ investment_id: a.etf, date: today(), value: 1 }])).status).toBe(403);
    expect((await remove(A, "ledger_revisions", "?id=gt.0")).status).toBe(403);
    expect((await select(A, "request_log")).status).toBe(403);
  });
});

describe("11 · las RPC no alteran registros ajenos", () => {
  it("delete_transaction con el id de B → not_found; B conserva su movimiento", async () => {
    const r = await rpc(A, "delete_transaction", { p_request_id: uuid(), p_id: bTx, p_expected_version: "1" });
    expect([r.status, r.body.message]).toEqual([400, "not_found"]);
    expect((await rpc(B, "get_snapshot")).body.transactions.map((t: { id: string }) => t.id)).toEqual([bTx]);
  });
  it("save_transaction de A con el UUID de un movimiento de B crea un registro PROPIO de A y no toca el de B", async () => {
    const r = await save(A, { id: bTx, type: "expense", date: today(), amount: 5, accountId: a.bank, categoryId: a.food });
    expect(r.status).toBe(200);
    const bSnap = (await rpc(B, "get_snapshot")).body;
    expect(bSnap.transactions).toEqual([expect.objectContaining({ id: bTx, amount: "999", accountId: b.bank })]);
  });
  it("editar con versión obsoleta → conflict", async () => {
    const r1 = await save(A, { id: aTx, type: "expense", date: today(), amount: 2000, accountId: a.bank, categoryId: a.food }, { expectedVersion: aTxVersion });
    expect(r1.status).toBe(200);
    const r2 = await save(A, { id: aTx, type: "expense", date: today(), amount: 3000, accountId: a.bank, categoryId: a.food }, { expectedVersion: aTxVersion });
    expect([r2.status, r2.body.message]).toEqual([400, "conflict"]);
  });
});

describe("12 · operaciones de usuarios distintos no se mezclan", () => {
  it("escrituras simultáneas de A y B quedan cada una en su espacio", async () => {
    const before = [(await rpc(A, "get_snapshot")).body.transactions.length, (await rpc(B, "get_snapshot")).body.transactions.length];
    await Promise.all(Array.from({ length: 6 }, (_, i) =>
      i % 2 ? save(A, { id: uuid(), type: "income", date: today(), amount: 100 + i, accountId: a.bank, categoryId: a.salary })
            : save(B, { id: uuid(), type: "income", date: today(), amount: 100 + i, accountId: b.bank, categoryId: b.salary })));
    const [sa, sb] = [(await rpc(A, "get_snapshot")).body, (await rpc(B, "get_snapshot")).body];
    expect([sa.transactions.length - before[0], sb.transactions.length - before[1]]).toEqual([3, 3]);
    expect(sa.transactions.every((t: { accountId: string }) => [a.bank, a.savings, a.ves].includes(t.accountId))).toBe(true);
    expect(sb.transactions.every((t: { accountId: string }) => [b.bank, b.savings, b.ves].includes(t.accountId))).toBe(true);
  });
});

// La puerta `kosmos_session_allowed()` (política restrictiva en cada tabla y `_require_user` en cada RPC) exige JWT válido Y sesión Kosmos viva
// (cabecera X-Kosmos-Session con el token cuyo SHA-256 está en kosmos_sessions) Y, con PIN activo, actividad en los últimos 5 minutos.
describe("13 · puerta de sesión Kosmos", () => {
  const account = (s: Session) => insert(s, "accounts", [{ id: uuid(), name: "Puerta", type: "bank", currency: "USD", opening_balance: 1 }]);
  const visible = async (s: Session) => ((await select(s, "accounts", "?select=id")).body as unknown[]).length;
  // get_snapshot es SECURITY INVOKER: sin sesión válida la política restrictiva lo deja VACÍO (200), sin filtrar nada. Las RPC de escritura (DEFINER) → 403.
  const snapshotAccounts = async (s: Session) => (await rpc(s, "get_snapshot")).body.accounts.length as number;
  const denied = async (s: Session) => {
    const r = await save(s, { id: uuid(), type: "expense", date: today(), amount: 1, accountId: uuid(), categoryId: uuid() });
    return [r.status, r.body.code, r.body.message];
  };

  it("JWT válido sin cabecera X-Kosmos-Session (o con la de otro usuario): 0 filas, escritura y RPC denegadas", async () => {
    const U = await signUp("gate-header");
    expect((await account(U)).status).toBe(201);
    expect(await visible(U)).toBe(1); // control: con cabecera sí ve su cuenta
    const bare = withoutSession(U);
    expect(await visible(bare)).toBe(0);
    expect((await account(bare)).status).toBe(403);
    expect(await snapshotAccounts(U)).toBe(1);
    expect(await snapshotAccounts(bare)).toBe(0);
    expect(await denied(bare)).toEqual([403, "42501", "not_authenticated"]);
    const foreign = await call(bare.token, "GET", "/accounts?select=id", undefined, { "X-Kosmos-Session": B.kosmos });
    expect(foreign.body).toEqual([]);
  });

  it("sesión revocada: deja de ver sus datos y de poder usar las RPC", async () => {
    const U = await signUp("gate-revoked");
    expect((await account(U)).status).toBe(201);
    expect(await visible(U)).toBe(1);
    await sql(`update public.kosmos_sessions set revoked_at = now() where user_id = '${U.id}'`);
    expect(await visible(U)).toBe(0);
    expect(await snapshotAccounts(U)).toBe(0);
    expect(await denied(U)).toEqual([403, "42501", "not_authenticated"]);
    expect((await account(U)).status).toBe(403);
  });

  it("PIN activo e inactividad de más de 5 minutos (bloqueado): sin acceso; a los 4 minutos aún lo hay", async () => {
    const U = await signUp("gate-pin");
    expect((await account(U)).status).toBe(201);
    await sql(`update public.kosmos_security_profiles set pin_hash = 'x' where user_id = '${U.id}'`);
    const idle = (min: number) => sql(`update public.kosmos_sessions set pin_last_activity = now() - interval '${min} minutes' where user_id = '${U.id}'`);
    await idle(4);
    expect(await visible(U)).toBe(1);
    await idle(6);
    expect(await visible(U)).toBe(0);
    expect(await snapshotAccounts(U)).toBe(0);
    expect(await denied(U)).toEqual([403, "42501", "not_authenticated"]);
    await idle(0); // desbloqueo: vuelve el acceso
    expect(await visible(U)).toBe(1);
  });
});
