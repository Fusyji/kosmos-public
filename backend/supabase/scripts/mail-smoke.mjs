// Prueba real de correos (SMTP Resend + plantillas con {{ .Token }}) contra el proyecto de pruebas.
// Uso: node --env-file=.env.local <este archivo> <paso> [codigo]
// Pasos: signup | verify-signup <c> | login | verify-login <c> | recovery | verify-recovery <c> | cleanup
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const STATE = join(tmpdir(), "kosmos-mail-smoke-state.json");
const EMAIL = "admin@example.com";
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const anon = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, opts);
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, opts);
const [step, code] = process.argv.slice(2);
const load = () => JSON.parse(readFileSync(STATE, "utf8"));
const save = (s) => writeFileSync(STATE, JSON.stringify(s), { mode: 0o600 });
const ok = (m) => console.log("OK   " + m);
const bad = (m, e) => { console.log("FALLO " + m + (e ? ": " + (e.message ?? e) + (e.status ? " (HTTP " + e.status + ")" : "") : "")); process.exitCode = 1; };

if (step === "signup") {
  const list = await admin.auth.admin.listUsers({ perPage: 200 });
  if (list.data?.users?.some((u) => u.email === EMAIL)) { bad("ya existe un usuario con ese correo; no se crea otro"); process.exit(1); }
  const password = randomBytes(18).toString("base64url") + "aA1!";
  const r = await anon.auth.signUp({ email: EMAIL, password });
  if (r.error) bad("signUp", r.error);
  else { save({ email: EMAIL, password, userId: r.data.user?.id }); ok("signUp enviado; identities=" + r.data.user?.identities?.length + ", sesión=" + !!r.data.session + " (esperado: sin sesión hasta verificar)"); }
} else if (step === "verify-signup") {
  const r = await anon.auth.verifyOtp({ email: EMAIL, token: code, type: "email" });
  r.error ? bad("verifyOtp signup", r.error) : ok("correo verificado; sesión=" + !!r.data.session + ", emailVerified=" + !!r.data.user?.email_confirmed_at);
} else if (step === "login") {
  const r = await anon.auth.signInWithOtp({ email: EMAIL, options: { shouldCreateUser: false } });
  r.error ? bad("signInWithOtp", r.error) : ok("código de acceso enviado");
} else if (step === "verify-login") {
  const r = await anon.auth.verifyOtp({ email: EMAIL, token: code, type: "email" });
  r.error ? bad("verifyOtp login", r.error) : ok("login por código OK; sesión=" + !!r.data.session + ", user=" + (r.data.user?.id === load().userId ? "el mismo" : "DISTINTO"));
} else if (step === "recovery") {
  const r = await anon.auth.resetPasswordForEmail(EMAIL);
  r.error ? bad("resetPasswordForEmail", r.error) : ok("código de recuperación enviado");
} else if (step === "verify-recovery") {
  const s = load();
  const v = await anon.auth.verifyOtp({ email: EMAIL, token: code, type: "recovery" });
  if (v.error) { bad("verifyOtp recovery", v.error); process.exit(1); }
  ok("código de recuperación válido; sesión=" + !!v.data.session);
  const newPass = randomBytes(18).toString("base64url") + "bB2!";
  const u = await anon.auth.updateUser({ password: newPass });
  if (u.error) { bad("updateUser (nueva contraseña)", u.error); process.exit(1); }
  const si = await createClient(process.env.SUPABASE_URL, process.env.SUPABASE_PUBLISHABLE_KEY, opts).auth.signInWithPassword({ email: EMAIL, password: newPass });
  si.error ? bad("login con la contraseña nueva", si.error) : ok("contraseña cambiada y login con la nueva OK");
  save({ ...s, password: newPass });
} else if (step === "cleanup") {
  if (!existsSync(STATE)) { console.log("sin estado; nada que borrar"); process.exit(0); }
  const { userId } = load();
  const d = await admin.auth.admin.deleteUser(userId);
  d.error ? bad("deleteUser", d.error) : ok("usuario temporal borrado");
  rmSync(STATE, { force: true });
} else console.log("paso desconocido");
