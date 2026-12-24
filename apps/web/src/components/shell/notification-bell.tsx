"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import type { NotificationDto } from "@peopleos/shared-types";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

/** The bell in the header: how many things are new, and what they are. Checks again every minute. */
export function NotificationBell() {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const count = useQuery({ queryKey: ["notifications", "count"], queryFn: () => api.notifications.unreadCount(), refetchInterval: 60_000, refetchOnWindowFocus: true });
  const list = useQuery({ queryKey: ["notifications", "list"], queryFn: () => api.notifications.list({ page: 1, pageSize: 15 }), enabled: open });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["notifications"] });
  const read = useMutation({ mutationFn: (id: string) => api.notifications.markRead(id), onSuccess: refresh });
  const readAll = useMutation({ mutationFn: () => api.notifications.readAll(), onSuccess: refresh });
  const unread = count.data?.unread ?? 0;

  const openOne = (n: NotificationDto) => {
    if (!n.read) read.mutate(n.id);
    if (n.link) router.push(n.link);
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button className="relative flex size-9 items-center justify-center rounded-full text-muted outline-offset-2 hover:bg-surface-muted hover:text-foreground" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}>
          <Bell className="size-[18px]" aria-hidden />
          {unread > 0 && <span className="absolute right-0.5 top-0.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[22rem] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
          <span className="text-[13px] font-semibold">Notifications</span>
          <button type="button" disabled={!unread || readAll.isPending} onClick={() => readAll.mutate()} className="inline-flex items-center gap-1 text-xs text-primary hover:underline disabled:text-subtle disabled:no-underline">
            <CheckCheck className="size-3.5" aria-hidden /> Mark all read
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto">
          {list.isLoading ? (
            <p className="px-3 py-6 text-center text-[13px] text-muted">Loading…</p>
          ) : !list.data?.items.length ? (
            <p className="px-3 py-8 text-center text-[13px] text-muted">Nothing yet. Approvals and decisions show up here.</p>
          ) : (
            list.data.items.map((n) => (
              <DropdownMenuItem key={n.id} onSelect={() => openOne(n)} className="items-start gap-2.5 rounded-none px-3 py-2.5">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[13px] leading-snug", n.read ? "text-muted" : "font-medium text-foreground")}>{n.title}</span>
                  {n.body && <span className="mt-0.5 block line-clamp-2 text-xs text-subtle">{n.body}</span>}
                  <span className="mt-0.5 block text-[11px] text-subtle">{ago(n.createdAt)}</span>
                </span>
              </DropdownMenuItem>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}