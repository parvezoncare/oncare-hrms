"use client";

import type { ReactNode } from "react";
import { AuthGate } from "@/lib/auth";
import { AppShell, AppShellSkeleton } from "@/components/shell/app-shell";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGate fallback={<AppShellSkeleton />}>
      <AppShell>{children}</AppShell>
    </AuthGate>
  );
}
