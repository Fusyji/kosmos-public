// Prueba REAL contra el proyecto de pruebas de Supabase con un usuario temporal que se borra al final.
// No envía correos (el usuario se crea ya confirmado con la API de administración). Lee .env.local:
//   node --env-file=.env.local backend/supabase/scripts/live-smoke.mjs
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";

const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: pub, SUPABASE_SECRET_KEY: secret } = process.env;
if (!url || !pub || !secret) throw new Error("Faltan SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY / SUPABASE_SECRET_KEY");
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, secret, opts);
const email = `smoke-${randomBytes(4).toString("hex")}@kosmos-test.invalid`;
const password = `Prueba-${randomBytes(6).toString("hex")}`;
let userId; let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "OK   " : "FALLA"} ${name}${ok ? "" : ` — ${detail}`}`); if (!ok) failed++; };
const rpcSvc = async (fn, args) => (await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: secret, "Content-Type": "application/json" }, body: JSON.stringify(args) }));

try {
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  check("crear usuario temporal (API de administración)", !created.error, created.error?.message);
  userId = created.data.user.id;

  const pubClient = createClient(url, pub, opts);
  const login = await pubClient.auth.signInWithPassword({ email, password });
  check("signInWithPassword devuelve sesión y correo verificado", !!login.data.session && !!login.data.user?.email_confirmed_at, login.error?.message);
  const access = login.data.session.access_token;
  const claims = JSON.parse(Buffer.from(access.split(".")[1], "base64url").toString());
  check("el JWT tiene rol authenticated, sub = usuario y exp", claims.role === "authenticated" && claims.sub === userId && claims.exp > Date.now() / 1000);

  const bad = await createClient(url, pub, opts).auth.signInWithPassword({ email, password: "incorrecta" });
  check("contraseña incorrecta → 400 sin sesión", bad.error?.status === 400 && !bad.data.session, `status ${bad.error?.status}`);

  const byToken = await createClient(url, pub, opts).auth.getUser(access);
  check("getUser(token) valida en Auth y devuelve el mismo usuario", byToken.data.user?.id === userId, byToken.error?.message);

  // Datos con la identidad del usuario (RLS): sin prueba de sesión de la app el acceso debe estar cerrado o vacío.
  const userClient = createClient(url, pub, { ...opts, global: { headers: { Authorization: `Bearer ${access}` } } });
  const accounts = await userClient.from("accounts").select("id");
  check("el usuario lee sus cuentas con su JWT (lista vacía, sin error)", !accounts.error && accounts.data.length === 0, accounts.error?.message);
  const snap = await userClient.rpc("get_snapshot");
  console.log(`INFO get_snapshot sin cabecera X-Kosmos-Session: ${snap.error ? `${snap.error.code} ${snap.error.message}` : "respondió datos"}`);

  // Puerta de la base (RLS + kosmos_session_allowed): con datos reales, el JWT solo NO basta; hace falta la prueba de sesión de la app.
  const proof = randomBytes(32).toString("hex");
  await admin.from("kosmos_security_profiles").insert([{ user_id: userId }]);
  const sess = await admin.from("kosmos_sessions").insert([{ user_id: userId, token_hash: createHash("sha256").update(proof).digest("hex"), user_agent: "smoke" }]);
  check("preparar la sesión de la app", !sess.error, sess.error?.message);
  const asClient = (header) => createClient(url, pub, { ...opts, global: { headers: { Authorization: `Bearer ${access}`, "X-Kosmos-Session": header } } });
  const blocked = await userClient.from("accounts").insert([{ id: crypto.randomUUID(), name: "Sin prueba", type: "bank", currency: "USD", opening_balance: 1 }]);
  check("INSERT con JWT pero SIN prueba de sesión: rechazado por RLS", !!blocked.error, "se permitió");
  const acct = await asClient(proof).from("accounts").insert([{ id: crypto.randomUUID(), name: "Cuenta de prueba", type: "bank", currency: "USD", opening_balance: 100 }]).select("id");
  check("INSERT con JWT + prueba de sesión válida", !acct.error && acct.data?.length === 1, acct.error?.message);
  const noProof = await userClient.from("accounts").select("id");
  check("SELECT con JWT pero SIN prueba de sesión: 0 cuentas (puerta cerrada)", !noProof.error && noProof.data.length === 0, `${noProof.data?.length}`);
  const wrongProof = await asClient(randomBytes(32).toString("hex")).from("accounts").select("id");
  check("con prueba de sesión falsa: 0 cuentas", !wrongProof.error && wrongProof.data.length === 0, `${wrongProof.data?.length}`);
  const withProof = await asClient(proof).from("accounts").select("id");
  check("con JWT + prueba de sesión válida: ve su cuenta", !withProof.error && withProof.data.length === 1, withProof.error?.message ?? `${withProof.data?.length}`);
  const snapProof = await asClient(proof).rpc("get_snapshot");
  check("get_snapshot con prueba válida incluye la cuenta", !snapProof.error && JSON.stringify(snapProof.data).includes("Cuenta de prueba"), snapProof.error?.message);

  const refreshed = await createClient(url, pub, opts).auth.refreshSession({ refresh_token: login.data.session.refresh_token });
  check("refreshSession devuelve un access token nuevo", !!refreshed.data.session?.access_token, refreshed.error?.message);

  // RPC de seguridad con la clave secreta: la sesión de la app se crea con el secreto del servidor, nunca con el JWT del usuario.
  const hash = createHash("sha256").update(randomBytes(16)).digest("hex");
  const pinStatus = await (await rpcSvc("kosmos_pin", { operation: "status", subject: null, payload: { token_hash: hash } })).json();
  check("kosmos_pin status con la clave secreta", pinStatus.valid === false, JSON.stringify(pinStatus));
  const asUser = await userClient.rpc("kosmos_pin", { operation: "status", subject: null, payload: { token_hash: hash } });
  check("el JWT del usuario NO puede llamar a kosmos_pin", !!asUser.error, "respondió");

  // Dispositivo de confianza + disparador de cambio de contraseña (carryover del Sprint 1).
  const dev = "a".repeat(64);
  const enrolled = await (await rpcSvc("kosmos_login_device", { operation: "enroll", subject: userId, payload: { token_hash: dev, user_agent: "smoke" } })).json();
  const verified = await (await rpcSvc("kosmos_login_device", { operation: "verify", subject: userId, payload: { token_hash: dev } })).json();
  check("el dispositivo de confianza se registra y verifica", enrolled === true && verified === true, `${enrolled}/${verified}`);
  const upd = await admin.auth.admin.updateUserById(userId, { password: `${password}-nueva` });
  check("cambiar la contraseña (Auth)", !upd.error, upd.error?.message);
  const after = await (await rpcSvc("kosmos_login_device", { operation: "verify", subject: userId, payload: { token_hash: dev } })).json();
  check("cambiar la contraseña invalida los dispositivos de confianza (disparador en auth.users)", after === false, String(after));

  // Cierre de sesión local: no debe revocar otras sesiones.
  const s1 = await createClient(url, pub, opts).auth.signInWithPassword({ email, password: `${password}-nueva` });
  const s2 = await createClient(url, pub, opts).auth.signInWithPassword({ email, password: `${password}-nueva` });
  const c1 = createClient(url, pub, opts);
  await c1.auth.setSession({ access_token: s1.data.session.access_token, refresh_token: s1.data.session.refresh_token });
  await c1.auth.signOut({ scope: "local" });
  const stillThere = await createClient(url, pub, opts).auth.refreshSession({ refresh_token: s2.data.session.refresh_token });
  const revoked = await createClient(url, pub, opts).auth.refreshSession({ refresh_token: s1.data.session.refresh_token });
  check("signOut local revoca esa sesión y NO la otra", !!stillThere.data.session && !!revoked.error, `otra=${!!stillThere.data.session} propia_revocada=${!!revoked.error}`);

  const fx = await fetch(`${url}/rest/v1/fx_rates?select=id&limit=1`, { headers: { apikey: secret } });
  console.log(`INFO fx_rates con clave secreta: HTTP ${fx.status} (200 tras aplicar 20261120000200; 403 antes)`);
} finally {
  if (userId) { const del = await admin.auth.admin.deleteUser(userId); console.log(del.error ? `AVISO: no se pudo borrar el usuario temporal ${email}: ${del.error.message}` : "Usuario temporal borrado."); }
}
process.exit(failed ? 1 : 0);
