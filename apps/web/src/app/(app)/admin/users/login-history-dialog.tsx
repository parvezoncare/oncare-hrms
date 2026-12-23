"use client";

import { useQuery } from "@tanstack/react-query";
import { Badge, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorState } from "@/components/common/page";
import { api, errorMessage } from "@/lib/api";
import { describeUserAgent, formatDateTime } from "@/lib/utils";

const REASONS: Record<string, string> = {
  UNKNOWN_USER: "Unknown account",
  BAD_PASSWORD: "Wrong password",
  ACCOUNT_LOCKED: "Account locked",
  ACCOUNT_DISABLED: "Account disabled",
  BAD_MFA_CODE: "Wrong verification code",
};

export function LoginHistoryDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["login-history", userId], queryFn: () => api.users.loginHistory(userId) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Sign-in history</DialogTitle>
          <DialogDescription>Latest 50 sign-in attempts for {name}.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {q.isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-9 w-full" />
              ))}
            </div>
          ) : q.isError ? (
            <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
          ) : q.data!.items.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted">No sign-in attempts recorded yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {q.data!.items.map((h) => (
                <li key={h.id} className="flex items-center gap-3 py-2.5 text-[13px]">
                  <Badge tone={h.success ? "success" : "danger"}>{h.success ? "Success" : "Failed"}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{h.success ? "Signed in" : (REASONS[h.failureReason ?? ""] ?? "Failed")}</p>
                    <p className="truncate text-xs text-subtle">
                      {describeUserAgent(h.userAgent)} · {h.ipAddress ?? "unknown IP"}
                    </p>
                  </div>
                  <time className="shrink-0 text-xs text-subtle" dateTime={h.createdAt}>
                    {formatDateTime(h.createdAt)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
