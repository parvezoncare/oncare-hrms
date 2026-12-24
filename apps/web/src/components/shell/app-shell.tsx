"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight, LogOut, Menu, Search, ShieldCheck } from "lucide-react";
import { Command } from "cmdk";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";
import { ALL_NAV_ITEMS, NAV, breadcrumbsFor, isActivePath, type NavItem } from "@/lib/nav";
import { cn, initials } from "@/lib/utils";
import { Logo } from "./logo";
import { NotificationBell } from "./notification-bell";

function useVisibleNav() {
  const { can } = useAuth();
  const visible = (i: NavItem) => (i.anyOf ? i.anyOf.some((p) => can(p)) : !i.permission || can(i.permission));
  return {
    groups: NAV.map((g) => ({ ...g, items: g.items.filter(visible) })).filter((g) => g.items.length > 0),
    items: ALL_NAV_ITEMS.filter(visible),
  };
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { groups } = useVisibleNav();
  return (
    <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-5 [scrollbar-color:rgba(255,255,255,0.28)_transparent] [scrollbar-width:thin]">
      {groups.map((g) => (
        <div key={g.label}>
          <p className="px-2.5 pb-2 text-[10.5px] font-medium uppercase tracking-[0.14em] text-violet-300/60">{g.label}</p>
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const active = isActivePath(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                      active ? "bg-white/15 text-white shadow-[inset_3px_0_0_0_#d4b8ff]" : "text-violet-100/80 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <item.icon className={cn("size-4", active ? "text-white" : "text-violet-300/70 group-hover:text-white")} />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const crumbs = breadcrumbsFor(pathname);
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1 text-[13px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={`${c.label}-${i}`} className={cn("flex items-center gap-1", !last && "hidden sm:flex")}>
              {c.href && !last ? (
                <Link href={c.href} className="text-muted hover:text-foreground">
                  {c.label}
                </Link>
              ) : (
                <span className={cn("truncate", last ? "font-medium text-foreground" : "text-muted")} aria-current={last ? "page" : undefined}>
                  {c.label}
                </span>
              )}
              {!last && <ChevronRight className="size-3.5 text-subtle" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { items } = useVisibleNav();
  const { signOut } = useAuth();
  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md" className="top-[20%] translate-y-0 overflow-hidden p-0 [&>button]:hidden">
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">Search pages and actions</DialogDescription>
        <Command label="Command palette" className="flex flex-col">
          <div className="flex items-center gap-2 border-b border-border px-4">
            <Search className="size-4 text-subtle" aria-hidden />
            <Command.Input autoFocus placeholder="Search pages and actions…" className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle" />
          </div>
          <Command.List className="max-h-80 overflow-y-auto p-2">
            <Command.Empty className="px-3 py-8 text-center text-[13px] text-muted">No matching pages.</Command.Empty>
            <Command.Group heading="Go to" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle">
              {items.map((i) => (
                <Command.Item
                  key={i.href}
                  value={`${i.label} ${(i.keywords ?? []).join(" ")}`}
                  onSelect={() => go(i.href)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] data-[selected=true]:bg-primary-soft data-[selected=true]:text-primary"
                >
                  <i.icon className="size-4" aria-hidden />
                  {i.label}
                </Command.Item>
              ))}
            </Command.Group>
            <Command.Group heading="Actions" className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-subtle">
              <Command.Item
                value="sign out log out"
                onSelect={() => {
                  onOpenChange(false);
                  void signOut();
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] data-[selected=true]:bg-primary-soft data-[selected=true]:text-primary"
              >
                <LogOut className="size-4" aria-hidden />
                Sign out
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex items-center gap-2 rounded-full p-0.5 outline-offset-2 hover:bg-surface-muted" aria-label="Account menu">
          <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials(user.displayName)}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuLabel className="pb-2">
          <span className="block text-[13px] font-medium text-foreground">{user.displayName}</span>
          <span className="block truncate text-xs text-subtle">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account/security">
            <ShieldCheck /> Security
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShellSkeleton() {
  return (
    <div className="flex min-h-dvh">
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface p-4 lg:block">
        <Skeleton className="h-8 w-32" />
        <div className="mt-8 space-y-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </aside>
      <div className="flex-1 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="mt-6 h-40 w-full" />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col print:!hidden bg-gradient-to-b from-[#4a1a9e] via-[#35127f] to-[#220b5c] text-white lg:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-4">
          <Logo onDark />
        </div>
        <SidebarNav />
        <p className="border-t border-white/10 px-5 py-3 text-[11px] text-violet-300/60">HRMS for Oncare team</p>
      </aside>

      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 rounded-none rounded-r-xl border-0 bg-[#35127f] bg-gradient-to-b from-[#4a1a9e] via-[#35127f] to-[#220b5c] p-0 text-white data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left [&>button]:text-violet-200 [&>button:hover]:bg-white/10 [&>button:hover]:text-white" aria-describedby={undefined}>
          <DialogTitle className="sr-only">Navigation</DialogTitle>
          <div className="flex h-16 items-center border-b border-white/10 px-4">
            <Logo onDark />
          </div>
          <SidebarNav onNavigate={() => setMobileOpen(false)} />
        </DialogContent>
      </Dialog>

      <div className="lg:pl-64 print:pl-0">
        <header className="sticky top-0 z-20 print:hidden flex h-16 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur sm:px-6">
          <button className="rounded-md p-2 text-muted hover:bg-surface-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu className="size-5" />
          </button>
          <Breadcrumbs />
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setPaletteOpen(true)}
              className="flex h-9 items-center gap-2 rounded-md border border-border-strong bg-surface px-2.5 text-[13px] text-subtle shadow-card transition-colors hover:bg-surface-muted sm:w-64"
              aria-label="Search pages and actions"
            >
              <Search className="size-4" aria-hidden />
              <span className="hidden flex-1 text-left sm:block">Search…</span>
              <kbd className="hidden rounded border border-border bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-subtle sm:block">Ctrl K</kbd>
            </button>
            <NotificationBell />
            <UserMenu />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
