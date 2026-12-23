"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, KeyRound, LogOut, MoreHorizontal, Plus, Power, PowerOff, Search, ShieldCheck, ShieldOff, UserCog } from "lucide-react";
import { toast } from "sonner";
import type { UserDto } from "@peopleos/shared-types";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ApiError, api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDebounced } from "@/lib/hooks";
import { formatRelative } from "@/lib/utils";
import { GrantsEditor, SCOPE_LABELS, grantsProblem, type GrantRow } from "./grants-editor";
import { LoginHistoryDialog } from "./login-history-dialog";
import { TempPasswordDialog, type InviteStatus } from "./temp-password-dialog";

const PAGE_SIZE = 20;

function statusOf(u: UserDto): { label: string; tone: "success" | "neutral" | "warning" } {
  if (u.status === "DISABLED") return { label: "Disabled", tone: "neutral" };
  if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) return { label: "Locked", tone: "warning" };
  return { label: "Active", tone: "success" };
}

/** Loads the reference lists the grants editor needs. Requires role:read, which user admins hold. */
function useGrantOptions(enabled: boolean) {
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.roles.list(), enabled });
  const centres = useQuery({ queryKey: ["centres", "options"], queryFn: () => api.centres.list({ pageSize: 100, isActive: "true" }), enabled });
  const entities = useQuery({ queryKey: ["legal-entities", "options"], queryFn: () => api.legalEntities.list({ pageSize: 100, isActive: "true" }), enabled });
  return {
    roles: roles.data?.items ?? [],
    centres: centres.data?.items ?? [],
    entities: entities.data?.items ?? [],
    loading: roles.isLoading || centres.isLoading || entities.isLoading,
  };
}

type Action = { kind: "toggle" | "resetPassword" | "resetMfa" | "revokeSessions"; user: UserDto };

