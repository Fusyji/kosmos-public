import type { Metadata, Viewport } from "next";
import { Inter, Sora } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { UpdateNotice } from "@/components/update-notice";
import "./globals.css";

const sora = Sora({ variable: "--font-sora", weight: "variable", subsets: ["latin"], display: "swap" });
const inter = Inter({ variable: "--font-inter", weight: "variable", subsets: ["latin"], display: "swap" });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#421d24",
  interactiveWidget: "resizes-content",
};

export const metadata: Metadata = {
  title: "Kosmos · Finanzas personales",
  description: "Aplicación de gestión de finanzas personales, presupuestos, cuentas, inversiones y movimientos.",
  openGraph: {
    title: "Kosmos · Finanzas personales",
    description: "Aplicación de gestión de finanzas personales, presupuestos, cuentas, inversiones y movimientos.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" suppressHydrationWarning className={`${sora.variable} ${inter.variable} h-full antialiased`}>
      <head>
        {/* Aplica la paleta elegida antes de pintar (sin parpadeo). Los valores válidos están en domain/palettes.ts. */}
        <script dangerouslySetInnerHTML={{ __html: `try{var p=localStorage.getItem("kosmos:palette");if(/^(azul|rojo|verde|morado)$/.test(p))document.documentElement.setAttribute("data-palette",p)}catch(e){}` }} />
      </head>
      <body className="min-h-full">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <UpdateNotice />
          {children}
          <Toaster richColors position="top-center" />
        </ThemeProvider>
      </body>
    </html>
  );
}
