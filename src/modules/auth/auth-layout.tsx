import type { ReactNode } from "react";
import { PiggyBank, ShieldCheck, TrendingUp } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { ThemeToggle } from "@/components/theme-toggle";

export function AuthLayout({
  eyebrow,
  title,
  description,
  children,
  footnote,
  bare = false,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  footnote?: ReactNode;
  /** Sin columna de marca: solo la tarjeta del formulario (pantalla de bloqueo). */
  bare?: boolean;
}) {
  return (
    <div className="flex min-h-dvh bg-background">
      {/* Columna de marca (solo escritorio) */}
      {!bare && <aside
        aria-label="Presentación de Kosmos"
        className="relative isolate hidden w-[46%] flex-col justify-between overflow-hidden bg-linear-to-b from-primary-soft to-background p-10 lg:flex xl:p-14"
      >
        <div className="relative flex w-fit items-center gap-2.5 rounded-full bg-card py-2 pr-5 pl-2 shadow-sm">
          <span className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary">
            <BrandMark className="size-5 text-foreground" />
          </span>
          <span className="font-heading text-xl font-bold tracking-tight">Kosmos</span>
        </div>

        <div className="relative my-12 max-w-md space-y-6 rounded-3xl bg-card p-7">
          <p className="text-xs font-semibold tracking-[0.18em] text-foreground uppercase">
            {eyebrow}
          </p>
          <h2 className="text-4xl leading-[1.1] font-bold tracking-tight text-balance xl:text-5xl">
            {title}
          </h2>
          <p className="text-base leading-relaxed text-muted-foreground">
            {description}
          </p>
          <ul className="space-y-4 pt-2 text-sm">
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden />
              <span>
                <strong className="font-semibold">Tus finanzas, a tu alcance.</strong>{" "}
                Consulta tus cuentas y movimientos desde un solo lugar.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <PiggyBank className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden />
              <span>
                <strong className="font-semibold">Control total.</strong>{" "}
                Cuentas, presupuestos y movimientos en un solo lugar.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <TrendingUp className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden />
              <span>
                <strong className="font-semibold">Visión clara.</strong>{" "}
                Estadísticas e inversiones de un vistazo.
              </span>
            </li>
          </ul>
        </div>

        <p className="relative w-fit rounded-full bg-card px-4 py-2.5 text-xs text-muted-foreground shadow-sm">
          Tu espacio para organizar tus finanzas personales.
        </p>
      </aside>}

      {/* Columna del formulario */}
      <main className="relative flex min-w-0 flex-1 items-center justify-center px-5 py-10 sm:px-8 lg:py-12">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
          <ThemeToggle />
        </div>

        <div className="w-full max-w-[500px]">
          {/* Marca compacta (solo móvil/tablet) */}
          <div className={`mb-8 flex items-center justify-center gap-2 ${bare ? "" : "lg:hidden"}`}>
            <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary">
              <BrandMark className="size-5 text-foreground" />
            </span>
            <span className="font-heading text-lg font-bold tracking-tight">Kosmos</span>
          </div>

          <div className="rounded-3xl bg-card px-6 py-8 shadow-[0_8px_30px_-16px_color-mix(in_srgb,var(--foreground)_30%,transparent)] sm:px-10 sm:py-12">
            {children}
          </div>

          {footnote && (
            <p className="mt-6 text-center text-xs leading-relaxed text-muted-foreground">
              {footnote}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
