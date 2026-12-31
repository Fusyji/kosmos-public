// Levanta Postgres (imagen de Supabase) + PostgREST DESECHABLES, aplica las migraciones y lo destruye todo al terminar.
// Límites: Postgres 1 GB, PostgREST 256 MB, un contenedor de cada uno, red propia y puerto aleatorio solo en 127.0.0.1.
// Nunca usa puertos fijos ni toca contenedores ajenos (solo los que llevan la etiqueta kosmos-it y el nombre kosmos-it-*).
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const cli = process.env.CONTAINER_CLI ?? "docker";
const PG_IMAGE = process.env.KOSMOS_IT_PG_IMAGE ?? "public.ecr.aws/supabase/postgres:17.11.0.011";
const REST_IMAGE = process.env.KOSMOS_IT_REST_IMAGE ?? "public.ecr.aws/supabase/postgrest:v16.5";
const migrationsDir = process.env.KOSMOS_IT_MIGRATIONS_DIR ?? path.resolve(import.meta.dirname, "../../migrations");
const tag = `kosmos-it-${process.pid}`;
const net = tag;
const pg = `${tag}-pg`;
const rest = `${tag}-rest`;

const run = (args: string[], input?: string) => execFileSync(cli, args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] }).trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function teardown() {
  for (const args of [["rm", "-f", pg, rest], ["network", "rm", net]]) spawnSync(cli, args, { stdio: "ignore" });
}

/** Restos de ejecuciones muertas (el proceso dueño ya no existe): solo contenedores y redes con nuestra etiqueta. */
function sweepStale() {
  const alive = (pid: string) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
  for (const name of run(["ps", "-a", "--filter", "label=kosmos-it", "--format", "{{.Names}}"]).split("\n").filter(Boolean)) {
    const pid = /^kosmos-it-(\d+)-/.exec(name)?.[1];
    if (pid && !alive(pid)) spawnSync(cli, ["rm", "-f", name], { stdio: "ignore" });
  }
  for (const name of run(["network", "ls", "--filter", "label=kosmos-it", "--format", "{{.Name}}"]).split("\n").filter(Boolean)) {
    const pid = /^kosmos-it-(\d+)$/.exec(name)?.[1];
    if (pid && !alive(pid)) spawnSync(cli, ["network", "rm", name], { stdio: "ignore" });
  }
}

export default async function setup() {
  // Guardas ANTES de abrir ningún contenedor.
  if (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) throw new Error("ABORTADO: hay una URL de Supabase definida; este arnés solo usa contenedores locales");
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  if (!files.length) throw new Error(`Sin migraciones en ${migrationsDir}`);

  process.on("exit", teardown);
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { teardown(); process.exit(1); });
  sweepStale();

  const dbPass = randomBytes(12).toString("hex");
  const jwtSecret = randomBytes(32).toString("hex");
  run(["network", "create", "--label", "kosmos-it=1", net]);
  run(["run", "-d", "--name", pg, "--label", "kosmos-it=1", "--network", net, "--memory", "1g", "--memory-swap", "1g", "--cpus", "2",
    "-e", `POSTGRES_PASSWORD=${dbPass}`, PG_IMAGE, "postgres", "-c", "listen_addresses=*", "-c", "fsync=off", "-c", "shared_buffers=128MB", "-c", "max_connections=50"]);
  for (let i = 0; ; i++) {
    if (spawnSync(cli, ["exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]).status === 0) break;
    if (i > 60) throw new Error("Postgres no arrancó");
    await sleep(1000);
  }
  await sleep(2000); // el entrypoint de la imagen reinicia una vez tras sus scripts de inicio
  const psql = (input: string, ...extra: string[]) => run(["exec", "-i", pg, "psql", "-h", "127.0.0.1", "-U", extra.includes("--super") ? "supabase_admin" : "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-X", "-q", ...extra.filter((a) => a !== "--super")], input);
  // La imagen trae el esquema `auth` previo a las migraciones de GoTrue (que no corre aquí): faltan `auth.users.is_anonymous` (lo leen las RPC)
  // y `auth.uid()` lee solo el GUC antiguo `request.jwt.claim.sub`, mientras PostgREST publica `request.jwt.claims`. Se iguala a Supabase actual.
  psql(`alter table auth.users add column if not exists is_anonymous boolean not null default false;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;`, "--super");
  for (const f of files) {
    try { psql(readFileSync(path.join(migrationsDir, f), "utf8"), "--single-transaction"); }
    catch (e) { throw new Error(`Migración ${f} falló: ${(e as { stderr?: string }).stderr ?? e}`); }
  }
  // Solo del arnés (no es una migración): PostgREST entra como `authenticator`. `kosmos_it_admin` hace de project_admin de InsForge (dueño): BYPASSRLS, DML y
  // EXECUTE solo de fx_insert_rate (para probar que se rechaza por sí misma a un administrador sin sub); más EXECUTE ocultaría al caché de PostgREST qué funciones están cerradas. `postgres` no sirve: ya es miembro de `authenticator`.
  psql(`alter role authenticator with password '${dbPass}';
    create role kosmos_it_admin nologin bypassrls; grant kosmos_it_admin to authenticator;
    grant usage on schema public to kosmos_it_admin; grant all on all tables in schema public to kosmos_it_admin;
    grant execute on function public.fx_insert_rate(text, text, text, text) to kosmos_it_admin;`, "--super");

  run(["run", "-d", "--name", rest, "--label", "kosmos-it=1", "--network", net, "--memory", "256m", "--memory-swap", "256m", "-p", "127.0.0.1::3000",
    "-e", `PGRST_DB_URI=postgres://authenticator:${dbPass}@${pg}:5432/postgres`, "-e", "PGRST_DB_SCHEMAS=public", "-e", "PGRST_DB_ANON_ROLE=anon",
    "-e", `PGRST_JWT_SECRET=${jwtSecret}`, REST_IMAGE]);
  const port = run(["port", rest, "3000/tcp"]).split("\n")[0].split(":").pop()!;
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(url + "/")).status !== 503) break; } catch { /* aún no escucha */ }
    if (i > 60) throw new Error(`PostgREST no arrancó:\n${run(["logs", rest])}`);
    await sleep(500);
  }
  Object.assign(process.env, { KOSMOS_IT_URL: url, KOSMOS_IT_PG: pg, KOSMOS_IT_JWT_SECRET: jwtSecret });
  return teardown;
}
