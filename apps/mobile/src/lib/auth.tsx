import type { PermissionCode, SessionUserDto } from "@peopleos/shared-types";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, clearTokens, hasStoredSession, onSessionExpired, saveTokens } from "./session";

type Status = "loading" | "signedOut" | "signedIn";
export type SignInResult = { kind: "ok" } | { kind: "mfa"; mfaToken: string };

interface AuthValue {
  status: Status;
  user: SessionUserDto | null;
  can: (permission: PermissionCode) => boolean;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  verifyMfa: (mfaToken: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<SessionUserDto | null>(null);

  const reload = useCallback(async () => {
    try {
      setUser(await api.auth.me());
      setStatus("signedIn");
    } catch {
      await clearTokens();
      setUser(null);
      setStatus("signedOut");
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!(await hasStoredSession())) return alive && setStatus("signedOut");
      if (alive) await reload();
    })();
    const off = onSessionExpired(() => {
      setUser(null);
      setStatus("signedOut");
    });
    return () => {
      alive = false;
      off();
    };
  }, [reload]);

  const finish = useCallback(async (r: Extract<Awaited<ReturnType<typeof api.auth.login>>, { status: "AUTHENTICATED" }>) => {
    if (!r.accessToken || !r.refreshToken) throw new Error("The server did not send a session. Try again.");
    await saveTokens(r.accessToken, r.refreshToken);
    setUser(r.user);
    setStatus("signedIn");
  }, []);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      const r = await api.auth.login({ email: email.trim(), password, clientType: "MOBILE" });
      if (r.status === "MFA_REQUIRED") return { kind: "mfa", mfaToken: r.mfaToken };
      await finish(r);
      return { kind: "ok" };
    },
    [finish],
  );

  const verifyMfa = useCallback(
    async (mfaToken: string, code: string) => {
      const r = await api.auth.mfaLogin({ mfaToken, code: code.trim(), clientType: "MOBILE" });
      if (r.status !== "AUTHENTICATED") throw new Error("That code did not work.");
      await finish(r);
    },
    [finish],
  );

  const signOut = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Signing out of the phone must work without a network.
    }
    await clearTokens();
    setUser(null);
    setStatus("signedOut");
  }, []);

  const value = useMemo<AuthValue>(() => ({ status, user, can: (p) => !!user?.permissions.includes(p), signIn, verifyMfa, signOut, reload }), [status, user, signIn, verifyMfa, signOut, reload]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}