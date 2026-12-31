"use client";

import { ErrorState, PageSkeleton } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useActions, useDataState } from "@/modules/data/data-provider";

/** Muestra carga/error y solo renderiza `children` cuando los datos están listos. */
export function DataGate({ children }: { children: React.ReactNode }) {
  const state = useDataState();
  const { retryLoad } = useActions();
  if (state.state === "loading") return <PageSkeleton />;
  if (state.state === "error")
    return (
      <ErrorState
        title="No se pudieron cargar los datos"
        message={state.message}
        action={<Button onClick={() => retryLoad()}>Reintentar</Button>}
      />
    );
  return <>{children}</>;
}
