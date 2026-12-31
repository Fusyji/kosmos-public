"use client";

import { useEffect } from "react";
import { isInstalledApp } from "@/lib/installed-app";

export function InstalledRedirect() {
  useEffect(() => {
    if (isInstalledApp()) window.location.replace("/login");
  }, []);
  return null;
}
