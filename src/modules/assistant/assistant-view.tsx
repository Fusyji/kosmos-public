"use client";

import Link from "next/link";
import { History, LineChart, Mic, PieChart, RotateCcw, SendHorizontal, Sparkles, Square, Target, TrendingDown, Wallet, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DataGate } from "@/components/data-gate";
import { HelpButton } from "@/components/kosmos/help-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { todayISO } from "@/domain/dates";
import { answer, answerAs, INTENTS, norm, SUGGESTIONS, type Answer, type Intent } from "@/domain/assistant";
import { plannedTopic, type Planned } from "@/domain/assistant-planned";
import { loadPlanned } from "./load-planned";
import { cn } from "@/lib/utils";
import { TransactionDialog } from "@/modules/transactions/transaction-dialog";
import { buildMessages, chatHistory, CHAT_DOWNLOAD_MB } from "./chat/model";
import { useLocalChat } from "./chat/use-local-chat";
import { useLocalIntent } from "./intent/use-local-intent";
import { useSpeechInput } from "./speech";
import { useData, useFormat } from "@/modules/data/data-provider";

// `guess`: lo que entendió el clasificador local cuando las reglas no reconocieron la pregunta (el usuario puede corregirlo).
type Guess = { intent: Intent | "ayuda"; question: string };
// `generated`: la respuesta la redactó el chat generativo local (no las reglas ni una consulta a tus datos).
// `saved`: el movimiento preparado ya se guardó (no se ofrece otra vez, para no duplicarlo).
type Message = { from: "user"; text: string } | ({ from: "assistant"; guess?: Guess; generated?: boolean; saved?: boolean } & Answer);

const HELP_FALLBACK = "Creo que preguntas cómo usar KOSMOS, pero no tengo esa guía. Prueba con «¿Cómo registro un gasto?», «¿Cómo creo una cuenta?» o «¿Cómo creo un presupuesto?».";

