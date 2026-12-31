import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchSession, resetSessionShare } from "@/lib/session-client";

const ok = () => new Response(JSON.stringify({ user: { id: "u1", email: "a@b.c" } }), { status: 200 });

describe("fetchSession", () => {
  beforeEach(() => { vi.useFakeTimers(); resetSessionShare(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("comparte una sola petición entre llamadas simultáneas y cercanas", async () => {
    const f = vi.fn(async () => ok());
    vi.stubGlobal("fetch", f);
    const [a, b] = await Promise.all([fetchSession(), fetchSession()]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(a.data?.user?.id).toBe("u1");
  });

  it("consulta de nuevo pasado el plazo", async () => {
    const f = vi.fn(async () => ok());
    vi.stubGlobal("fetch", f);
    await fetchSession();
    vi.advanceTimersByTime(3500);
    await fetchSession();
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("no comparte un fallo de red: el siguiente intento vuelve a pedir", async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error("red")).mockResolvedValueOnce(ok());
    vi.stubGlobal("fetch", f);
    await expect(fetchSession()).rejects.toThrow("red");
    await Promise.resolve();
    expect((await fetchSession()).ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("una respuesta no válida da ok=false y sin datos", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 401 })));
    expect(await fetchSession()).toEqual({ ok: false, data: null });
  });
});
