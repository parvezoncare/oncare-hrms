"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import type { PermissionCode, SessionUserDto } from "@peopleos/shared-types";
import { ApiError, SESSION_EXPIRED_EVENT, api } from "./api";

interface AuthState {
  user: SessionUserDto;
  /** UI hint only. The API independently authorizes every request. */
  can: (permission: PermissionCode) => boolean;
  signOut: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthGate>");
  return ctx;
}

export const ME_KEY = ["auth", "me"] as const;

/**
 * Resolves the current session before rendering protected pages. Unauthenticated visitors are
 * sent to /login; users still on a temporary password are sent to /change-password.
 */
export function AuthGate({ children, allowPasswordChangePending = false, fallback }: { children: ReactNode; allowPasswordChangePending?: boolean; fallback: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ME_KEY, queryFn: () => api.auth.me(), retry: false, staleTime: 60_000 });

  const goLogin = useCallback(() => {
    qc.clear();
    router.replace(`/login${pathname && pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : ""}`);
  }, [qc, router, pathname]);

  useEffect(() => {
    const onExpired = () => goLogin();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [goLogin]);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) goLogin();
  }, [me.error, goLogin]);

  useEffect(() => {
    if (me.data?.mustChangePassword && !allowPasswordChangePending) router.replace("/change-password");
  }, [me.data, allowPasswordChangePending, router]);

  const value = useMemo<AuthState | null>(() => {
    if (!me.data) return null;
    const perms = new Set<string>(me.data.permissions);
    return {
      user: me.data,
      can: (p) => perms.has(p),
      refresh: () => me.refetch(),
      signOut: async () => {
        try {
          await api.auth.logout();
        } finally {
          qc.clear();
          router.replace("/login");
        }
      },
    };
  }, [me.data, me, qc, router]);

  if (me.isError && !(me.error instanceof ApiError && me.error.status === 401)) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <p className="text-sm font-medium">We couldn’t reach Oncare.</p>
          <p className="mt-1 text-[13px] text-muted">Check your connection and try again.</p>
          <button className="mt-4 text-[13px] font-medium text-primary hover:underline" onClick={() => me.refetch()}>
            Retry
          </button>
        </div>
      </div>
    );
  }
  if (!value || (me.data?.mustChangePassword && !allowPasswordChangePending)) return <>{fallback}</>;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
