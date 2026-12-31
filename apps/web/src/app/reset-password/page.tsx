"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2 } from "lucide-react";
import { z } from "zod";
import { passwordSchema } from "@peopleos/validation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/form-controls";
import { PasswordInput } from "@/components/ui/password-input";
import { BrandLogo } from "@/components/shell/logo";
import { ApiError, api } from "@/lib/api";

const schema = z
  .object({ newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "The two passwords do not match" });
type Values = z.input<typeof schema>;

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { newPassword: "", confirm: "" } });
  const save = useMutation({
    mutationFn: (v: { newPassword: string }) => api.auth.resetPassword(token, v.newPassword),
    onSuccess: () => setDone(true),
    onError: (e) => setError(e instanceof ApiError ? e.message : "We couldn’t reach Oncare. Try again."),
  });
  const { errors } = form.formState;

  if (done) {
    return (
      <>
        <div className="mt-8 flex size-11 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 className="size-5" aria-hidden />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Password updated</h1>
        <p className="mt-1.5 text-[13px] text-muted">You’ve been signed out everywhere. Sign in with your new password.</p>
        <Button asChild size="lg" className="mt-6 w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </>
    );
  }
  if (!token) {
    return (
      <>
        <h1 className="mt-8 text-2xl font-semibold tracking-tight">This link is incomplete</h1>
        <p className="mt-1.5 text-[13px] text-muted">Open the link from your email again, or request a new one.</p>
        <Button asChild size="lg" className="mt-6 w-full">
          <Link href="/forgot-password">Request a new link</Link>
        </Button>
      </>
    );
  }
  return (
    <>
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1.5 text-[13px] text-muted">At least 8 characters with upper and lower case letters, a number and a symbol.</p>
      <form
        className="mt-8 space-y-4"
        noValidate
        onSubmit={form.handleSubmit((v) => {
          setError(null);
          save.mutate({ newPassword: v.newPassword });
        })}
      >
        <Field required label="New password" htmlFor="newPassword" error={errors.newPassword?.message}>
          <PasswordInput id="newPassword" autoComplete="new-password" autoFocus aria-invalid={!!errors.newPassword} {...form.register("newPassword")} />
        </Field>
        <Field required label="Confirm new password" htmlFor="confirm" error={errors.confirm?.message}>
          <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...form.register("confirm")} />
        </Field>
        {error && (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">
            {error}{" "}
            <Link href="/forgot-password" className="font-medium underline">
              Request a new link
            </Link>
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={save.isPending}>
          Update password
        </Button>
      </form>
    </>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <BrandLogo height={40} />
        <Suspense>
          <ResetForm />
        </Suspense>
      </div>
    </div>
  );
}
