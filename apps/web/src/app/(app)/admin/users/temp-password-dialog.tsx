"use client";

import { useState } from "react";
import { Check, Copy, MailCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface InviteStatus {
  requested: boolean;
  delivered: boolean;
  reason?: string;
}

export function TempPasswordDialog({ email, password, invite, onClose }: { email: string; password: string; invite?: InviteStatus; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Account created</DialogTitle>
          <DialogDescription>
            {email} must choose their own password at first sign-in.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {invite?.delivered && (
            <p className="flex gap-2 rounded-md bg-success-soft px-3 py-2 text-[13px] text-success" role="status">
              <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
              An email with a set-password link was sent to {email}.
            </p>
          )}
          {invite?.requested && !invite.delivered && (
            <p className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning" role="status">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {invite.reason === "SMTP_NOT_CONFIGURED" ? "Email is not set up on this server yet, so no email was sent." : "The email could not be sent."} Share the temporary password below instead.
            </p>
          )}
          <div>
            <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-subtle">Temporary password</p>
            <div className="flex items-center gap-2 rounded-lg border border-border-strong bg-surface-muted px-3 py-2.5">
              <code className="flex-1 select-all break-all font-mono text-[13px]" data-testid="temp-password">
                {password}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(password);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
          <p className="flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-[13px] text-warning">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            This is the only time the password is shown. It is not stored in readable form.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
