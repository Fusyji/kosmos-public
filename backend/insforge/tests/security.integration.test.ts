// Aislamiento entre usuarios y acceso anónimo con SESIONES REALES (rol authenticated / anon), nunca project_admin.
import { beforeAll, describe, expect, it } from "vitest";
import { ANON, call, patch, remove, rpc, select, signUp, today, uuid, type Session } from "./local-env";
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
    const r = await call(A.token, "POST", "/api/database/records/budgets", [{ id: uuid(), category_id: b.food, currency: "USD", limit: 100 }]);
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
    expect((await call(ANON, "POST", "/api/database/records/accounts", [{ id: uuid(), name: "x", type: "bank", currency: "USD", opening_balance: 0 }])).status).toBe(401);
  });
});

describe("9 · user_id no se puede fijar ni cambiar", () => {
  it("INSERT con user_id → denegado por privilegio de columna", async () => {
    const r = await call(A.token, "POST", "/api/database/records/accounts", [{ id: uuid(), user_id: B.id, name: "x", type: "bank", currency: "USD", opening_balance: 0 }]);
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
  it("auxiliares y triggers devuelven 403 para authenticated y 401 para anon", async () => {
    for (const fn of ["_check_position", "_require_user", "_parse_tx", "_begin_request", "_finish_request", "_affected_valuations", "_map_error", "_fail", "tg_touch_versioned"]) {
      // Rechazo por privilegio (401/403) o porque no es invocable por RPC (404); jamás 2xx.
      expect([401, 403, 404], fn).toContain((await rpc(A, fn, {})).status);
      expect([401, 404], fn).toContain((await rpc(anon, fn, {})).status);
    }
  });
  it("con la firma exacta, una auxiliar se rechaza por privilegio (403), no por no existir", async () => {
    const r = await rpc(A, "_check_position", { p_uid: B.id, p_inv: b.etf });
    expect([r.status, r.body.code]).toEqual([403, "42501"]);
    // 01A.2: `_parse_tx` y `tg_transaction_rate_check` quedaron SIN EXECUTE para
    // los roles cliente (solo las ejecuta `save_transaction` como dueño). Al no
    // tener EXECUTE, PostgREST ni siquiera los EXPONE a `authenticated`:
    // responden 404 (PGRST202, «no existe») — invisibles, no invocables.
    const p = await rpc(A, "_parse_tx", { p_uid: A.id, p_tx: {} });
    expect([p.status, p.body.code]).toEqual([404, "PGRST202"]);
    const t = await rpc(A, "tg_transaction_rate_check", {});
    expect([t.status, t.body.code]).toEqual([404, "PGRST202"]);
  });
  it("DML directo sobre el libro mayor está denegado (solo RPC)", async () => {
    expect((await call(A.token, "POST", "/api/database/records/transactions", [{ id: uuid(), type: "expense", date: today(), amount: 1, account_id: a.bank, category_id: a.food }])).status).toBe(403);
    expect((await patch(A, "transactions", `?id=eq.${aTx}`, { amount: 1 })).status).toBe(403);
    expect((await remove(A, "transactions", `?id=eq.${aTx}`)).status).toBe(403);
    expect((await call(A.token, "POST", "/api/database/records/valuations", [{ investment_id: a.etf, date: today(), value: 1 }])).status).toBe(403);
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
