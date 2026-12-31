import { describe, expect, it, vi } from "vitest";
import {
  fetchIntermediaryQuotes,
  outcomesToSyncQuotes,
  classifyFetchError,
  defaultFetcher,
  type Fetcher,
} from "@/lib/fx/intermediary-source";
import {
  MAX_SWING_RELATIVE_PCT,
  relativeChangePct,
  runFxSync,
  sameRate,
  type FxStore,
  type StoredRate,
  type SyncQuote,
} from "@/lib/fx/fx-sync";
import { parseRateText } from "@/modules/fx/fx-money";

/** "Hoy" fijo: 2026-10-12 15:00Z = 11:00 en America/Caracas (UTC-4). */
const NOW = new Date("2026-10-12T15:00:00Z");
const TODAY = "2026-10-12";
const TOMORROW = "2026-10-13";

// ---------- Fakes ----------

type MockResponse = { status?: number; body?: string; throws?: unknown };

function fetcherFor(responses: Partial<Record<"bcv-today" | "ve-dolarapi", MockResponse>>): Fetcher {
  return async (url) => {
    const id = url.includes("bcv.today") ? "bcv-today" : "ve-dolarapi";
    const r = responses[id];
    if (!r) throw new Error(`respuesta no simulada para ${id}`);
    if (r.throws) throw r.throws;
    const status = r.status ?? 200;
    return { ok: status < 400, status, text: async () => r.body ?? "" };
  };
}

/** Cuerpo con la tasa como NUMERO crudo (como lo sirve el intermediario real). */
const bcvRaw = (rate: string, eff: string) =>
  `{"USD":${rate},"EUR":980.61472543,"CNY":130.66290139,"TRY":17.79357915,"RUB":10.266129,"updated_at":"${eff}T21:46:03.363422+00:00","effective_date":"${eff}"}`;
const dolapiRaw = (rate: string, eff: string) =>
  `{"moneda":"USD","fuente":"oficial","nombre":"Dólar","compra":null,"venta":null,"promedio":${rate},"fechaActualizacion":"${eff}T00:00:00-04:00"}`;

function fakeStore(initial: StoredRate[] = []) {
  const rows: StoredRate[] = [...initial];
  const inserted: { rateText: string; effectiveDate: string; source: string; sourceUrl?: string }[] = [];
  const store: FxStore = {
    async latest() {
      return rows.length ? [...rows].sort((a, b) => (a.effectiveDate < b.effectiveDate ? 1 : -1))[0] : null;
    },
    async byDate(effectiveDate) {
      return rows.find((r) => r.effectiveDate === effectiveDate) ?? null;
    },
    async insert(quote) {
      if (rows.some((r) => r.effectiveDate === quote.effectiveDate)) return { created: false };
      rows.push({ rateText: quote.rateText, effectiveDate: quote.effectiveDate });
      inserted.push(quote);
      return { created: true };
    },
  };
  return { store, inserted, rows };
}

async function quotesOf(fetcher: Fetcher): Promise<SyncQuote[]> {
  return outcomesToSyncQuotes(await fetchIntermediaryQuotes(fetcher));
}

// ---------- Precisión y comparaciones ----------

describe("precisión decimal (BigInt, sin float)", () => {
  it("conserva una tasa con 8 decimales como texto exacto", () => {
    const r = parseRateText("36.12345678");
    expect(r).not.toBeNull();
    expect(r!.digits).toBe(3612345678n);
    expect(r!.scale).toBe(8);
  });

  it("sameRate ignora ceros finales pero distingue digitos", () => {
    expect(sameRate("876.79760000", "876.7976")).toBe(true);
    expect(sameRate("36.5", "36.50000000")).toBe(true);
    expect(sameRate("36.5", "36.6")).toBe(false);
    expect(sameRate("36.12345678", "36.12345679")).toBe(false);
  });

  it("relativeChangePct calcula porcentajes sin punto flotante", () => {
    // 875.6505 -> 876.7976: (1.1471/875.6505)*100 = 0.131 -> 0 puntos enteros
    expect(relativeChangePct("875.6505", "876.7976")).toBe(0n);
    expect(relativeChangePct("36.5", "40.0")).toBe(9n); // 9.58% -> 9 puntos enteros
    expect(relativeChangePct("36.5", "36.5")).toBe(0n);
  });

  it("una diferencia minima en la tasa sigue siendo discrepancia", () => {
    // 876.7976 vs 876.8 difieren 0.0027%: tolerancia cero.
    expect(sameRate("876.7976", "876.8")).toBe(false);
    // El umbral de cambio anomalo (10%) sigue protegiendo el historico.
    expect(MAX_SWING_RELATIVE_PCT).toBe(10n);
  });
});

