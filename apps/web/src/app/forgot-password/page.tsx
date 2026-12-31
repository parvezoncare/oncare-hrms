"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, MailCheck } from "lucide-react";
import { forgotPasswordSchema } from "@peopleos/validation";
import type { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { BrandLogo } from "@/components/shell/logo";
import { ApiError, api } from "@/lib/api";

type Values = z.input<typeof forgotPasswordSchema>;

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: "" } });
  const send = useMutation({
    mutationFn: (v: { email: string }) => api.auth.forgotPassword(v.email),
    onSuccess: (_d, v) => setSentTo(v.email),
    onError: (e) => setError(e instanceof ApiError && e.code === "RATE_LIMITED" ? "Too many attempts. Wait a minute and try again." : "We couldn’t send the email. Try again."),
  });

  return (
    <div className="flex min-h-dvh items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <BrandLogo height={40} />
        {sentTo ? (
          <>
            <div className="mt-8 flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary">
              <MailCheck className="size-5" aria-hidden />
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">Check your email</h1>
            <p className="mt-1.5 text-[13px] text-muted">
              If <span className="font-medium text-foreground">{sentTo}</span> has an Oncare account, we’ve sent a link to choose a new password. It works once and expires in 30 minutes.
            </p>
            <p className="mt-4 text-xs text-subtle">Nothing arrived? Check spam, or ask your HR administrator to reset it for you.</p>
          </>
        ) : (
          <>
            <h1 className="mt-8 text-2xl font-semibold tracking-tight">Forgot your password?</h1>
            <p className="mt-1.5 text-[13px] text-muted">Enter your work email and we’ll send you a link to set a new one.</p>
            <form
              className="mt-8 space-y-4"
              noValidate
              onSubmit={form.handleSubmit((v) => {
                setError(null);
                send.mutate(v as { email: string });
              })}
            >
              <Field required label="Work email" htmlFor="email" error={form.formState.errors.email?.message}>
                <Input id="email" type="email" autoComplete="username" autoFocus aria-invalid={!!form.formState.errors.email} {...form.register("email")} />
              </Field>
              {error && (
                <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" className="w-full" loading={send.isPending}>
                Send reset link
              </Button>
            </form>
          </>
        )}
        <Link href="/login" className="mt-6 flex items-center gap-1.5 text-[13px] text-muted hover:text-foreground">
          <ArrowLeft className="size-3.5" aria-hidden /> Back to sign in
        </Link>
      </div>
    </div>
  );
}