function Assistant() {
  const data = useData();
  const fmt = useFormat();
  // La conversación solo vive en memoria: no se guarda en el navegador ni en el servidor.
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const voice = useSpeechInput((t) => setText(t.slice(0, 200)));
  const ai = useLocalIntent();
  const chat = useLocalChat();
  const [generating, setGenerating] = useState(false);
  const abort = useRef<AbortController | undefined>(undefined);
  const [fixing, setFixing] = useState<number | null>(null);
  const [thinking, setThinking] = useState(false);
  const [reviewing, setReviewing] = useState<number | null>(null);
  const reviewed = reviewing === null ? undefined : messages[reviewing];
  const draft = reviewed?.from === "assistant" ? reviewed.draft : undefined;

  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: "nearest" });
  }, [messages, thinking]);

  const push = (...m: Message[]) => setMessages((x) => [...x, ...m]);

  // Chat generativo local: el modelo no ve tus datos (solo lo conversado con él, ver `chatHistory`) y la respuesta se muestra a medida que sale.
  const chatReply = async (q: string, fallback: Answer) => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setGenerating(true);
    let started = false;
    const setLast = (text: string) => setMessages((x) => x.map((m, i) => (i === x.length - 1 && m.from === "assistant" && m.generated ? { ...m, lines: text.split("\n").filter(Boolean) } : m)));
    try {
      const final = await chat.generate(buildMessages(chatHistory(messages), q), (acc) => {
        if (!acc.trim()) return;
        if (!started) {
          started = true;
          setThinking(false);
          push({ from: "assistant", lines: acc.split("\n").filter(Boolean), generated: true });
        } else setLast(acc);
      }, ctrl.signal);
      if (started) setLast(final);
      else push({ from: "assistant", ...fallback });
    } catch {
      if (!started) push({ from: "assistant", ...fallback });
    } finally {
      setGenerating(false);
      abort.current = undefined;
    }
  };

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || ai.busy || chat.busy || thinking || generating) return;
    voice.stop();
    setFixing(null);
    const today = todayISO();
    push({ from: "user", text: q });
    setText("");
    // Ingresos pendientes y gastos estimados se cargan solo si la pregunta trata de ellos.
    const topic = plannedTopic(norm(q));
    let planned: Planned = {};
    if (topic) {
      setThinking(true);
      // Si falla, la respuesta dice que no se pudo cargar.
      planned = await loadPlanned(topic, norm(q), today, data.transactions).catch(() => ({}));
      setThinking(false);
    }
    const a = answer(q, data, today, fmt, planned);
    if (!a.unknown || (!ai.enabled && !chat.enabled)) return push({ from: "assistant", ...a });
    // Las reglas no entendieron: el clasificador local elige la consulta y el código calcula la respuesta; si no es una consulta, conversa el chat.
    setThinking(true);
    try {
      const tool = ai.enabled ? await ai.classify(q) : null;
      if (tool === "ayuda") push({ from: "assistant", lines: [HELP_FALLBACK], guess: { intent: "ayuda", question: q } });
      else if (tool && tool in INTENTS) push({ from: "assistant", ...answerAs(tool as Intent, q, data, today, fmt), guess: { intent: tool as Intent, question: q } });
      else if (chat.enabled) await chatReply(q, a);
      else push({ from: "assistant", ...a });
    } finally {
      setThinking(false);
    }
  };

  const correct = (intent: Intent, question: string) => {
    setFixing(null);
    push({ from: "assistant", ...answerAs(intent, question, data, todayISO(), fmt), guess: { intent, question } });
  };

  const started = messages.length > 0;
  const rows: ModelRow[] = [
    {
      title: "Chat con IA",
      experimental: true,
      off: `En pruebas: sus respuestas pueden ser incorrectas. Conversa y explica conceptos de finanzas, como un chat. Descarga una vez un modelo pequeño (unos ${CHAT_DOWNLOAD_MB} MB, mejor con Wi-Fi) que corre en este dispositivo: puede equivocarse y responder despacio en teléfonos modestos. No ve tus datos.`,
      on: "Activado (experimental): si tu pregunta no es sobre tus datos, el modelo conversa contigo en este dispositivo (puede tardar unos segundos y equivocarse). No ve tus datos; para cifras pregunta por saldos, gastos o presupuestos.",
      unsupported: chat.supported === false ? "Este dispositivo no tiene WebGPU, que el chat necesita." : undefined,
      enabled: chat.enabled,
      busy: chat.busy,
      status: chat.status,
      onToggle: () => {
        if (chat.enabled) return chat.disable();
        // El chat va con el clasificador: así las preguntas sobre tus datos escritas de otra forma siguen llegando a las consultas.
        void chat.enable().then((ok) => { if (ok && !ai.enabled) void ai.enable(); });
      },
    },
    {
      title: "Entender más preguntas",
      off: "Opcional: descarga una vez un modelo pequeño (unos 118 MB, mejor con Wi-Fi) que elige qué consulta de tus datos hacer cuando escribes la pregunta de otra forma. No conversa: solo entiende preguntas sobre tus finanzas. Se ejecuta en este dispositivo.",
      on: "Activado: si no reconozco una pregunta, un modelo pequeño que corre en este dispositivo elige qué consulta de tus datos hacer.",
      enabled: ai.enabled,
      busy: ai.busy,
      status: ai.status,
      onToggle: () => (ai.enabled ? ai.disable() : void ai.enable()),
    },
  ];
  const modelPanel = <ModelPanel rows={rows} compact={started} />;

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="flex items-center justify-between gap-2 pb-2">
        <h1 className="font-heading text-xl font-bold tracking-tight">Asistente</h1>
        <div className="flex items-center gap-1">
          {started && (
            <Button type="button" variant="ghost" size="icon" aria-label="Nueva conversación" title="Nueva conversación" onClick={() => { setMessages([]); setFixing(null); setReviewing(null); }}>
              <RotateCcw />
            </Button>
          )}
          <HelpButton title="Asistente">
            <p>
              El asistente responde con los datos que ya tienes en KOSMOS y puede preparar gastos, ingresos y transferencias nuevas («gasté 20 en comida», «pasa 50 del banco a efectivo»): nada se guarda hasta que revisas el formulario y pulsas «Guardar». No edita ni elimina nada. Las respuestas se preparan en este dispositivo con los datos de tu cuenta de KOSMOS: lo que escribes no se envía a ningún servidor y la conversación no se guarda. Con «Entender más preguntas» descargas una sola vez un modelo pequeño (unos 118 MB, alojado en KOSMOS) que solo elige qué consulta de tus datos hacer. Con «Chat con IA», que es experimental, descargas otro (unos 290 MB, requiere WebGPU) que conversa y explica conceptos de finanzas como un chat; no ve tus datos, puede equivocarse y es lento en teléfonos modestos. Ambos se ejecutan en tu navegador. La excepción es el dictado por voz: lo hace el navegador y, si tu dispositivo no reconoce la voz por sí mismo, el audio puede procesarse en el servicio de voz del navegador (en Chrome, el de Google).
            </p>
          </HelpButton>
        </div>
      </div>

      <div role="log" aria-label="Conversación con el asistente" aria-live="polite" className="grid gap-6 pb-4">
        {!started && (
          <section className="pt-4 sm:pt-10">
            <h2 className="font-heading text-[2.5rem] leading-[1.1] font-bold tracking-tight sm:text-5xl">
              <span className="bg-linear-to-r from-primary to-link bg-clip-text text-transparent">Hola</span>
              <span className="block text-muted-foreground">¿Qué quieres saber de tus finanzas?</span>
            </h2>
            <p className="mt-4 max-w-xl text-sm text-muted-foreground">
              Soy el asistente de KOSMOS. Respondo en este dispositivo (lo que escribes no se envía a ningún servidor) y no guardo nada sin tu confirmación.
              {voice.supported && " Si dictas por voz, tu navegador puede procesar el audio en su servicio en línea."}
            </p>
            <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Preguntas sugeridas">
              {SUGGESTIONS.map((q, i) => {
                const Icon = SUGGESTION_ICONS[i] ?? Sparkles;
                return (
                  <li key={q}>
                    <button
                      type="button"
                      onClick={() => void ask(q)}
                      className="flex min-h-28 w-full flex-col justify-between gap-3 rounded-3xl bg-surface-sunken p-4 text-left text-sm font-medium transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
                    >
                      <span>{q}</span>
                      <Icon className="size-5 self-end text-primary" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6">{modelPanel}</div>
          </section>
        )}

        {messages.map((m, i) =>
          m.from === "user" ? (
            <p key={i} className="ml-auto max-w-[85%] rounded-3xl bg-surface-sunken px-4 py-2.5 text-[0.9375rem] break-words">
              <span className="sr-only">Tú: </span>
              {m.text}
            </p>
          ) : (
            <div key={i} className="flex items-start gap-3">
              <Avatar />
              <div className="min-w-0 flex-1 pt-1 text-[0.9375rem] leading-relaxed tabular-nums">
                <span className="sr-only">Asistente: </span>
                {m.lines.map((line, j) => (
                  <p key={j} className={cn(j > 0 && "mt-1.5", line.startsWith("•") && "pl-3", !line.startsWith("•") && !line.endsWith(":") && "text-foreground")}>{line}</p>
                ))}
                {m.guess && (
                  <div className="mt-3 text-xs text-muted-foreground">
                    <p>
                      Lo entendí como {m.guess.intent === "ayuda" ? "una pregunta de ayuda" : `«${INTENTS[m.guess.intent].label}»`}.{" "}
                      <button type="button" className="min-h-11 underline underline-offset-[3px] hover:no-underline" aria-expanded={fixing === i} onClick={() => setFixing(fixing === i ? null : i)}>
                        ¿No era eso?
                      </button>
                    </p>
                    {fixing === i && (
                      <ul className="mt-1 flex flex-wrap gap-2" aria-label="Elige qué querías consultar">
                        {(Object.keys(INTENTS) as Intent[]).filter((k) => k !== m.guess!.intent).map((k) => (
                          <li key={k}>
                            <Button type="button" variant="outline" size="sm" onClick={() => correct(k, m.guess!.question)}>{INTENTS[k].label}</Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {m.generated && <p className="mt-2 text-xs text-muted-foreground">Generada por un chat de IA experimental en tu dispositivo; puede equivocarse. Para tus cifras, pregunta por saldos, gastos o presupuestos.</p>}
                {m.draft &&
                  (m.saved ? (
                    <p className="mt-2 text-sm font-medium text-success-text">Guardado.</p>
                  ) : (
                    <Button type="button" className="mt-3 min-h-11" onClick={() => setReviewing(i)}>Revisar y guardar</Button>
                  ))}
                {m.href && (
                  <Link href={m.href} className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-sunken px-4 text-sm font-medium hover:bg-muted">
                    Ver en {m.linkLabel}
                  </Link>
                )}
              </div>
            </div>
          ),
        )}
        {thinking && (
          <div className="flex items-center gap-3" role="status">
            <Avatar pulsing />
            <span className="text-sm text-muted-foreground">Pensando…</span>
          </div>
        )}
        <div ref={end} className="scroll-mb-56" />
      </div>

      {draft && (
        <TransactionDialog
          open
          onOpenChange={(open) => { if (!open) setReviewing(null); }}
          prefill={draft}
          onSaved={() => setMessages((x) => x.map((m, i) => (i === reviewing && m.from === "assistant" ? { ...m, saved: true } : m)))}
        />
      )}

      {/* Fijo sobre la barra inferior (y pegado al borde cuando esta se oculta con el teclado). Con la conversación empezada,
          las sugerencias pasan a una sola fila desplazable para no ocupar la pantalla. */}
      <div data-above-nav className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-20 grid gap-2 bg-background pt-2 pb-1 lg:bottom-4">
        {started && (
          <ul className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Preguntas sugeridas">
            {SUGGESTIONS.map((q) => (
              <li key={q} className="shrink-0 snap-start">
                <Button type="button" variant="outline" size="sm" disabled={thinking || generating} onClick={() => void ask(q)}>{q}</Button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex items-center gap-1 rounded-full bg-surface-sunken py-1.5 pr-1.5 pl-5 focus-within:ring-3 focus-within:ring-ring"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text);
          }}
        >
          <input
            value={text}
            onChange={(e) => {
              voice.stop();
              setText(e.target.value);
            }}
            maxLength={200}
            enterKeyHint="send"
            placeholder={voice.listening ? "Escuchando… habla ahora" : "Pregunta a KOSMOS"}
            aria-label="Pregunta al asistente"
            autoComplete="off"
            className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
          {voice.supported && (
            <Button
              type="button"
              size="icon"
              variant={voice.listening ? "default" : "ghost"}
              aria-pressed={voice.listening}
              aria-label={voice.listening ? "Detener dictado" : "Dictar pregunta por voz"}
              onClick={() => (voice.listening ? voice.stop() : voice.start(text))}
            >
              {voice.listening ? <Square /> : <Mic />}
            </Button>
          )}
          {/* «Enviar» con onPointerDown prevenido: el campo no pierde el foco al tocarlo; si lo perdiera, la barra inferior reaparece, el campo se
              desplaza y el toque cae fuera del botón (el envío no se hacía). De paso el teclado se queda abierto para seguir escribiendo. */}
          {generating ? (
            <Button type="button" size="icon" aria-label="Detener respuesta" onClick={() => abort.current?.abort()}>
              <Square />
            </Button>
          ) : (
            <Button type="submit" size="icon" aria-label="Enviar pregunta" onPointerDown={(e) => e.preventDefault()} disabled={!text.trim() || thinking || ai.busy || chat.busy}>
              <SendHorizontal />
            </Button>
          )}
        </form>
        <p role="status" className={cn("px-3 text-xs", voice.error ? "text-destructive-text" : "text-muted-foreground", !voice.listening && !voice.error && "sr-only")}>
          {voice.error || (voice.listening ? "Escuchando: el texto aparece arriba mientras hablas. Revísalo y pulsa enviar." : "")}
        </p>
        {started && modelPanel}
      </div>
    </div>
  );
}

const SUGGESTION_ICONS: LucideIcon[] = [Wallet, TrendingDown, PieChart, Target, History, LineChart];

type ModelRow = { experimental?: boolean; title: string; off: string; on: string; unsupported?: string; enabled: boolean; busy: boolean; status: string; onToggle: () => void };

function ModelPanel({ rows, compact }: { rows: ModelRow[]; compact: boolean }) {
  const label = (r: ModelRow) => (r.enabled ? "Desactivar" : "Activar y descargar");
  if (compact)
    return (
      <div className="grid gap-0.5 text-xs text-muted-foreground">
        {rows.filter((r) => !r.unsupported).map((r) => (
          <div key={r.title} className="flex flex-wrap items-center justify-center gap-x-2">
            <span>{r.title}{r.experimental && " (experimental)"}: {r.enabled ? "activado" : "desactivado"}</span>
            <Button type="button" variant="link" size="sm" disabled={r.busy} onClick={r.onToggle}>{label(r)}</Button>
            {r.status && <span role="status">{r.status}</span>}
          </div>
        ))}
      </div>
    );
  return (
    <div className="grid gap-3">
      {rows.map((r) => (
        <div key={r.title} className="rounded-3xl border border-dashed p-4 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-medium">
            <span>{r.title}</span>
            {r.experimental && <Badge variant="outline">Experimental</Badge>}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{r.unsupported ?? (r.enabled ? r.on : r.off)}</p>
          {!r.unsupported && <Button type="button" size="sm" variant={r.enabled ? "outline" : "default"} className="mt-3" disabled={r.busy} onClick={r.onToggle}>{label(r)}</Button>}
          <p role="status" className="mt-2 text-xs text-muted-foreground empty:hidden">{r.status}</p>
        </div>
      ))}
    </div>
  );
}

function Avatar({ pulsing = false }: { pulsing?: boolean }) {
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary", pulsing && "animate-pulse motion-reduce:animate-none")} aria-hidden>
      <Sparkles className="size-4" />
    </span>
  );
}

export function AssistantView() {
  return (
    <DataGate>
      <Assistant />
    </DataGate>
  );
}
