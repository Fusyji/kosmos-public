"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/**
 * Entrada OTP de 6 casillas (dígitos, pegar, teclado).
 * Componente visual compartido; cada flujo conserva su propia acción
 * de servidor y sus cookies (registro vs recuperación, separadas).
 */
export function OtpInput({
  hiddenName = "code",
  disabled = false,
  autoFocus = false,
}: {
  hiddenName?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (autoFocus) inputRefs.current[0]?.focus();
  }, [autoFocus]);

  const fillFrom = (clean: string) => {
    const pasteDigits = clean.slice(0, 6).split("");
    const next = ["", "", "", "", "", ""];
    pasteDigits.forEach((d, i) => {
      if (i < 6) next[i] = d;
    });
    setDigits(next);
    inputRefs.current[Math.min(pasteDigits.length, 5)]?.focus();
  };

  const handleChange = (index: number, value: string) => {
    const clean = value.replace(/\D/g, "");
    if (!clean) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }
    if (clean.length > 1) {
      fillFrom(clean);
      return;
    }
    const next = [...digits];
    next[index] = clean;
    setDigits(next);
    if (index < 5) inputRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      e.preventDefault();
      const next = [...digits];
      next[index - 1] = "";
      setDigits(next);
      inputRefs.current[index - 1]?.focus();
    }
    if (e.key === "ArrowLeft" && index > 0) inputRefs.current[index - 1]?.focus();
    if (e.key === "ArrowRight" && index < 5) inputRefs.current[index + 1]?.focus();
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (pasted.length === 6) {
      flushSync(() => fillFrom(pasted));
      inputRefs.current[0]?.form?.requestSubmit();
    } else if (pasted) fillFrom(pasted);
  };

  return (
    <>
      <input type="hidden" name={hiddenName} value={digits.join("")} />
      <div
        className="flex w-full justify-center gap-2 sm:gap-3"
        onPaste={handlePaste}
        role="group"
        aria-label="Código de verificación de 6 dígitos"
      >
        {digits.map((digit, i) => (
          <input
            key={i}
            ref={(el) => {
              inputRefs.current[i] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={1}
            autoComplete={i === 0 ? "one-time-code" : "off"}
            value={digit}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => handleChange(i, e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            disabled={disabled}
            aria-label={`Dígito ${i + 1} del código`}
            // Casillas flexibles (nunca más anchas que el espacio): seis casillas fijas de 48 px
            // desbordaban la tarjeta en pantallas de 375 px y el navegador móvil ampliaba/alejaba la página.
            className="h-12 w-0 min-w-0 max-w-12 flex-1 rounded-xl border border-input bg-background px-0 text-center text-xl font-semibold transition-all focus:border-primary focus:ring-2 focus:ring-ring focus:outline-none sm:h-14 sm:max-w-14 sm:text-2xl"
          />
        ))}
      </div>
    </>
  );
}
