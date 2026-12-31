import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { AUTH_COOKIE_NAMES } from "@/lib/auth-config";
import { createSupabase } from "@/lib/supabase";
import { mapRepoError, repoHttpStatus, toRepoHttp } from "@/repositories/transport";
import { getServerSession } from "./auth-server";
import { APP_SESSION_COOKIE } from "./security-store";

/** Sesion exigida + cliente de Supabase con la identidad del usuario (nunca admin). */
export async function requireFinanceClient() {
  const { user } = await getServerSession();
  if (!user) {
    return { user: null as null, client: null as null };
  }
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(AUTH_COOKIE_NAMES.accessToken)?.value;
  const client = createSupabase({ accessToken, headers: { "X-Kosmos-Session": cookieStore.get(APP_SESSION_COOKIE)?.value ?? "" } });
  return { user, client };
}

export type FinanceClient = NonNullable<Awaited<ReturnType<typeof requireFinanceClient>>["client"]>;

/** Respuesta JSON de error sin filtrar tokens, SQL ni detalles internos. */
export function repoErrorResponse(error: unknown): NextResponse {
  const { status, code, message } = toRepoHttp(error);
  const repo = mapRepoError(status, code, message);
  return NextResponse.json({ error: repo.message, code: repo.code }, { status: repoHttpStatus(repo.code) });
}
