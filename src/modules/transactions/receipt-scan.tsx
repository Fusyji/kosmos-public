"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { receiptTotal } from "./receipt-total";

export function ReceiptScan({ onUseTotal }: { onUseTotal(amount: string): void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const total = receiptTotal(text);

  async function scan(file: File | undefined) {
    if (!file) return;
    setText("");
    setError("");
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
      setError("Selecciona una imagen de hasta 10 MB.");
      return;
    }
    setBusy(true);
    let worker: Awaited<ReturnType<typeof import("tesseract.js").createWorker>> | undefined;
    try {
      const { createWorker } = await import("tesseract.js");
      worker = await createWorker("spa", 1, {
        workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr", workerBlobURL: false,
      });
      const result = await worker.recognize(file);
      setText(result.data.text.trim());
      if (!result.data.text.trim()) setError("No se detectó texto. Intenta con una foto más clara.");
    } catch {
      setError("No se pudo leer la imagen. Intenta de nuevo o escribe el importe manualmente.");
    } finally {
      await worker?.terminate();
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return <div className="grid gap-2 rounded-2xl bg-surface-sunken p-4">
    <label className="text-sm font-semibold" htmlFor={id}>Escanear factura</label>
    <p className="text-sm text-muted-foreground">La imagen se procesa en este dispositivo. Revisa el resultado antes de guardar.</p>
    <Input ref={input} id={id} type="file" accept="image/*" disabled={busy} className="mt-1 h-auto min-h-11 cursor-pointer py-1.5 text-xs text-muted-foreground file:mr-3 file:h-8 file:cursor-pointer file:rounded-full file:bg-primary-soft file:px-4 file:text-sm file:font-semibold file:text-foreground" onChange={(event) => void scan(event.target.files?.[0])} />
    {busy && <p role="status" className="text-sm">Leyendo factura…</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {text && <><details><summary className="cursor-pointer text-sm">Ver texto detectado</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs">{text}</pre></details>
      {total ? <div><Button type="button" variant="outline" onClick={() => onUseTotal(total)}>Usar total detectado: {total}</Button></div> : <p className="text-sm text-muted-foreground">No se encontró un total único. Introduce el importe manualmente.</p>}</>}
  </div>;
}
