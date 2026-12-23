"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

/** Shows whether outgoing email is set up and lets an administrator send a test message. */
export function EmailCard() {
  const { user } = useAuth();
  const [to, setTo] = useState("");
  const status = useQuery({ queryKey: ["system", "email"], queryFn: () => api.system.emailStatus() });
  const test = useMutation({
    mutationFn: () => api.system.sendTestEmail(to.trim() || undefined),
    onSuccess: (r) => {
      if (r.delivered) toast.success(`Test email sent to ${r.to}`);
      else if (r.reason === "SMTP_NOT_CONFIGURED") toast.warning("Email is not set up yet. Add the SMTP details to the server settings first.");
      else toast.error("The mail server refused the message. Check the SMTP details.");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Email</CardTitle>
          <CardDescription>Used for invitations and password resets. The mail server details are set by whoever runs the server.</CardDescription>
        </div>
        {status.data && <Badge tone={status.data.configured ? "success" : "warning"}>{status.data.configured ? "Connected" : "Not set up"}</Badge>}
      </CardHeader>
      <CardContent className="space-y-4">
        {status.isLoading ? (
          <Skeleton className="h-9 w-full" />
        ) : (
          <>
            <p className="flex items-center gap-2 text-[13px] text-muted">
              <Mail className="size-4 text-subtle" aria-hidden />
              Emails are sent from <span className="font-medium text-foreground">{status.data?.from ?? "—"}</span>
            </p>
            {!status.data?.configured && (
              <p className="rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning" role="status">
                No mail server is configured, so no email leaves the system. Invitations will show a temporary password to share instead.
              </p>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <Field label="Send a test email to" htmlFor="test-to" help={`Leave empty to send to ${user.email}`} className="flex-1">
                <Input id="test-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder={user.email} />
              </Field>
              <Button type="button" variant="secondary" loading={test.isPending} onClick={() => test.mutate()}>
                <Send /> Send test email
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