// ---------- Adaptador de intermediarios ----------

describe("adaptador de intermediarios", () => {
  it("extrae USD y fecha valor de bcv.today desde el texto crudo", async () => {
    const quotes = await quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("36.12345678", TOMORROW) } }));
    expect(quotes).toHaveLength(1); // dolarapi no simulado -> su peticion falla, se descarta
    expect(quotes[0].providerId).toBe("bcv-today");
    expect(quotes[0].rateText).toBe("36.12345678");
    expect(quotes[0].effectiveDate).toBe(TOMORROW);
    expect(quotes[0].source).toBe("bcv.today");
  });

  it("extrae el promedio y exige moneda USD y fuente oficial de dolarapi", async () => {
    const quotes = await quotesOf(fetcherFor({ "ve-dolarapi": { body: dolapiRaw("875.6505", "2026-10-09") } }));
    expect(quotes).toHaveLength(1);
    expect(quotes[0].rateText).toBe("875.6505");
    expect(quotes[0].effectiveDate).toBe("2026-10-09");
  });

  it("respuesta vacia ({}) se descarta", async () => {
    const quotes = await quotesOf(fetcherFor({ "bcv-today": { body: "{}" }, "ve-dolarapi": { body: "{}" } }));
    expect(quotes).toHaveLength(0);
  });

  it("JSON invalido se descarta", async () => {
    const quotes = await quotesOf(fetcherFor({ "bcv-today": { body: "no json{{" }, "ve-dolarapi": { body: "<html>error</html>" } }));
    expect(quotes).toHaveLength(0);
  });

  it("error HTTP 500 se descarta", async () => {
    const outcomes = await fetchIntermediaryQuotes(fetcherFor({ "bcv-today": { status: 500, body: "boom" }, "ve-dolarapi": { status: 500 } }));
    expect(outcomes.every((o) => o.error === "http")).toBe(true);
  });

  it("error TLS se clasifica como tls y detiene la sincronizacion", async () => {
    const outcomes = await fetchIntermediaryQuotes(
      fetcherFor({ "bcv-today": { throws: new TypeError("unable to verify the first certificate") } }),
    );
    expect(outcomes[0].error).toBe("tls");
    expect(await quotesOf(fetcherFor({ "bcv-today": { throws: new TypeError("unable to verify the first certificate") }, "ve-dolarapi": { throws: new TypeError("unable to verify the first certificate") } }))).toHaveLength(0);
  });

  it("classifica timeout y error de red", () => {
    expect(classifyFetchError(new Error("The operation was aborted due to timeout"))).toBe("timeout");
    expect(classifyFetchError(new TypeError("fetch failed"))).toBe("red");
  });

  it("tasa negativa o cero se descarta", async () => {
    expect(await quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("-5", TOMORROW) }, "ve-dolarapi": { body: dolapiRaw("-5", TOMORROW) } }))).toHaveLength(0);
    expect(await quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("0", TOMORROW) }, "ve-dolarapi": { body: dolapiRaw("0", TOMORROW) } }))).toHaveLength(0);
  });

  it("moneda incorrecta se descarta", async () => {
    // bcv.today sin USD y dolarapi en EUR
    const quotes = await quotesOf(
      fetcherFor({
        "bcv-today": { body: `{"EUR":980.6,"effective_date":"${TOMORROW}"}` },
        "ve-dolarapi": { body: dolapiRaw("875.6505", TOMORROW).replace('"moneda":"USD"', '"moneda":"EUR"') },
      }),
    );
    expect(quotes).toHaveLength(0);
  });

  it("una respuesta sin fecha valor se descarta (no se infiere fecha)", async () => {
    const quotes = await quotesOf(fetcherFor({ "bcv-today": { body: `{"USD":36.5}` }, "ve-dolarapi": { body: `{"moneda":"USD","fuente":"oficial","promedio":36.5}` } }));
    expect(quotes).toHaveLength(0);
  });
});

// ---------- Servicio de sincronizacion ----------

