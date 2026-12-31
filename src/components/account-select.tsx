"use client";

import * as React from "react";
import { InstitutionLogo } from "@/components/institution-logo";
import { NativeSelect } from "@/components/native-select";
import { detectInstitution } from "@/domain/institutions";
import type { Account } from "@/domain/types";
import { cn } from "@/lib/utils";

type Props = Omit<React.ComponentProps<"select">, "children"> & {
  accounts: Account[];
  /** Cuenta elegida: muestra su logo (si es un banco o plataforma reconocido) dentro del campo. */
  selectedId?: string;
  placeholder: string;
  withCurrency?: boolean;
};

/** Selector de cuentas con logos. Se usa igual que NativeSelect (también con `register`). */
export const AccountSelect = React.forwardRef<HTMLSelectElement, Props>(function AccountSelect(
  { accounts, selectedId, placeholder, withCurrency, className, onChange, ...props },
  ref,
) {
  // Sin `selectedId` (campo no controlado) recuerda lo último elegido.
  const [picked, setPicked] = React.useState(String(props.defaultValue ?? ""));
  const chosen = detectInstitution(accounts.find((a) => a.id === (selectedId ?? picked))?.name ?? "");
  return (
    <div className="relative">
      {chosen && <InstitutionLogo institution={chosen} className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-6 -translate-y-1/2 text-[0.5rem]" />}
      <NativeSelect
        ref={ref}
        className={cn(chosen && "pl-11", className)}
        onChange={(e) => {
          setPicked(e.target.value);
          onChange?.(e);
        }}
        {...props}
      >
        <option value="">{placeholder}</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id} data-brand={detectInstitution(a.name)?.id}>
            {a.name}
            {withCurrency ? ` (${a.currency})` : ""}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
});
