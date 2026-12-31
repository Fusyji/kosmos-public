import type { Metadata } from "next";
import { PreviewApp } from "@/modules/preview/preview-app";

export const metadata: Metadata = {
  title: "Kosmos · Vista previa",
  description: "Explora Kosmos con datos de ejemplo, sin crear una cuenta.",
};

// Pública y sin servidor: solo datos ficticios en el navegador. No toca sesión ni /api/finance.
export default function Page() {
  return <PreviewApp />;
}
