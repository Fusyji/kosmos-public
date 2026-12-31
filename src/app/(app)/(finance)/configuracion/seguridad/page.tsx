import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getServerSession } from "@/lib/auth-server";
import { securityHash } from "@/lib/security-crypto";
import { APP_SESSION_COOKIE, LOGIN_DEVICE_COOKIE, TRUSTED_DEVICE_COOKIE, deviceRpc, loginDeviceRpc, securityEnabled, securityRpc, type SecurityProfile, type SecuritySession, type TrustedDevice } from "@/lib/security-store";
import { SecurityView } from "@/modules/settings/security-view";
import { Suspense } from "react";
import { connection } from "next/server";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Seguridad · Kosmos" };
// AUTH_SECURITY_ENABLED es un secreto de runtime (en Cloudflare no existe al compilar): no prerenderizar.
export const dynamic = "force-dynamic";

function BackToSettings() {
  return <Link href="/configuracion" className={buttonVariants({ variant: "outline", size: "lg" })}><ArrowLeft className="size-4" aria-hidden /> Volver a configuración</Link>;
}

async function SecurityContent() {
  if (!securityEnabled()) {
    return <div className="space-y-4"><h1 className="text-2xl font-semibold">Seguridad</h1><p>La gestión de sesiones y MFA requiere activación del servidor. No está disponible en este despliegue.</p><BackToSettings /></div>;
  }
  await connection();
  const { user } = await getServerSession();
  if (!user) redirect("/login");
  let data: { enabled: boolean; pinEnabled: boolean; sessions: (SecuritySession & { current: boolean })[]; devices: TrustedDevice[]; loginDevices: TrustedDevice[] } | null = null;
  try {
    const token = (await cookies()).get(APP_SESSION_COOKIE)?.value ?? "";
    const deviceToken = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value;
    const loginToken = (await cookies()).get(LOGIN_DEVICE_COOKIE)?.value;
    const [profile, sessions, devices, loginDevices] = await Promise.all([
      securityRpc<SecurityProfile>("profile", user.id),
      securityRpc<(SecuritySession & { current: boolean })[]>("sessions", user.id, { current_hash: securityHash(token) }),
      deviceRpc<TrustedDevice[]>("list", user.id, { token_hash: deviceToken ? securityHash(deviceToken) : "" }),
      // Si la migración de dispositivos aún no está aplicada, la página sigue funcionando sin esta lista.
      loginDeviceRpc<TrustedDevice[]>("list", user.id, { token_hash: loginToken ? securityHash(loginToken) : "" }).catch(() => [] as TrustedDevice[]),
    ]);
    data = { enabled: !!profile.secret, pinEnabled: !!profile.pin_hash, sessions, devices, loginDevices };
  } catch { /* El error público no contiene detalles del backend. */ }
  if (!data) return <div role="alert" className="space-y-4"><h1 className="text-2xl font-semibold">Seguridad</h1><p>No pudimos consultar la seguridad de tu cuenta. Inténtalo más tarde.</p><BackToSettings /></div>;
  return <SecurityView {...data} email={user.email ?? ""} />;
}

export default function SecurityPage() {
  return <Suspense fallback={<p role="status">Consultando seguridad…</p>}><SecurityContent /></Suspense>;
}