describe("runFxSync", () => {
  it("inserta tasa con 8+ decimales como texto exacto", async () => {
    const s = fakeStore();
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("36.12345678", TOMORROW) } })),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("insertada");
    expect(s.inserted).toHaveLength(1);
    expect(s.inserted[0].rateText).toBe("36.12345678");
    expect(s.inserted[0].effectiveDate).toBe(TOMORROW);
    expect(s.inserted[0].source).toBe("bcv.today");
    expect(s.rows[0].rateText).toBe("36.12345678");
  });

  it("fecha valor futura coherente (manana) se acepta; mas alla de +3 dias NO", async () => {
    const ok = fakeStore();
    expect((await runFxSync({ fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("36.5", TOMORROW) } })), store: ok.store, now: NOW })).action).toBe("insertada");

    const far = fakeStore();
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("36.5", "2026-11-20") } })),
      store: far.store,
      now: NOW,
    });
    expect(res.action).toBe("fecha-incoherente");
    expect(far.inserted).toHaveLength(0);
  });

  it.each([
    ["2026-10-24T16:00:00Z", "2026-10-23", "insertada"],
    ["2026-10-25T16:00:00Z", "2026-10-23", "insertada"],
    ["2026-10-26T02:00:00Z", "2026-10-23", "insertada"],
    ["2026-10-26T16:00:00Z", "2026-10-23", "fecha-incoherente"],
    ["2026-10-25T16:00:00Z", "2026-10-22", "fecha-incoherente"],
  ])("respeta la vigencia del viernes solo durante el fin de semana de Caracas (%s, %s)", async (now, date, action) => {
    const s = fakeStore();
    const result = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("886.2271", date) } })),
      store: s.store,
      now: new Date(now),
    });
    expect(result.action).toBe(action);
    expect(s.inserted).toHaveLength(action === "insertada" ? 1 : 0);
  });

  it("el viernes no reemplaza una referencia más reciente durante el fin de semana", async () => {
    const s = fakeStore([{ rateText: "887.302", effectiveDate: "2026-10-27" }]);
    const result = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("886.2271", "2026-10-23") } })),
      store: s.store,
      now: new Date("2026-10-25T16:00:00Z"),
    });
    expect(result.action).toBe("proveedor-atrasado");
    expect(s.inserted).toHaveLength(0);
  });

  it("repeticion del mismo job: segunda ejecucion no duplica (idempotencia)", async () => {
    const s = fakeStore();
    const fetcher = () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("36.5", TOMORROW) } }));
    const first = await runFxSync({ fetchQuotes: fetcher, store: s.store, now: NOW });
    const second = await runFxSync({ fetchQuotes: fetcher, store: s.store, now: NOW });
    const third = await runFxSync({ fetchQuotes: fetcher, store: s.store, now: NOW });
    expect(first.action).toBe("insertada");
    expect(second.action).toBe("sin-cambios");
    expect(third.action).toBe("sin-cambios");
    expect(s.inserted).toHaveLength(1);
  });

  it("tasa ya registrada con distinto valor: discrepancia, historico intacto", async () => {
    const s = fakeStore([{ rateText: "36.5", effectiveDate: TOMORROW }]);
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("37.0", TOMORROW) } })),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("discrepancia");
    expect(res.rateText).toBe("37");
    expect(s.inserted).toHaveLength(0);
    expect(s.rows).toEqual([{ rateText: "36.5", effectiveDate: TOMORROW }]); // nada sobrescrito ni borrado
  });

  it("proveedor atrasado (fecha valor anterior a la ultima registrada) no escribe", async () => {
    // La ultima conocida es la del 13/10 (carga manual autorizada).
    const s = fakeStore([{ rateText: "876.7976", effectiveDate: TOMORROW }]);
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("875.6505", TODAY) } })),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("proveedor-atrasado");
    expect(s.inserted).toHaveLength(0);
  });

  it("coincide exactamente con la tasa ya registrada: sin-cambios", async () => {
    const s = fakeStore([{ rateText: "876.7976", effectiveDate: TOMORROW }]);
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("876.7976", TOMORROW) } })),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("sin-cambios");
    expect(s.inserted).toHaveLength(0);
  });

  it("proveedores con tasas distintas para la misma fecha: detiene la escritura", async () => {
    const s = fakeStore();
    const res = await runFxSync({
      fetchQuotes: () =>
        quotesOf(
          fetcherFor({
            "bcv-today": { body: bcvRaw("36.5", TOMORROW) },
            "ve-dolarapi": { body: dolapiRaw("40.0", TOMORROW) },
          }),
        ),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("proveedores-discrepan");
    expect(res.usedProvider).toBeNull();
    expect(res.providers).toHaveLength(2);
    expect(s.inserted).toHaveLength(0);
  });

  it("fechas valor distintas entre intermediarios: no son consenso, no escribe", async () => {
    // Un intermediario va por detras: sin saber cual refleja la publicacion
    // oficial, la politica NO escribe (ni elige el mas nuevo).
    const s = fakeStore();
    const res = await runFxSync({
      fetchQuotes: () =>
        quotesOf(
          fetcherFor({
            "bcv-today": { body: bcvRaw("875.6505", TODAY) },
            "ve-dolarapi": { body: dolapiRaw("876.7976", TOMORROW) },
          }),
        ),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("fechas-discrepantes");
    expect(res.usedProvider).toBeNull();
    expect(s.inserted).toHaveLength(0);
  });

  it("misma fecha y tasa EXACTAMENTE igual: escribe el de mayor prioridad", async () => {
    const s = fakeStore();
    const res = await runFxSync({
      fetchQuotes: () =>
        quotesOf(
          fetcherFor({
            "bcv-today": { body: bcvRaw("876.7976", TOMORROW) },
            "ve-dolarapi": { body: dolapiRaw("876.7976", TOMORROW) },
          }),
        ),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("insertada");
    expect(res.usedProvider).toBe("bcv-today");
    expect(s.inserted[0].rateText).toBe("876.7976");
    expect(s.inserted[0].source).toBe("bcv.today");
  });

  it("misma fecha con diferencia minima (0.003%): sigue siendo discrepancia", async () => {
    const s = fakeStore();
    const res = await runFxSync({
      fetchQuotes: () =>
        quotesOf(
          fetcherFor({
            "bcv-today": { body: bcvRaw("876.7976", TOMORROW) },
            "ve-dolarapi": { body: dolapiRaw("876.8", TOMORROW) },
          }),
        ),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("proveedores-discrepan");
    expect(s.inserted).toHaveLength(0);
  });

  it("cambio anomalo >10% contra la ultima valida: detiene la escritura", async () => {
    const s = fakeStore([{ rateText: "36.5", effectiveDate: TODAY }]);
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("50.0", TOMORROW) } })),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("discrepancia-magnitud");
    expect(s.inserted).toHaveLength(0);
  });

  it("sin ningun proveedor valido: no escribe nada y conserva la ultima tasa", async () => {
    const s = fakeStore([{ rateText: "876.7976", effectiveDate: TOMORROW }]);
    const res = await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { throws: new TypeError("fetch failed") }, "ve-dolarapi": { status: 503 } })),
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("sin-proveedor");
    expect(res.ok).toBe(false);
    expect(s.inserted).toHaveLength(0);
    expect(await s.store.latest()).toEqual({ rateText: "876.7976", effectiveDate: TOMORROW });
  });

  it("excepcion del adaptador no rompe el job ni escribe", async () => {
    const s = fakeStore();
    const res = await runFxSync({
      fetchQuotes: async () => {
        throw new Error("fallo inesperado del adaptador");
      },
      store: s.store,
      now: NOW,
    });
    expect(res.action).toBe("sin-proveedor");
    expect(s.inserted).toHaveLength(0);
  });

  it("el sincronizador solo escribe tasas FX (ninguna tabla financiera alcanzada)", async () => {
    const s = fakeStore();
    await runFxSync({
      fetchQuotes: () => quotesOf(fetcherFor({ "bcv-today": { body: bcvRaw("36.5", TOMORROW) } })),
      store: s.store,
      now: NOW,
    });
    // El store solo expone latest/byDate/insert de fx_rates: no hay via para
    // cuentas, movimientos, presupuestos ni inversiones.
    expect(Object.keys(s.store).sort()).toEqual(["byDate", "insert", "latest"]);
    expect(s.inserted).toHaveLength(1);
  });
});

describe("defaultFetcher", () => {
  it("no usa redirect:'error' (inexistente en Cloudflare Workers) y descarta 3xx", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 302 }));
    const response = await defaultFetcher("https://example.test/rate", { signal: new AbortController().signal });
    const init = spy.mock.calls[0][1] as RequestInit;
    spy.mockRestore();
    expect(init.redirect).toBe("manual");
    expect(response.ok).toBe(false);
  });
});
