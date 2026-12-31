import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/auth-server", () => ({ getServerSession: vi.fn() }));
vi.mock("@/modules/landing/landing-view", () => ({ LandingView: () => null }));
vi.mock("@/components/finance-shell", () => ({ FinanceShell: () => null }));
vi.mock("@/modules/dashboard/dashboard-view", () => ({ DashboardView: () => null }));

import Home from "@/app/(app)/page";
import { getServerSession } from "@/lib/auth-server";
import { LandingView } from "@/modules/landing/landing-view";
import { FinanceShell } from "@/components/finance-shell";

const session = vi.mocked(getServerSession);

afterEach(() => vi.unstubAllEnvs());

describe("portada según la sesión", () => {
  it("muestra la landing a visitantes", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "real");
    session.mockResolvedValue({ user: null });
    expect((await Home()).type).toBe(LandingView);
  });

  it("mantiene el dashboard para usuarios autenticados", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "real");
    session.mockResolvedValue({ user: { id: "user" } as NonNullable<Awaited<ReturnType<typeof getServerSession>>["user"]> });
    expect((await Home()).type).toBe(FinanceShell);
  });
  it("conserva el dashboard en despliegues demo sin sesión", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_MODE", "demo");
    session.mockResolvedValue({ user: null });
    expect((await Home()).type).toBe(FinanceShell);
  });
});
