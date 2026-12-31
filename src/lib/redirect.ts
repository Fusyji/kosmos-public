export function sanitizeRedirect(url: string | null | undefined): string {
  if (!url) return "/";
  if (
    !url.startsWith("/") ||
    url.startsWith("//") ||
    url.includes("://") ||
    url.includes("\\")
  ) {
    return "/";
  }
  const [pathname] = url.split("?");
  const allowed = [
    "/",
    "/movimientos",
    "/cuentas",
    "/inversiones",
    "/estadisticas",
    "/presupuestos",
    "/configuracion",
  ];
  return allowed.includes(pathname) ? url : "/";
}
