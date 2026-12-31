import type { Metadata } from "next";
import { connection } from "next/server";
import { LandingView } from "@/modules/landing/landing-view";
import { getServerSession } from "@/lib/auth-server";
import { isDemoDeployment } from "@/lib/auth-config";

export const metadata: Metadata = {
  title: "Kosmos · Tus finanzas, en perspectiva",
  description: "Organiza tus cuentas, registra tus movimientos y comprende tu dinero desde un solo lugar.",
  openGraph: {
    title: "Kosmos · Tus finanzas, en perspectiva",
    description: "Organiza tus cuentas, registra tus movimientos y comprende tu dinero desde un solo lugar.",
    type: "website",
  },
};

export default async function Home() {
  await connection();
  const { user } = await getServerSession();
  if (!user && !isDemoDeployment()) return <LandingView />;

  const [{ FinanceShell }, { DashboardView }] = await Promise.all([
    import("@/components/finance-shell"),
    import("@/modules/dashboard/dashboard-view"),
  ]);
  return <FinanceShell><DashboardView /></FinanceShell>;
}
