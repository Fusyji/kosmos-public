"use client";

import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftRight, BarChart3, FlaskConical, LayoutDashboard, Wallet, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { BrandMark } from "@/components/brand-mark";
import { NewMovementMenu } from "@/components/kosmos/new-movement-menu";
import { SegmentedControl } from "@/components/kosmos/segmented-control";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { AccountsView } from "@/modules/accounts/accounts-view";
import { DashboardView } from "@/modules/dashboard/dashboard-view";
import { DataProvider, useDataState } from "@/modules/data/data-provider";
import { StatisticsView } from "@/modules/statistics/statistics-view";
import { TransactionsView } from "@/modules/transactions/transactions-view";

const TABS = [
  { value: "resumen", label: "Resumen", path: "/", icon: LayoutDashboard, view: <DashboardView /> },
  { value: "movimientos", label: "Movimientos", path: "/movimientos", icon: ArrowLeftRight, view: <TransactionsView /> },
  { value: "cuentas", label: "Cuentas", path: "/cuentas", icon: Wallet, view: <AccountsView /> },
  { value: "estadisticas", label: "Estadísticas", path: "/estadisticas", icon: BarChart3, view: <StatisticsView /> },
] as const satisfies readonly { value: string; label: string; path: string; icon: LucideIcon; view: ReactNode }[];
type Tab = (typeof TABS)[number]["value"];

function Explorer() {
  const [tab, setTab] = useState<Tab>("resumen");
  const top = useRef<HTMLDivElement>(null);
  const ready = useDataState().state === "ready";
  const go = (next: Tab) => { setTab(next); top.current?.scrollIntoView({ block: "start" }); };

  // Las pantallas reales enlazan a rutas privadas (/cuentas, /configuracion…): aquí no se sale de la vista previa.
  const keepInside = (event: MouseEvent) => {
    const a = (event.target as Element).closest("a[href^='/']");
    if (!a) return;
    event.preventDefault();
    const target = TABS.find((t) => t.path === new URL((a as HTMLAnchorElement).href).pathname);
    if (target) go(target.value);
    else toast.info("Esa sección está disponible al crear tu cuenta.");
  };

  return (
    <div className="min-h-dvh">
      <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 bg-premium-from px-4 py-2.5 text-center text-xs font-medium text-premium-foreground">
        <span className="inline-flex items-center gap-2"><FlaskConical className="size-3.5 shrink-0" aria-hidden />VISTA PREVIA · datos de ejemplo; los cambios solo viven en esta pestaña</span>
      </div>
      <header className="mx-auto flex h-[72px] max-w-[1200px] items-center justify-between gap-2 px-4 sm:px-8">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 font-heading text-xl font-bold tracking-tight">
          <BrandMark className="size-5 text-foreground" />
          <span className="max-[419px]:sr-only">Kosmos</span>
        </Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/login" className={buttonVariants({ variant: "outline", size: "sm" })}>Ingresar</Link>
          <Link href="/registro" className={buttonVariants({ size: "sm" })}>Crear cuenta</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1200px] px-4 pt-2 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-8 lg:pb-16">
        <div ref={top} className="flex scroll-mt-2 items-center gap-3">
          <SegmentedControl
            label="Secciones de la vista previa"
            value={tab}
            onChange={go}
            className="flex-1 lg:max-w-xl"
            options={TABS.map(({ value, label, icon: Icon }) => ({
              value,
              ariaLabel: label,
              label: <><Icon aria-hidden /><span className="max-[479px]:hidden">{label}</span></>,
            }))}
          />
          {ready && <div className="hidden w-56 lg:block"><NewMovementMenu variant="sidebar" /></div>}
        </div>
        <div className="pt-6" onClickCapture={keepInside}>{TABS.find((t) => t.value === tab)!.view}</div>
      </main>
      {ready && <NewMovementMenu variant="fab" />}
    </div>
  );
}

export function PreviewApp() {
  return <DataProvider preview><Explorer /></DataProvider>;
}
