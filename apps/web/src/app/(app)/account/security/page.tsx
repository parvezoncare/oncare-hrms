"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import QRCode from "qrcode";
import { Laptop, ShieldCheck, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { changePasswordSchema, totpCodeSchema, type ChangePasswordInput } from "@peopleos/validation";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form-controls";
import { PasswordInput } from "@/components/ui/password-input";
import { ApiError, api, errorMessage } from "@/lib/api";
import { ME_KEY, useAuth } from "@/lib/auth";
import { describeUserAgent, formatDateTime, formatRelative } from "@/lib/utils";

export default function SecurityPage() {
  return (
    <>
      <PageHeader title="Security" description="Protect your account: password, two-step verification and active sessions." />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <PasswordCard />
          <MfaCard />
        </div>
        <div className="space-y-6">
          <SessionsCard />
          <HistoryCard />
        </div>
      </div>
    </>
  );
}

function PasswordCard() {
  const form = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: "", newPassword: "" } });
  const m = useMutation({
    mutationFn: (v: ChangePasswordInput) => api.auth.changePassword(v),
    onSuccess: () => {
      toast.success("Password updated. Other devices were signed out.");
      form.reset();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CURRENT_PASSWORD_INCORRECT") form.setError("currentPassword", { message: e.message });
      else toast.error(errorMessage(e));
    },
  });
  const { errors } = form.formState;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Password</CardTitle>
          <CardDescription>Changing it signs you out of every other device.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => m.mutate(v))}>
          <Field required label="Current password" htmlFor="cur" error={errors.currentPassword?.message}>
            <PasswordInput id="cur" autoComplete="current-password" aria-invalid={!!errors.currentPassword} {...form.register("currentPassword")} />
          </Field>
          <Field required label="New password" htmlFor="new" error={errors.newPassword?.message} help="At least 8 characters with upper and lower case letters, a number and a symbol.">
            <PasswordInput id="new" autoComplete="new-password" aria-invalid={!!errors.newPassword} {...form.register("newPassword")} />
          </Field>
          <Button type="submit" loading={m.isPending}>
            Update password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function MfaCard() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [enrolling, setEnrolling] = useState(false);
  const [disabling, setDisabling] = useState(false);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Two-step verification</CardTitle>
          <CardDescription>Require a code from an authenticator app each time you sign in.</CardDescription>
        </div>
        <Badge tone={user.mfaEnabled ? "success" : "neutral"}>{user.mfaEnabled ? "On" : "Off"}</Badge>
      </CardHeader>
      <CardContent>
        {user.mfaEnabled ? (
          <Button variant="secondary" onClick={() => setDisabling(true)}>
            Turn off
          </Button>
        ) : (
          <Button onClick={() => setEnrolling(true)}>
            <ShieldCheck /> Set up
          </Button>
        )}
      </CardContent>
      {enrolling && (
        <EnrolDialog
          onClose={() => setEnrolling(false)}
          onDone={() => {
            setEnrolling(false);
            void qc.invalidateQueries({ queryKey: ME_KEY });
          }}
        />
      )}
      {disabling && (
        <DisableMfaDialog
          onClose={() => setDisabling(false)}
          onDone={() => {
            setDisabling(false);
            void qc.invalidateQueries({ queryKey: ME_KEY });
          }}
        />
      )}
    </Card>
  );
}

const codeForm = z.object({ code: totpCodeSchema });

function EnrolDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string; qr: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const form = useForm<z.input<typeof codeForm>>({ resolver: zodResolver(codeForm), defaultValues: { code: "" } });

  // Each call to /mfa/setup replaces the stored secret, so it must run exactly once per dialog.
  // (React strict mode re-runs effects in development; the ref keeps the second run from
  // generating a different secret than the one shown in the QR code.)
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api.auth
      .mfaSetup()
      .then(async (s) => {
        const qr = await QRCode.toDataURL(s.otpauthUrl, { margin: 1, width: 192 });
        setSetup({ ...s, qr });
      })
      .catch((e) => setLoadError(errorMessage(e)));
  }, []);

  const enable = useMutation({
    mutationFn: (v: { code: string }) => api.auth.mfaEnable(v.code),
    onSuccess: () => {
      toast.success("Two-step verification is on");
      onDone();
    },
    onError: (e) => form.setError("code", { message: e instanceof ApiError ? e.message : errorMessage(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form noValidate onSubmit={form.handleSubmit((v) => enable.mutate(v))} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>Set up two-step verification</DialogTitle>
            <DialogDescription>Scan the QR code with Google Authenticator, Microsoft Authenticator or a similar app, then enter the 6-digit code.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {loadError ? (
              <ErrorState message={loadError} />
            ) : !setup ? (
              <Skeleton className="mx-auto size-48" />
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setup.qr} alt="QR code for your authenticator app" width={192} height={192} className="mx-auto rounded-lg border border-border" />
                <details className="text-[13px]">
                  <summary className="cursor-pointer text-muted">Can’t scan? Enter the key manually</summary>
                  <code className="mt-2 block select-all break-all rounded-md bg-surface-muted px-3 py-2 font-mono text-xs">{setup.secret}</code>
                </details>
                <Field required label="6-digit code" htmlFor="mfa-code" error={form.formState.errors.code?.message}>
                  <Input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="font-mono tracking-[0.3em]" {...form.register("code")} />
                </Field>
              </>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={enable.isPending} disabled={!setup}>
              Turn on
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const disableSchema = z.object({ password: z.string().min(1, "Enter your password"), code: totpCodeSchema });

function DisableMfaDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const form = useForm<z.input<typeof disableSchema>>({ resolver: zodResolver(disableSchema), defaultValues: { password: "", code: "" } });
  const m = useMutation({
    mutationFn: (v: z.output<typeof disableSchema>) => api.auth.mfaDisable(v.password, v.code),
    onSuccess: () => {
      toast.success("Two-step verification turned off");
      onDone();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CURRENT_PASSWORD_INCORRECT") form.setError("password", { message: e.message });
      else if (e instanceof ApiError && e.code === "INVALID_MFA_CODE") form.setError("code", { message: e.message });
      else toast.error(errorMessage(e));
    },
  });
  const { errors } = form.formState;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form noValidate onSubmit={form.handleSubmit((v) => m.mutate(v))} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>Turn off two-step verification?</DialogTitle>
            <DialogDescription>Confirm with your password and a current code.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Field required label="Password" htmlFor="d-pw" error={errors.password?.message}>
              <PasswordInput id="d-pw" autoComplete="current-password" {...form.register("password")} />
            </Field>
            <Field required label="6-digit code" htmlFor="d-code" error={errors.code?.message}>
              <Input id="d-code" inputMode="numeric" maxLength={6} autoComplete="one-time-code" className="font-mono tracking-[0.3em]" {...form.register("code")} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={m.isPending}>
              Turn off
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SessionsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-sessions"], queryFn: () => api.auth.sessions() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["my-sessions"] });
  const revoke = useMutation({
    mutationFn: (id: string) => api.auth.revokeSession(id),
    onSuccess: () => {
      toast.success("Session ended");
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revokeOthers = useMutation({
    mutationFn: () => api.auth.revokeOtherSessions(),
    onSuccess: (r) => {
      toast.success(r.revoked ? `Signed out of ${r.revoked} other session${r.revoked === 1 ? "" : "s"}` : "No other active sessions");
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const others = (q.data?.items ?? []).filter((s) => !s.current).length;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Active sessions</CardTitle>
          <CardDescription>Devices currently signed in to your account.</CardDescription>
        </div>
        {others > 0 && (
          <Button variant="secondary" size="sm" loading={revokeOthers.isPending} onClick={() => revokeOthers.mutate()}>
            Sign out others
          </Button>
        )}
      </CardHeader>
      {q.isLoading ? (
        <CardContent className="space-y-3">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </CardContent>
      ) : q.isError ? (
        <CardContent>
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        </CardContent>
      ) : (
        <ul className="divide-y divide-border">
          {q.data!.items.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-5 py-3">
              {s.clientType === "MOBILE" ? <Smartphone className="size-5 text-subtle" aria-hidden /> : <Laptop className="size-5 text-subtle" aria-hidden />}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[13px] font-medium">
                  {describeUserAgent(s.userAgent)}
                  {s.current && <Badge tone="success">This device</Badge>}
                </p>
                <p className="truncate text-xs text-subtle">
                  {s.ipAddress ?? "Unknown IP"} · active {formatRelative(s.lastUsedAt)}
                </p>
              </div>
              {!s.current && (
                <Button variant="ghost" size="sm" onClick={() => revoke.mutate(s.id)} disabled={revoke.isPending}>
                  End
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function HistoryCard() {
  const q = useQuery({ queryKey: ["my-login-history"], queryFn: () => api.auth.loginHistory() });
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Recent sign-ins</CardTitle>
          <CardDescription>If you don’t recognise an entry, change your password and tell HR.</CardDescription>
        </div>
      </CardHeader>
      {q.isLoading ? (
        <CardContent className="space-y-3">
          <Skeleton className="h-9" />
          <Skeleton className="h-9" />
        </CardContent>
      ) : q.isError ? (
        <CardContent>
          <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />
        </CardContent>
      ) : (
        <ul className="divide-y divide-border">
          {q.data!.items.slice(0, 8).map((h) => (
            <li key={h.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <Badge tone={h.success ? "success" : "danger"}>{h.success ? "Success" : "Failed"}</Badge>
              <span className="min-w-0 flex-1 truncate text-muted">
                {describeUserAgent(h.userAgent)} · {h.ipAddress ?? "unknown IP"}
              </span>
              <time className="shrink-0 text-xs text-subtle" dateTime={h.createdAt}>
                {formatDateTime(h.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
