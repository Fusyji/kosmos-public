// Importa los usuarios de un respaldo de InsForge (auth-users-*.json) a Supabase con su MISMO id y hash bcrypt
// (admin.createUser + password_hash: GoTrue crea también la identidad de correo). No toca la contraseña de nadie ni envía correos.
// Uso: node --env-file=.env.local backend/supabase/scripts/import-users.mjs <auth-users.json> [--apply]
// Sin --apply solo muestra qué haría. Los usuarios que ya existen (mismo id o correo) se saltan: se puede repetir sin riesgo.
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";

const [file, flag] = process.argv.slice(2);
if (!file) { console.error("Falta el archivo auth-users-*.json"); process.exit(2); }
const apply = flag === "--apply";
const users = JSON.parse(readFileSync(file, "utf8"));
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: existing, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
if (listError) { console.error("No se pudo listar:", listError.message); process.exit(1); }
const have = new Set(existing.users.flatMap((u) => [u.id, u.email]));
let made = 0, skipped = 0, failed = 0;
for (const u of users) {
  if (!/^\$2[aby]\$/.test(u.password ?? "")) { console.log(`FALLO ${u.email}: sin hash bcrypt`); failed++; continue; }
  if (have.has(u.id) || have.has(u.email)) { console.log(`salta ${u.email} (ya existe)`); skipped++; continue; }
  if (!apply) { console.log(`crearía ${u.email} id=${u.id} verificado=${u.email_verified}`); made++; continue; }
  const { error } = await admin.auth.admin.createUser({
    id: u.id, email: u.email, password_hash: u.password, email_confirm: !!u.email_verified, user_metadata: u.profile ?? {},
  });
  if (error) { console.log(`FALLO ${u.email}: ${error.message}`); failed++; } else { console.log(`creado ${u.email}`); made++; }
}
console.log(`${apply ? "Creados" : "Se crearían"}: ${made} · saltados: ${skipped} · fallos: ${failed} · total: ${users.length}`);
process.exit(failed ? 1 : 0);
