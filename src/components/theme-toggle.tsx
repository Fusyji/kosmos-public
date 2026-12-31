"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  // Ambos iconos se renderizan y CSS elige cuál ver: evita desajuste de hidratación.
  return (
    <Button variant="ghost" size="icon" className="bg-card shadow-sm" aria-label="Cambiar entre modo claro y oscuro" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      <Sun className="hidden dark:block" />
      <Moon className="dark:hidden" />
    </Button>
  );
}
