// Contrato del catálogo de PostgreSQL (pg_class / pg_policies / pg_proc) para TODAS las tablas y funciones de `public`.
// Una tabla o función nueva sin RLS, sin la política de sesión Kosmos o con EXECUTE a clientes rompe estas pruebas: hay que decidirlo a propósito.
import { describe, expect, it } from "vitest";
import { sql } from "./local-env";
import { GATED_TABLES } from "./seed";

const q = async <T>(query: string): Promise<T[]> => JSON.parse(await sql(`select coalesce(json_agg(t), '[]'::json) from (${query}) t`));

type Tbl = { name: string; rls: boolean; has_user_id: boolean; anon_any: boolean; auth_any: boolean; auth_write: boolean; auth_select: boolean };
type Pol = { tablename: string; policyname: string; permissive: string; roles: string; qual: string | null; with_check: string | null; cmd: string };
type Fn = { name: string; args: string; anon: boolean; auth: boolean; secdef: boolean; config: string | null };

const tables = await q<Tbl>(`select c.relname as name, c.relrowsecurity as rls,
  exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped) as has_user_id,
  has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon_any,
  has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as auth_any,
  has_table_privilege('authenticated', c.oid, 'insert,update,delete,truncate') as auth_write,
  has_table_privilege('authenticated', c.oid, 'select') as auth_select
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1`);
const policies = await q<Pol>(`select tablename, policyname, permissive, roles::text as roles, qual, with_check, cmd from pg_policies where schemaname = 'public'`);
const funcs = await q<Fn>(`select p.proname as name, pg_get_function_identity_arguments(p.oid) as args,
  has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth,
  p.prosecdef as secdef, p.proconfig::text as config from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' order by 1`);

// Texto canónico que normaliza pg_policies para las expresiones de las migraciones.
const SESSION_GATE = "( SELECT kosmos_session_allowed() AS kosmos_session_allowed)";
const OWN_ROW = "(user_id = ( SELECT auth.uid() AS uid))";
const DENIED = ["fx_sync_identity", "kosmos_auth_throttle"]; // sin user_id y sin ningún acceso para clientes
const SHARED = ["fx_rate_corrections", "fx_rates", ...DENIED]; // sin user_id: datos compartidos del servidor
const polsOf = (t: string) => policies.filter((p) => p.tablename === t);

it("el catálogo se leyó (hay tablas y funciones)", () => {
  expect(tables.length).toBeGreaterThanOrEqual(21);
  expect(funcs.length).toBeGreaterThanOrEqual(40);
});

