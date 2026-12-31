"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

// Recharts pesa ~110 KB comprimidos: se descarga bajo demanda para no retrasar el primer pintado.
const loading = () => <Skeleton className="h-[260px] w-full rounded-xl" />;

export const MonthlyBars = dynamic(() => import("./charts").then((m) => m.MonthlyBars), { ssr: false, loading });
export const TrendLines = dynamic(() => import("./charts").then((m) => m.TrendLines), { ssr: false, loading });
export const CategoryDonut = dynamic(() => import("./charts").then((m) => m.CategoryDonut), { ssr: false, loading });
export { SERIES } from "./chart-parts";
