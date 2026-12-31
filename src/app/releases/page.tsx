import Link from "next/link";
import { RELEASES } from "@/lib/releases";
import { buttonVariants } from "@/components/ui/button";
import { BrandMark } from "@/components/brand-mark";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Notas de versión · Kosmos" };

export default function ReleasesPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-3xl space-y-8 px-4 py-12 sm:px-8">
      <Link href="/login" className="inline-flex items-center gap-2 font-medium"><BrandMark /> Kosmos</Link>
      <header className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">Notas de versión</h1>
        <p className="text-muted-foreground">Novedades y actualizaciones de Kosmos.</p>
      </header>
      {RELEASES.map((release) => (
        <Card key={release.version}>
          <CardHeader>
            <p className="text-sm text-muted-foreground">Versión web {release.version} · <time dateTime={release.date}>{release.date.split("-").reverse().join("/")}</time></p>
            <CardTitle>{release.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-3 pl-5 text-sm">{release.notes.map((note) => <li key={note}>{note}</li>)}</ul>
          </CardContent>
        </Card>
      ))}
      <p className="text-sm text-muted-foreground">Histórico: la app Android apuntaba al despliegue retirado el 28/12/2026 y ya no se ofrece para descargar.</p>
      <Link href="/login" className={buttonVariants({ variant: "outline" })}>Volver al inicio de sesión</Link>
    </main>
  );
}
