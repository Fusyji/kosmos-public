"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Landmark, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDataState } from "@/modules/data/data-provider";
import {
  TUTORIAL_OPEN_EVENT,
  readTutorialStatus,
  writeTutorialStatus,
  type TutorialStatus,
} from "./onboarding-storage";
import { TOUR_STEPS } from "./tour-steps";

// «/» y el resto de pantallas tienen layouts distintos: al cambiar entre ellas el menú se
// vuelve a montar. El paso en curso se guarda en la sesión del navegador para reanudarlo.
const ACTIVE_KEY = "finanzas-tutorial-paso";

const PAD = 8; // aire alrededor del elemento resaltado
const GAP = 12; // separación entre el elemento y la tarjeta
const FIND_TRIES = 30; // 30 × 100 ms: tiempo máximo esperando a que cargue la pantalla del paso

type Box = { top: number; left: number; width: number; height: number };

function isDemoDeployment(): boolean {
  return process.env.NEXT_PUBLIC_APP_MODE === "demo";
}

/** Primer elemento visible con ese data-tour (el menú existe dos veces: escritorio y móvil). */
function findTarget(name?: string): HTMLElement | null {
  if (!name) return null;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/**
 * Tutorial guiado paso a paso: resalta cada función de la app, navega entre pantallas
 * y se puede repetir desde Configuración.
 * - Solo aparece solo tras carga exitosa de datos y sin estado previo.
 * - Sin red, sin telemetría, sin escrituras financieras.
 */
export function OnboardingTour({ userId }: { userId: string | null }) {
  const dataState = useDataState();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [cardH, setCardH] = useState(240);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const current = TOUR_STEPS[step];
  const last = step === TOUR_STEPS.length - 1;

  // Reanuda el recorrido tras un cambio de pantalla, o lo abre solo en la primera visita.
  useEffect(() => {
    if (dataState.state !== "ready" || typeof window === "undefined") return;
    let saved: number | null = null;
    try {
      const raw = window.sessionStorage.getItem(ACTIVE_KEY);
      if (raw !== null && /^\d+$/.test(raw) && Number(raw) < TOUR_STEPS.length) saved = Number(raw);
    } catch {
      saved = null;
    }
    if (saved === null && readTutorialStatus(window.localStorage, userId, isDemoDeployment()) !== null) return;
    const timer = setTimeout(() => {
      if (saved !== null) setStep(saved);
      setOpen(true);
    }, saved !== null ? 0 : 600);
    return () => clearTimeout(timer);
  }, [dataState.state, userId]);

  useEffect(() => {
    if (!open) return;
    try {
      window.sessionStorage.setItem(ACTIVE_KEY, String(step));
    } catch {
      // Sin almacenamiento de sesión el recorrido solo se reanuda dentro de la misma pantalla.
    }
  }, [open, step]);

  // Apertura manual (botón «Realizar tutorial» de Configuración).
  useEffect(() => {
    const onOpen = () => {
      setStep(0);
      setBox(null);
      setOpen(true);
    };
    window.addEventListener(TUTORIAL_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(TUTORIAL_OPEN_EVENT, onOpen);
  }, []);

  const closeWith = useCallback(
    (status: TutorialStatus) => {
      try {
        window.sessionStorage.removeItem(ACTIVE_KEY);
        writeTutorialStatus(window.localStorage, userId, isDemoDeployment(), status);
      } catch {
        // Sin almacenamiento no se recuerda; el tutorial simplemente se cierra.
      }
      setOpen(false);
    },
    [userId],
  );

  // Lleva la app a la pantalla del paso y localiza el elemento (espera a que cargue).
  useEffect(() => {
    if (!open) return;
    if (pathname !== current.href) {
      router.push(current.href);
      return;
    }
    let tries = 0;
    let done = false;
    const measure = () => {
      const el = findTarget(current.target);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
      return true;
    };
    const timer = setInterval(() => {
      tries += 1;
      const el = findTarget(current.target);
      if (el && !done) {
        done = true;
        el.scrollIntoView({ block: "center" });
        clearInterval(timer);
        requestAnimationFrame(measure);
      } else if (!el && tries >= FIND_TRIES) {
        clearInterval(timer); // sin elemento (p. ej. lista vacía): el paso se muestra centrado
      }
    }, 100);
    const remeasure = () => requestAnimationFrame(measure);
    window.addEventListener("resize", remeasure);
    window.addEventListener("scroll", remeasure, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("scroll", remeasure, true);
    };
  }, [open, step, pathname, current, router]);

  useEffect(() => {
    if (open) nextRef.current?.focus();
  }, [open, step]);

  useEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [open, step, box]);

  // Al cambiar de paso se descarta el resaltado anterior hasta localizar el nuevo elemento.
  const goNext = useCallback(() => {
    setBox(null);
    setStep((s) => Math.min(TOUR_STEPS.length - 1, s + 1));
  }, []);
  const goBack = useCallback(() => {
    setBox(null);
    setStep((s) => Math.max(0, s - 1));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeWith("omitido");
      else if (e.key === "ArrowRight" && !last) goNext();
      else if (e.key === "ArrowLeft") goBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, last, closeWith, goNext, goBack]);

  if (!open || typeof document === "undefined") return null;

  // Tarjeta: debajo del elemento si cabe, si no encima, si no anclada abajo (sobre el menú móvil).
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const width = Math.min(380, vw - 24);
  let cardStyle: React.CSSProperties;
  if (!box) {
    cardStyle = { top: Math.max(12, (vh - cardH) / 2), left: (vw - width) / 2, width };
  } else {
    const left = Math.min(Math.max(12, box.left + box.width / 2 - width / 2), vw - width - 12);
    const below = box.top + box.height + PAD + GAP;
    const above = box.top - PAD - GAP - cardH;
    if (below + cardH <= vh - 12) cardStyle = { top: below, left, width };
    else if (above >= 12) cardStyle = { top: above, left, width };
    else cardStyle = { top: Math.max(12, vh - cardH - (vw < 1024 ? 76 : 12)), left, width };
  }

  return createPortal(
    <>
      {/* Bloquea la app mientras dura el recorrido: solo se interactúa con la tarjeta. */}
      <div className="fixed inset-0 z-[100]" aria-hidden onClick={() => undefined} />
      {box ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[101] rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.6)] ring-2 ring-primary motion-safe:transition-all motion-safe:duration-200"
          style={{ top: box.top - PAD, left: box.left - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-[101] bg-overlay/60" />
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className="fixed z-[102] grid gap-3 rounded-2xl border bg-card p-4 text-card-foreground shadow-xl"
        style={cardStyle}
      >
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-link">
            <Landmark className="size-4" aria-hidden />
          </span>
          <p className="text-xs font-semibold tracking-[0.18em] text-link uppercase">
            Tutorial · paso {step + 1} de {TOUR_STEPS.length}
          </p>
        </div>
        <h2 id="tour-title" className="text-lg leading-snug font-semibold">{current.title}</h2>
        <p id="tour-text" className="text-sm leading-relaxed text-muted-foreground">{current.text}</p>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Progreso del tutorial"
          aria-valuemin={1}
          aria-valuemax={TOUR_STEPS.length}
          aria-valuenow={step + 1}
        >
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${((step + 1) / TOUR_STEPS.length) * 100}%` }} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" disabled={step === 0} onClick={goBack}>
            <ArrowLeft aria-hidden /> Atrás
          </Button>
          {last ? (
            <Button ref={nextRef} className="flex-1" onClick={() => closeWith("visto")}>
              <Check aria-hidden /> Finalizar
            </Button>
          ) : (
            <Button ref={nextRef} className="flex-1" onClick={goNext}>
              Siguiente <ArrowRight aria-hidden />
            </Button>
          )}
        </div>
        {!last && (
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => closeWith("omitido")}>
            <X aria-hidden /> Omitir tutorial
          </Button>
        )}
      </div>
    </>,
    document.body,
  );
}
