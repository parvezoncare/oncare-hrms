"use client";

import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { changePasswordSchema, type ChangePasswordInput } from "@peopleos/validation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { PasswordInput } from "@/components/ui/password-input";
import { BrandLogo } from "@/components/shell/logo";
import { AuthGate, ME_KEY, useAuth } from "@/lib/auth";
import { ApiError, api, errorMessage } from "@/lib/api";

function ChangePasswordForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user, signOut } = useAuth();
  const form = useForm<ChangePasswordInput>({ resolver: zodResolver(changePasswordSchema), defaultValues: { currentPassword: "", newPassword: "" } });
  const m = useMutation({
    mutationFn: (v: ChangePasswordInput) => api.auth.changePassword(v),
    onSuccess: async () => {
      toast.success("Password updated");
      await qc.invalidateQueries({ queryKey: ME_KEY });
      router.replace("/");
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "CURRENT_PASSWORD_INCORRECT") form.setError("currentPassword", { message: e.message });
      else if (e instanceof ApiError && Object.keys(e.fieldErrors).length) for (const [k, v] of Object.entries(e.fieldErrors)) form.setError(k as keyof ChangePasswordInput, { message: v });
      else toast.error(errorMessage(e));
    },
  });
  const { errors } = form.formState;
  return (
    <div className="flex min-h-dvh items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm">
        <BrandLogo height={40} />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight">{user.mustChangePassword ? "Set a new password" : "Change password"}</h1>
        <p className="mt-1.5 text-[13px] text-muted">
          {user.mustChangePassword ? "You’re signed in with a temporary password. Choose your own to continue." : "Choose a strong password you don’t use anywhere else."}
        </p>
        <form className="mt-8 space-y-4" noValidate onSubmit={form.handleSubmit((v) => m.mutate(v))}>
          <Field required label={user.mustChangePassword ? "Temporary password" : "Current password"} htmlFor="currentPassword" error={errors.currentPassword?.message}>
            <PasswordInput id="currentPassword" autoComplete="current-password" autoFocus aria-invalid={!!errors.currentPassword} {...form.register("currentPassword")} />
          </Field>
          <Field required label="New password" htmlFor="newPassword" error={errors.newPassword?.message} help="At least 8 characters with upper and lower case letters, a number and a symbol.">
            <PasswordInput id="newPassword" autoComplete="new-password" aria-invalid={!!errors.newPassword} {...form.register("newPassword")} />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={m.isPending}>
            Update password
          </Button>
          <button type="button" className="mx-auto block text-[13px] text-muted hover:text-foreground" onClick={() => void signOut()}>
            Sign out
          </button>
        </form>
      </div>
    </div>
  );
}

export default function ChangePasswordPage() {
  return (
    <AuthGate allowPasswordChangePending fallback={<div className="min-h-dvh" />}>
      <ChangePasswordForm />
    </AuthGate>
  );
}
