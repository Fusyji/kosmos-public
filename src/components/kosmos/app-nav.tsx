"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ArrowLeftRight, BarChart3, Bitcoin, Ellipsis, LayoutDashboard, PiggyBank, Settings, Sparkles, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { NewMovementMenu } from "@/components/kosmos/new-movement-menu";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string; short: string; icon: LucideIcon };

/** Destinos fijos de la barra inferior; el resto vive en el hub «Más». */
export const MAIN_NAV: Item[] = [
  { href: "/", label: "Resumen", short: "Resumen", icon: LayoutDashboard },
  { href: "/movimientos", label: "Movimientos", short: "Movim.", icon: ArrowLeftRight },
  { href: "/cuentas", label: "Cuentas", short: "Cuentas", icon: Wallet },
];

export const MORE_GROUPS: { title: string; items: Item[] }[] = [
  {
    title: "Dinero",
    items: [
      { href: "/inversiones", label: "Inversiones", short: "Inversión", icon: TrendingUp },
      { href: "/cripto", label: "Cripto", short: "Cripto", icon: Bitcoin },
    ],
  },
  {
    title: "Análisis",
    items: [
      { href: "/estadisticas", label: "Estadísticas", short: "Gráficos", icon: BarChart3 },
      { href: "/presupuestos", label: "Presupuestos", short: "Presup.", icon: PiggyBank },
      { href: "/asistente", label: "Asistente", short: "Asistente", icon: Sparkles },
    ],
  },
  { title: "Cuenta", items: [{ href: "/configuracion", label: "Configuración", short: "Ajustes", icon: Settings }] },
];

const MORE_ITEMS = MORE_GROUPS.flatMap((g) => g.items);

function useActive() {
  const path = usePathname();
  return (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
}

/** Barra inferior flotante de vidrio (móvil y tablet) con el botón flotante a su derecha. */
export function BottomNav({ showFab }: { showFab: boolean }) {
  const isActive = useActive();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreActive = MORE_ITEMS.some((i) => isActive(i.href));
  // El círculo activo rodea solo el icono (ancho fijo): con el texto dentro, «Resumen» (53 px) casi tocaba el borde
  // en pantallas de 360 px y los círculos variaban de tamaño según la palabra.
  const tab = "group/tab flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full px-0.5 py-1 text-[11px] leading-4 font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring";
  const pill = (active: boolean) => cn("grid h-8 w-12 place-items-center rounded-full transition-colors", active && "bg-surface-sunken");
  return (
    <>
      <nav
        aria-label="Principal (móvil)"
        data-tour="nav"
        data-keyboard-hide
        className={cn(
          "fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 z-30 grid h-16 grid-flow-col auto-cols-[minmax(max-content,1fr)] items-stretch gap-0.5 rounded-full bg-nav-glass p-1 shadow-[0_8px_24px_-10px_color-mix(in_srgb,var(--foreground)_40%,transparent)] ring-1 ring-foreground/5 lg:hidden",
          showFab ? "right-[5.25rem]" : "right-3",
        )}
      >
        {MAIN_NAV.map(({ href, label, short, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={isActive(href) ? "page" : undefined}
            className={cn(tab, isActive(href) ? "text-primary" : "text-muted-foreground")}
          >
            <span className={pill(isActive(href))}><Icon className="size-[22px]" strokeWidth={isActive(href) ? 2.25 : 1.75} aria-hidden /></span>
            <span className="whitespace-nowrap">{short}</span>
          </Link>
        ))}
        <button
          type="button"
          aria-label="Más secciones"
          aria-haspopup="dialog"
          aria-current={moreActive ? "page" : undefined}
          onClick={() => setMoreOpen(true)}
          className={cn(tab, moreActive ? "text-primary" : "text-muted-foreground")}
        >
          <span className={pill(moreActive)}><Ellipsis className="size-[22px]" strokeWidth={moreActive ? 2.25 : 1.75} aria-hidden /></span>
          <span>Más</span>
        </button>
      </nav>
      {showFab && <NewMovementMenu variant="fab" />}
      <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Más secciones</DialogTitle>
            <DialogDescription>El resto de KOSMOS, a un toque.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-5">
            {MORE_GROUPS.map((group) => (
              <section key={group.title} aria-label={group.title}>
                <h3 className="mb-2 font-sans text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">{group.title}</h3>
                <ul className="grid grid-cols-3 gap-2">
                  {group.items.map(({ href, label, icon: Icon }) => (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={isActive(href) ? "page" : undefined}
                        onClick={() => setMoreOpen(false)}
                        className={cn(
                          "flex min-h-16 flex-col items-center justify-center gap-1 rounded-[1.125rem] px-1 py-2 text-center text-xs font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring",
                          isActive(href) ? "bg-primary-soft text-foreground" : "bg-surface-sunken hover:bg-muted",
                        )}
                      >
                        <Icon className={cn("size-6", isActive(href) && "text-primary")} aria-hidden />
                        <span className="max-w-full truncate">{label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Barra lateral de escritorio (≥1024 px): mismos destinos y el botón «Nuevo movimiento». */
export function Sidebar({ authenticated, showNew }: { authenticated: boolean; showNew: boolean }) {
  const isActive = useActive();
  return (
    <aside className="hidden w-62 shrink-0 lg:block">
      <div className="sticky top-0 flex h-dvh flex-col gap-6 overflow-y-auto px-4 py-6">
        <div className="flex items-center gap-2.5 px-2 font-heading text-xl font-bold tracking-tight">
          <BrandMark className="size-5 text-foreground" />
          <span>Kosmos</span>
          <Badge variant="outline">{authenticated ? "Autenticado" : "Demo"}</Badge>
        </div>
        {showNew && <NewMovementMenu variant="sidebar" />}
        <nav aria-label="Principal" data-tour="nav" className="grid gap-1">
          {[...MAIN_NAV, ...MORE_ITEMS].map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-full px-4 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring",
                isActive(href) ? "bg-primary-soft font-semibold text-foreground" : "text-muted-foreground",
              )}
            >
              <Icon className={cn("size-5", isActive(href) && "text-primary")} aria-hidden /> {label}
            </Link>
          ))}
        </nav>
      </div>
    </aside>
  );
}
