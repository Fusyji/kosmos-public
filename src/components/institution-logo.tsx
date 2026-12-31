import { cn } from "@/lib/utils";
import type { Institution } from "@/domain/institutions";

/** Binance y OKX tienen glifo propio (formas simples); el resto, iniciales sobre el color de la marca. */
function Glyph({ id }: { id: string }) {
  if (id === "binance")
    return (
      <svg viewBox="0 0 24 24" className="size-[62%]" fill="#1E2329" aria-hidden>
        {[[12, 12], [12, 5.2], [12, 18.8], [5.2, 12], [18.8, 12]].map(([x, y]) => (
          <polygon key={`${x}-${y}`} points={`${x},${y - 2.4} ${x + 2.4},${y} ${x},${y + 2.4} ${x - 2.4},${y}`} />
        ))}
      </svg>
    );
  if (id === "okx")
    return (
      <svg viewBox="0 0 24 24" className="size-[62%]" fill="#fff" aria-hidden>
        {[[3, 3], [15, 3], [9, 9], [3, 15], [15, 15]].map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="6" height="6" />
        ))}
      </svg>
    );
  return null;
}

/** Logo redondo de un banco o plataforma. Decorativo: el nombre ya va escrito al lado. */
export function InstitutionLogo({ institution, className }: { institution: Institution; className?: string }) {
  const hasGlyph = institution.id === "binance" || institution.id === "okx";
  const light = institution.id === "binance" || institution.id === "wise" || institution.id === "bybit";
  return (
    <span
      aria-hidden
      className={cn("grid size-10 shrink-0 place-items-center rounded-full text-[0.65rem] leading-none font-bold tracking-tight", className)}
      style={{ backgroundColor: institution.color, color: light ? "#1E2329" : "#fff" }}
    >
      {hasGlyph ? <Glyph id={institution.id} /> : institution.initials}
    </span>
  );
}