export default function UsersPage() {
  const { can, user: me } = useAuth();
  const qc = useQueryClient();
  const canManage = can("user:manage");
  const canGrant = can("role:manage");

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search);
  const [creating, setCreating] = useState(false);
  const [managing, setManaging] = useState<UserDto | null>(null);
  const [history, setHistory] = useState<UserDto | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [tempPassword, setTempPassword] = useState<{ email: string; password: string; invite?: InviteStatus } | null>(null);

  const params = { page, pageSize: PAGE_SIZE, search: debounced || undefined, status: status || undefined };
  const list = useQuery({ queryKey: ["users", params], queryFn: () => api.users.list(params), placeholderData: (p) => p });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["users"] });
    void qc.invalidateQueries({ queryKey: ["setup-summary"] });
  };

  const run = useMutation({
    mutationFn: async (a: Action) => {
      switch (a.kind) {
        case "toggle":
          await api.users.setStatus(a.user.id, a.user.status === "ACTIVE" ? "DISABLED" : "ACTIVE");
          return null;
        case "resetPassword":
          return (await api.users.resetPassword(a.user.id)).temporaryPassword;
        case "resetMfa":
          await api.users.resetMfa(a.user.id);
          return null;
        case "revokeSessions":
          await api.users.revokeSessions(a.user.id);
          return null;
      }
    },
    onSuccess: (pw, a) => {
      setAction(null);
      refresh();
      if (a.kind === "resetPassword" && pw) setTempPassword({ email: a.user.email, password: pw });
      else toast.success({ toggle: a.user.status === "ACTIVE" ? "User disabled" : "User enabled", resetMfa: "Two-factor authentication reset", revokeSessions: "Signed out everywhere", resetPassword: "" }[a.kind]);
    },
    onError: (e) => {
      setAction(null);
      toast.error(errorMessage(e));
    },
  });

  const columns: Column<UserDto>[] = [
    {
      key: "user",
      header: "User",
      cell: (u) => (
        <div>
          <div className="font-medium">
            {u.displayName}
            {u.id === me.id && <span className="ml-1.5 text-xs font-normal text-subtle">(you)</span>}
          </div>
          <div className="text-xs text-subtle">{u.email}</div>
        </div>
      ),
    },
    {
      key: "roles",
      header: "Access",
      hideOnMobile: true,
      cell: (u) =>
        u.grants.length === 0 ? (
          <span className="text-subtle">None</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {u.grants.map((g) => (
              <Badge key={g.id} tone="primary" title={g.centre ? `${SCOPE_LABELS[g.scopeType]}: ${g.centre.name}` : SCOPE_LABELS[g.scopeType]}>
                {g.role.name}
                {g.centre ? ` · ${g.centre.code}` : ""}
              </Badge>
            ))}
          </div>
        ),
    },
    { key: "mfa", header: "2FA", hideOnMobile: true, cell: (u) => (u.mfaEnabled ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>) },
    { key: "last", header: "Last sign-in", hideOnMobile: true, cell: (u) => <span className="text-muted">{formatRelative(u.lastLoginAt)}</span> },
    { key: "status", header: "Status", cell: (u) => <Badge tone={statusOf(u).tone}>{statusOf(u).label}</Badge> },
    ...(canManage || canGrant
      ? [
          {
            key: "actions",
            header: "",
            className: "w-12 text-right",
            cell: (u: UserDto) => (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${u.displayName}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  {canGrant && (
                    <DropdownMenuItem onSelect={() => setManaging(u)}>
                      <UserCog /> Manage access
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => setHistory(u)}>
                    <History /> Sign-in history
                  </DropdownMenuItem>
                  {canManage && u.id !== me.id && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setAction({ kind: "resetPassword", user: u })}>
                        <KeyRound /> Reset password
                      </DropdownMenuItem>
                      {u.mfaEnabled && (
                        <DropdownMenuItem onSelect={() => setAction({ kind: "resetMfa", user: u })}>
                          <ShieldOff /> Reset two-factor
                        </DropdownMenuItem>
                      )}
                      {can("session:revoke_any") && (
                        <DropdownMenuItem onSelect={() => setAction({ kind: "revokeSessions", user: u })}>
                          <LogOut /> Sign out everywhere
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem danger={u.status === "ACTIVE"} onSelect={() => setAction({ kind: "toggle", user: u })}>
                        {u.status === "ACTIVE" ? <PowerOff /> : <Power />} {u.status === "ACTIVE" ? "Disable account" : "Enable account"}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          } satisfies Column<UserDto>,
        ]
      : []),
  ];

  const copy: Record<Action["kind"], { title: string; body: string; confirm: string; danger?: boolean }> = {
    toggle: { title: "Disable this account?", body: "They will be signed out immediately and cannot sign in until you enable the account again.", confirm: "Disable", danger: true },
    resetPassword: { title: "Reset password?", body: "A new one-time password will be generated and the user will be signed out everywhere.", confirm: "Reset password" },
    resetMfa: { title: "Reset two-factor authentication?", body: "Use this when the user lost their device. They will be signed out and can enrol again.", confirm: "Reset", danger: true },
    revokeSessions: { title: "Sign out everywhere?", body: "All of this user’s active sessions on web and mobile end immediately.", confirm: "Sign out" },
  };
  const active = action ? (action.kind === "toggle" && action.user.status !== "ACTIVE" ? { ...copy.toggle, title: "Enable this account?", body: "The user will be able to sign in again.", confirm: "Enable", danger: false } : copy[action.kind]) : null;

  return (
    <>
      <PageHeader
        title="Users"
        description="Sign-in accounts and what each person can access. Access is granted through roles, scoped to the organization, a legal entity or a single centre."
        actions={
          canManage && (
            <Button onClick={() => setCreating(true)}>
              <Plus /> Add user
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name or email…"
              className="pl-9"
              aria-label="Search users"
            />
          </div>
          <Select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="sm:w-40"
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="DISABLED">Disabled</option>
            <option value="LOCKED">Locked</option>
          </Select>
        </div>
        {list.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={list.data?.items}
            loading={list.isLoading}
            page={page}
            pageSize={PAGE_SIZE}
            total={list.data?.total}
            onPageChange={setPage}
            empty={
              <DefaultEmpty
                title={debounced || status ? "No users match your filters" : "No users yet"}
                description={debounced || status ? "Try a different search or clear the filters." : "Add the first account to give someone access."}
                action={!debounced && !status && canManage && <Button onClick={() => setCreating(true)}><Plus /> Add user</Button>}
              />
            }
          />
        )}
      </Card>

      {creating && (
        <CreateUserDialog
          onClose={() => setCreating(false)}
          onCreated={(email, password, invite) => {
            setCreating(false);
            refresh();
            setTempPassword({ email, password, invite });
          }}
        />
      )}
      {managing && (
        <ManageAccessDialog
          user={managing}
          onClose={() => setManaging(null)}
          onSaved={() => {
            setManaging(null);
            refresh();
          }}
        />
      )}
      {history && <LoginHistoryDialog userId={history.id} name={history.displayName} onClose={() => setHistory(null)} />}
      {tempPassword && <TempPasswordDialog email={tempPassword.email} password={tempPassword.password} invite={tempPassword.invite} onClose={() => setTempPassword(null)} />}
      <ConfirmDialog
        open={!!action}
        onOpenChange={(o) => !o && setAction(null)}
        title={active?.title ?? ""}
        description={active ? `${action!.user.displayName}: ${active.body}` : ""}
        confirmLabel={active?.confirm}
        danger={active?.danger}
        loading={run.isPending}
        onConfirm={() => action && run.mutate(action)}
      />
    </>
  );
}

function CreateUserDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (email: string, password: string, invite: InviteStatus) => void }) {
  const [sendInvite, setSendInvite] = useState(true);
  const opts = useGrantOptions(true);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [attempted, setAttempted] = useState(false);
  const problem = useMemo(() => grantsProblem(grants), [grants]);

  const create = useMutation({
    mutationFn: () => api.users.create({ email, displayName, grants, sendInvite }),
    onSuccess: (r) => {
      toast.success("User created");
      onCreated(r.user.email, r.temporaryPassword, r.invite);
    },
    onError: (e) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else if (e instanceof ApiError && e.code === "EMAIL_IN_USE") setErrors({ email: e.message });
      else toast.error(errorMessage(e));
    },
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <form
          noValidate
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            setErrors({});
            setAttempted(true);
            if (problem) return;
            create.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>Add user</DialogTitle>
            <DialogDescription>They receive a one-time password and must choose their own at first sign-in.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="u-name" required error={errors.displayName}>
                <Input id="u-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="off" required />
              </Field>
              <Field label="Work email" htmlFor="u-email" required error={errors.email}>
                <Input id="u-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required />
              </Field>
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
              <input type="checkbox" className="mt-0.5 size-4 rounded border-border-strong accent-[#7126D9]" checked={sendInvite} onChange={(e) => setSendInvite(e.target.checked)} />
              <span>
                Email an invitation with a link to set their password
                <span className="block text-xs text-subtle">Recommended. A temporary password is shown to you either way.</span>
              </span>
            </label>
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-medium">
                <ShieldCheck className="size-4 text-subtle" aria-hidden /> Access
              </h3>
              <GrantsEditor rows={grants} onChange={setGrants} roles={opts.roles} centres={opts.centres} legalEntities={opts.entities} />
              {attempted && problem && (
                <p role="alert" className="mt-2 text-[13px] text-danger">
                  {problem}
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending} disabled={!email || !displayName}>
              Create user
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ManageAccessDialog({ user, onClose, onSaved }: { user: UserDto; onClose: () => void; onSaved: () => void }) {
  const opts = useGrantOptions(true);
  const [grants, setGrants] = useState<GrantRow[]>(
    user.grants.map((g) => ({ roleId: g.role.id, scopeType: g.scopeType, centreId: g.centreId, legalEntityId: g.legalEntityId })),
  );
  const problem = grantsProblem(grants);
  const save = useMutation({
    mutationFn: () => api.users.replaceGrants(user.id, grants),
    onSuccess: () => {
      toast.success("Access updated. It applies on the user’s next request.");
      onSaved();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Manage access</DialogTitle>
          <DialogDescription>
            {user.displayName} · {user.email}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <GrantsEditor rows={grants} onChange={setGrants} roles={opts.roles} centres={opts.centres} legalEntities={opts.entities} />
          {problem && <p className="mt-3 text-[13px] text-danger">{problem}</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button loading={save.isPending} disabled={!!problem || opts.loading} onClick={() => save.mutate()}>
            Save access
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