describe.each(tables.map((t) => [t.name, t] as const))("tabla public.%s", (name, t) => {
  it("RLS activo y anon sin ningún privilegio", () => {
    expect(t.rls).toBe(true);
    expect(t.anon_any).toBe(false);
    expect(polsOf(name).some((p) => p.roles.includes("anon") && p.permissive === "PERMISSIVE")).toBe(false);
  });

  if (t.has_user_id && t.auth_any) {
    it("lleva la política RESTRICTIVA kosmos_session_required y su USING y WITH CHECK son EXACTAMENTE la llamada a kosmos_session_allowed() (sin or true ni equivalentes)", () => {
      const p = polsOf(name).find((x) => x.policyname === "kosmos_session_required");
      expect(p, "falta la política de sesión").toBeDefined();
      expect([p!.permissive, p!.roles, p!.cmd]).toEqual(["RESTRICTIVE", "{authenticated}", "ALL"]);
      expect(p!.qual, "using").toBe(SESSION_GATE);
      expect(p!.with_check, "with check no nulo").toBe(SESSION_GATE);
    });
    it("toda política permisiva es solo de authenticated y su using/with check son EXACTAMENTE user_id = auth.uid() (sin or true ni usos de otras columnas)", () => {
      const permissive = polsOf(name).filter((p) => p.permissive === "PERMISSIVE");
      expect(permissive.length).toBeGreaterThan(0);
      for (const p of permissive) {
        expect(p.roles, p.policyname).toBe("{authenticated}");
        const exprs = [p.qual, p.with_check].filter((e): e is string => e !== null);
        expect(exprs.length, `${p.policyname} sin expresión`).toBeGreaterThan(0);
        for (const expr of exprs) expect(expr, p.policyname).toBe(OWN_ROW);
        // INSERT solo with check; SELECT/DELETE solo using; UPDATE/ALL ambos: ningún lado puede faltar donde PostgreSQL lo evalúa.
        if (["INSERT", "UPDATE", "ALL"].includes(p.cmd)) expect(p.with_check, `${p.policyname} with check`).toBe(OWN_ROW);
        if (["SELECT", "UPDATE", "DELETE", "ALL"].includes(p.cmd)) expect(p.qual, `${p.policyname} using`).toBe(OWN_ROW);
      }
    });
    it("está en la lista de tablas protegidas de las pruebas (GATED_TABLES)", () => {
      expect(GATED_TABLES as readonly string[]).toContain(name);
    });
  } else if (t.has_user_id) {
    it("sin acceso de clientes: ningún privilegio para authenticated y política restrictiva deny_all_clients", () => {
      expect(t.auth_any).toBe(false);
      const pols = polsOf(name);
      expect(pols.map((p) => [p.policyname, p.permissive, p.roles, p.qual, p.with_check])).toEqual([["deny_all_clients", "RESTRICTIVE", "{anon,authenticated}", "false", "false"]]);
    });
  } else {
    it("tabla compartida conocida: solo lectura (o ningún acceso) para clientes y sin escritura", () => {
      expect(SHARED).toContain(name);
      expect(t.auth_write).toBe(false);
      if (DENIED.includes(name)) {
        expect(t.auth_any).toBe(false);
        expect(polsOf(name).map((p) => [p.policyname, p.permissive, p.qual, p.with_check])).toEqual([["deny_all_clients", "RESTRICTIVE", "false", "false"]]);
      } else {
        expect(polsOf(name).map((p) => [p.permissive, p.cmd, p.roles])).toEqual([["PERMISSIVE", "SELECT", "{authenticated}"]]);
      }
    });
  }
});

it("las tablas protegidas de las pruebas son exactamente las de usuario legibles por clientes", () => {
  const client = tables.filter((t) => t.has_user_id && t.auth_select).map((t) => t.name).sort();
  expect(client).toEqual([...GATED_TABLES].sort());
});

describe("funciones de public: EXECUTE para clientes", () => {
  // Lista cerrada y deliberada. `_tx_json` y `_valuation_json` solo dan formato a filas que el llamante ya ve (con RLS).
  const AUTHENTICATED = [
    "_tx_json", "_valuation_json", "add_valuation", "app_bootstrap", "delete_transaction", "fx_insert_rate", "get_snapshot",
    "get_snapshot_without_balance_adjustments", "kosmos_session_allowed", "pay_estimated_expense", "pending_income_snapshot", "reset_my_data",
    "save_transaction", "set_account_balance",
  ];
  it("anon no puede ejecutar NINGUNA función", () => {
    expect(funcs.filter((f) => f.anon).map((f) => f.name)).toEqual([]);
  });
  it("authenticated ejecuta exactamente la lista cerrada (ni kosmos_security/pin/device/login_device ni auxiliares ni triggers)", () => {
    expect(funcs.filter((f) => f.auth).map((f) => f.name).sort()).toEqual([...AUTHENTICATED].sort());
  });
  it("las funciones kosmos_* (reciben el UUID del sujeto) no las ejecuta ni anon ni authenticated", () => {
    const k = funcs.filter((f) => /^kosmos_(security|pin|device|login_device)$/.test(f.name));
    expect(k.map((f) => f.name).sort()).toEqual(["kosmos_device", "kosmos_login_device", "kosmos_pin", "kosmos_security"]);
    expect(k.filter((f) => f.anon || f.auth)).toEqual([]);
  });
  it("toda función SECURITY DEFINER fija search_path", () => {
    expect(funcs.filter((f) => f.secdef && !/search_path=/.test(f.config ?? "")).map((f) => f.name)).toEqual([]);
  });
});
