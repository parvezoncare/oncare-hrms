"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { emailSchema, totpCodeSchema } from "@peopleos/validation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { PasswordInput } from "@/components/ui/password-input";
import { BrandLogo } from "@/components/shell/logo";
import { ApiError, api } from "@/lib/api";
import { ME_KEY } from "@/lib/auth";

const credentialsSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password") });
const codeSchema = z.object({ code: totpCodeSchema });

/** Only same-site relative paths are honoured, so a crafted ?next= cannot redirect off-site. */
function safeNext(raw: string | null): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.includes("\\") ? raw : "/";
}

function LoginForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const next = safeNext(useSearchParams().get("next"));
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const creds = useForm<z.input<typeof credentialsSchema>>({ resolver: zodResolver(credentialsSchema), defaultValues: { email: "", password: "" } });
  const code = useForm<z.input<typeof codeSchema>>({ resolver: zodResolver(codeSchema), defaultValues: { code: "" } });

  const onDone = async (res: Awaited<ReturnType<typeof api.auth.login>>) => {
    if (res.status === "MFA_REQUIRED") {
      setMfaToken(res.mfaToken);
      setFormError(null);
      return;
    }
    qc.setQueryData(ME_KEY, res.user);
    router.replace(res.user.mustChangePassword ? "/change-password" : next);
  };
  const onFail = (e: unknown) => {
    if (e instanceof ApiError) {
      if (e.code === "INVALID_MFA_TOKEN") {
        setMfaToken(null);
        setFormError("Your sign-in timed out. Enter your password again.");
        return;
      }
      setFormError(e.code === "RATE_LIMITED" ? "Too many attempts. Wait a minute and try again." : e.message);
      return;
    }
    setFormError("We couldn’t reach Oncare. Check your connection and try again.");
  };

  const login = useMutation({ mutationFn: (v: z.output<typeof credentialsSchema>) => api.auth.login({ ...v, clientType: "WEB" }), onSuccess: onDone, onError: onFail });
  const verify = useMutation({
    mutationFn: (v: z.output<typeof codeSchema>) => api.auth.mfaLogin({ mfaToken: mfaToken!, code: v.code, clientType: "WEB" }),
    onSuccess: onDone,
    onError: onFail,
  });

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 flex items-center gap-2.5">
        <BrandLogo height={44} />
      </div>

      {!mfaToken ? (
        <>
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1.5 text-[13px] text-muted">Use your work email to access your workspace.</p>
          <form
            className="mt-8 space-y-4"
            noValidate
            onSubmit={creds.handleSubmit((v) => {
              setFormError(null);
              login.mutate(v);
            })}
          >
            <Field required label="Work email" htmlFor="email" error={creds.formState.errors.email?.message}>
              <Input id="email" type="email" autoComplete="username" autoFocus aria-invalid={!!creds.formState.errors.email} {...creds.register("email")} />
            </Field>
            <Field required label="Password" htmlFor="password" error={creds.formState.errors.password?.message} help={undefined}>
              <PasswordInput id="password" autoComplete="current-password" aria-invalid={!!creds.formState.errors.password} {...creds.register("password")} />
            </Field>
            {formError && (
              <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
                {formError}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" loading={login.isPending}>
              Sign in
            </Button>
          </form>
          <p className="mt-6 text-[13px]">
            <Link href="/forgot-password" className="font-medium text-primary hover:underline">
              Forgot your password?
            </Link>
          </p>
        </>
      ) : (
        <>
          <div className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary">
            <ShieldCheck className="size-5" aria-hidden />
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">Two-step verification</h1>
          <p className="mt-1.5 text-[13px] text-muted">Enter the 6-digit code from your authenticator app.</p>
          <form
            className="mt-8 space-y-4"
            noValidate
            onSubmit={code.handleSubmit((v) => {
              setFormError(null);
              verify.mutate(v);
            })}
          >
            <Field required label="Verification code" htmlFor="code" error={code.formState.errors.code?.message}>
              <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus className="text-center font-mono text-lg tracking-[0.4em]" aria-invalid={!!code.formState.errors.code} {...code.register("code")} />
            </Field>
            {formError && (
              <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
                {formError}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" loading={verify.isPending}>
              Verify
            </Button>
            <button type="button" className="mx-auto flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground" onClick={() => { setMfaToken(null); setFormError(null); code.reset(); }}>
              <ArrowLeft className="size-3.5" /> Back to sign in
            </button>
          </form>
        </>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.05fr]">
      <div className="flex items-center justify-center px-6 py-12">
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-[#7126D9] via-[#5427c9] to-[#272F82] lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_75%_15%,rgba(255,255,255,0.18),transparent_50%)]" />
        <div className="relative flex h-full flex-col justify-end p-14 text-white">
          <p className="text-3xl font-semibold leading-snug tracking-tight">One Platform.<br />Every Employee.<br />Every Operation.</p>
          <p className="mt-4 max-w-sm text-sm text-violet-100/90">Attendance, leave, payroll and people operations for every centre, in one place.</p>
        </div>
      </div>
    </div>
  );
}
