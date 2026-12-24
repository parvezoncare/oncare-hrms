"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { ChevronDown, Maximize2, Minus, Plus, Search, Users } from "lucide-react";
import type { OrgChartItemDto } from "@peopleos/shared-types";
import { cn } from "@/lib/utils";
import { EmployeeAvatar } from "./employee-avatar";

export interface TreeNode extends OrgChartItemDto {
  children: TreeNode[];
  /** A heading that gathers people (not an employee). */
  group?: boolean;
}

export const ROOT_ID = "__company";
export const UNMANAGED_ID = "__unmanaged";

/** Builds the reporting tree. Anyone whose manager is not in the list (or would form a loop) starts their own branch. */
export function buildTree(items: OrgChartItemDto[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>(items.map((i) => [i.id, { ...i, children: [] }]));
  const roots: TreeNode[] = [];
  for (const n of nodes.values()) {
    let parent = n.managerId ? nodes.get(n.managerId) : undefined;
    // Walk up: if we meet ourselves the data has a loop, so treat this person as a root.
    for (let p = parent, i = 0; p && i < 100; p = p.managerId ? nodes.get(p.managerId) : undefined, i++) {
      if (p.id === n.id) {
        parent = undefined;
        break;
      }
    }
    (parent ? parent.children : roots).push(n);
  }
  const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name);
  const sort = (list: TreeNode[]) => {
    list.sort(byName);
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

export function countBelow(n: TreeNode): number {
  // Headings that only gather people are not counted.
  return n.children.reduce((sum, c) => sum + (c.group ? 0 : 1) + countBelow(c), 0);
}

const heading = (id: string, name: string, children: TreeNode[]): TreeNode => ({ id, employeeCode: "", name, designation: null, department: null, centre: null, managerId: null, hasPhoto: false, children, group: true });

/**
 * What the chart draws: one company node on top of everyone who has people reporting to them, and
 * a group for people who have no manager and no team (so they do not spread the chart sideways).
 */
export function chartRoot(tree: TreeNode[]): TreeNode | null {
  if (!tree.length) return null;
  const leaves = tree.filter((r) => r.children.length === 0);
  const leads = tree.filter((r) => r.children.length > 0);
  const top = [...leads, ...(leaves.length ? [heading(UNMANAGED_ID, leaves.length === tree.length ? "People" : "No reporting manager set", leaves)] : [])];
  if (top.length === 1 && !top[0]!.group) return top[0]!;
  return heading(ROOT_ID, "Oncare", top);
}

/** Ids that have something to open, with the ones to show open at first (the top two levels). */
export function defaultOpen(root: TreeNode | null): Set<string> {
  const s = new Set<string>();
  const walk = (n: TreeNode, depth: number) => {
    if (n.children.length && (depth < 2 || (n.group && n.children.length <= 12))) s.add(n.id);
    n.children.forEach((c) => walk(c, depth + 1));
  };
  if (root) walk(root, 0);
  return s;
}

export function openableIds(root: TreeNode | null): string[] {
  const ids: string[] = [];
  const walk = (n: TreeNode) => {
    if (n.children.length) ids.push(n.id);
    n.children.forEach(walk);
  };
  if (root) walk(root);
  return ids;
}

const LINE = "bg-primary/25";
const CARD_W = 180;
/** One accent per level, so the eye can follow a level across the chart. */
const LEVEL = ["#7126D9", "#4A2CC4", "#0891B2", "#059669", "#D97706", "#DB2777"];
const levelColor = (depth: number) => LEVEL[Math.min(Math.max(depth - 1, 0), LEVEL.length - 1)]!;

interface Ctx {
  open: Set<string>;
  toggle: (id: string) => void;
  focusId: string | null;
}

/**
 * A card that leans towards the pointer, with a soft highlight that follows it and the picture
 * lifted off the surface. Set through CSS variables so moving the mouse does not re-render the chart.
 */
function useTilt(max: number) {
  const ref = useRef<HTMLDivElement>(null);
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--rx", `${((0.5 - y) * 2 * max).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(x * 100).toFixed(0)}%`);
    el.style.setProperty("--my", `${(y * 100).toFixed(0)}%`);
  };
  const onPointerLeave = () => {
    const el = ref.current;
    if (!el) return;
    for (const k of ["--rx", "--ry"]) el.style.setProperty(k, "0deg");
    el.style.setProperty("--mx", "50%");
    el.style.setProperty("--my", "0%");
  };
  return { ref, onPointerMove, onPointerLeave };
}

const RAISED = "shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_1px_2px_rgba(40,20,90,0.10),0_8px_18px_-6px_rgba(60,30,130,0.28),0_18px_30px_-12px_rgba(60,30,130,0.20)]";

function Card({ node, ctx, depth, compact }: { node: TreeNode; ctx: Ctx; depth: number; compact?: boolean }) {
  const tilt = useTilt(compact ? 5 : 7);
  const hasKids = node.children.length > 0;
  const isOpen = ctx.open.has(node.id);
  const below = hasKids ? countBelow(node) : 0;
  const toggle = hasKids && (
    <button
      type="button"
      onClick={() => ctx.toggle(node.id)}
      aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.name}`}
      className="absolute -bottom-3 left-1/2 z-10 flex h-6 -translate-x-1/2 items-center gap-0.5 rounded-full border border-border-strong bg-gradient-to-b from-white to-surface-muted px-1.5 text-[11px] font-medium tabular-nums text-muted shadow-[0_3px_6px_-1px_rgba(60,30,130,0.35)] transition-transform hover:-translate-y-px hover:text-foreground active:translate-y-0"
    >
      {below}
      <ChevronDown className={cn("size-3 transition-transform", isOpen && "rotate-180")} aria-hidden />
    </button>
  );
  const stage = "[perspective:700px]";
  const body = "relative rounded-xl [transform-style:preserve-3d] transition-[transform,box-shadow] duration-150 ease-out [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] will-change-transform";
  const gloss = <span aria-hidden className="pointer-events-none absolute inset-0 rounded-xl opacity-0 transition-opacity duration-150 group-hover/card:opacity-100" style={{ background: "radial-gradient(180px circle at var(--mx,50%) var(--my,0%), rgba(255,255,255,0.65), transparent 60%)" }} />;

  if (node.group) {
    const isRoot = node.id === ROOT_ID;
    return (
      <div className={cn("group/card", stage)} style={{ width: compact ? undefined : CARD_W }}>
        <div
          ref={tilt.ref}
          onPointerMove={tilt.onPointerMove}
          onPointerLeave={tilt.onPointerLeave}
          className={cn(body, "flex items-center gap-2 px-3 py-2.5", isRoot ? "bg-gradient-to-br from-[#8B3DF0] to-[#4A2CC4] text-white shadow-[0_1px_0_rgba(255,255,255,0.35)_inset,0_10px_22px_-6px_rgba(74,44,196,0.7)]" : cn("border border-dashed border-border-strong bg-gradient-to-b from-surface to-surface-muted", RAISED))}
        >
          {gloss}
          <Users className={cn("size-4 shrink-0 [transform:translateZ(14px)]", isRoot ? "text-white" : "text-primary")} aria-hidden />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold">{node.name}</div>
            <div className={cn("text-[11px]", isRoot ? "text-white/80" : "text-subtle")}>{countBelow(node)} people</div>
          </div>
          {toggle}
        </div>
      </div>
    );
  }
  const focused = ctx.focusId === node.id;
  return (
    <div id={`org-node-${node.id}`} className={cn("group/card", stage)} style={{ width: compact ? undefined : CARD_W }}>
      <div
        ref={tilt.ref}
        onPointerMove={tilt.onPointerMove}
        onPointerLeave={tilt.onPointerLeave}
        className={cn(body, "overflow-visible border bg-gradient-to-b from-surface to-surface-muted/80 hover:-translate-y-0.5", compact ? "px-2 py-1.5" : "px-2.5 py-2", RAISED, focused ? "border-primary ring-2 ring-primary/50" : "border-border")}
      >
        <span aria-hidden className="absolute inset-x-3 top-0 h-[3px] rounded-b-full" style={{ background: levelColor(depth) }} />
        {gloss}
        <div className="flex items-center gap-2">
          <span className="rounded-full shadow-[0_4px_8px_-1px_rgba(40,20,90,0.45)] ring-2 ring-white [transform:translateZ(18px)]">
            <EmployeeAvatar id={node.id} name={node.name} hasPhoto={node.hasPhoto} className={compact ? "size-7 text-[10px]" : "size-9"} />
          </span>
          <div className="min-w-0 flex-1 [transform:translateZ(8px)]">
            <Link href={`/employees/${node.id}`} className="block truncate text-[13px] font-semibold leading-tight hover:text-primary hover:underline" title={node.name}>
              {node.name}
            </Link>
            <div className="truncate text-[11px] leading-tight text-muted" title={node.designation ?? undefined}>
              {node.designation ?? "—"}
            </div>
          </div>
        </div>
        {!compact && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-subtle">
            <span className="truncate" title={[node.department, node.centre].filter(Boolean).join(" · ")}>
              {[node.department, node.centre].filter(Boolean).join(" · ")}
            </span>
            <span className="shrink-0 font-mono">{node.employeeCode}</span>
          </div>
        )}
        {toggle}
      </div>
    </div>
  );
}

/** A small dot where a line meets a card, so the joints read as connections. */
const Dot = ({ className }: { className?: string }) => <span aria-hidden className={cn("absolute z-0 size-1.5 -translate-x-1/2 rounded-full bg-primary/60 shadow-[0_0_0_2px_rgba(255,255,255,0.9)]", className)} />;

/** One person with their team below. People whose team is only single people are stacked down a rail instead of spread across. */
function Branch({ node, ctx, position, depth }: { node: TreeNode; ctx: Ctx; position: "only" | "first" | "middle" | "last" | "top"; depth: number }) {
  const isOpen = ctx.open.has(node.id) && node.children.length > 0;
  const stack = isOpen && node.children.length >= 3 && node.children.every((c) => c.children.length === 0);
  return (
    <li role="treeitem" aria-expanded={node.children.length ? isOpen : undefined} aria-label={node.name} className={cn("relative flex flex-col items-center px-2", position === "top" ? "pt-0" : "pt-5")} style={stack ? { width: CARD_W + 48 } : undefined}>
      {position !== "top" && (
        <>
          {position !== "only" && <span aria-hidden className={cn("absolute top-0 h-0.5", LINE, position === "first" ? "left-1/2 right-0" : position === "last" ? "left-0 right-1/2" : "left-0 right-0")} />}
          <span aria-hidden className={cn("absolute left-1/2 top-0 h-5 w-0.5 -translate-x-1/2", LINE)} />
          <Dot className="left-1/2 top-[18px]" />
        </>
      )}
      <Card node={node} ctx={ctx} depth={depth} />
      {isOpen && !stack && (
        <>
          <span aria-hidden className={cn("h-5 w-0.5", LINE)} />
          <ul role="group" className="flex items-start">
            {node.children.map((c, i, all) => (
              <Branch key={c.id} node={c} ctx={ctx} depth={depth + 1} position={all.length === 1 ? "only" : i === 0 ? "first" : i === all.length - 1 ? "last" : "middle"} />
            ))}
          </ul>
        </>
      )}
      {isOpen && stack && (
        <ul role="group" className="mt-5 w-full pl-4">
          {node.children.map((c, i, all) => (
            <li key={c.id} role="treeitem" aria-label={c.name} className="relative pb-2.5 pl-4">
              <span aria-hidden className={cn("absolute left-0 top-0 w-0.5", LINE, i === all.length - 1 ? "h-[22px]" : "h-full")} />
              <span aria-hidden className={cn("absolute left-0 top-[22px] h-0.5 w-4", LINE)} />
              <Card node={c} ctx={ctx} depth={depth + 1} compact />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
const ZOOMS = [0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5];

export function OrgChartView({ root, open, setOpen }: { root: TreeNode | null; open: Set<string>; setOpen: (next: Set<string>) => void }) {
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const { parentOf, people } = useMemo(() => {
    const parent = new Map<string, string | null>();
    const list: TreeNode[] = [];
    const walk = (n: TreeNode, p: string | null) => {
      parent.set(n.id, p);
      if (!n.group) list.push(n);
      n.children.forEach((c) => walk(c, n.id));
    };
    if (root) walk(root, null);
    return { parentOf: parent, people: list };
  }, [root]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return people.filter((p) => p.name.toLowerCase().includes(q) || p.employeeCode.toLowerCase().includes(q)).slice(0, 8);
  }, [people, query]);

  const toggle = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setOpen(next);
  };

  const find = (id: string) => {
    const next = new Set(open);
    for (let p = parentOf.get(id) ?? null, i = 0; p && i < 100; p = parentOf.get(p) ?? null, i++) next.add(p);
    setOpen(next);
    setFocusId(id);
    setQuery("");
  };
  useEffect(() => {
    if (!focusId) return;
    const t = setTimeout(() => document.getElementById(`org-node-${focusId}`)?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }), 60);
    return () => clearTimeout(t);
  }, [focusId, open]);

  // Open centred on the top of the chart, zoomed out just enough to see the whole top of it.
  const shownKey = `${root?.id ?? ""}:${people.length}`;
  useEffect(() => {
    const el = scroller.current;
    const content = inner.current;
    if (!el || !content || !people.length) return;
    const natural = content.scrollWidth / zoom;
    setZoom(Math.max(0.6, Math.min(1, Math.floor((el.clientWidth / natural) * 100) / 100)));
    const t = setTimeout(() => el.scrollTo({ left: Math.max(0, (el.scrollWidth - el.clientWidth) / 2), top: 0 }), 60);
    return () => clearTimeout(t);
    // Only when a different set of people is shown, not on every zoom or expand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);

  const step = (dir: 1 | -1) => {
    const i = ZOOMS.findIndex((z) => z >= zoom - 0.001);
    setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? ZOOMS.length - 1 : i) + dir))]!);
  };
  const fit = () => {
    if (!scroller.current || !inner.current) return;
    const natural = inner.current.scrollWidth / zoom;
    setZoom(Math.max(0.3, Math.min(1, Math.floor((scroller.current.clientWidth / natural) * 100) / 100)));
    scroller.current.scrollTo({ left: 0 });
  };

  // Drag the background to move around a chart wider than the screen.
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("a,button,input")) return;
    drag.current = { x: e.clientX, y: e.clientY, left: scroller.current?.scrollLeft ?? 0, top: scroller.current?.scrollTop ?? 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !scroller.current) return;
    scroller.current.scrollLeft = d.left - (e.clientX - d.x);
    scroller.current.scrollTop = d.top - (e.clientY - d.y);
  };
  const up = () => {
    drag.current = null;
  };

  const ctx: Ctx = { open, toggle, focusId };
  if (!root) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a person…"
            aria-label="Find a person in the chart"
            className="h-8 w-56 rounded-md border border-border bg-surface pl-8 pr-2 text-[13px] outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/30"
          />
          {matches.length > 0 && (
            <ul className="absolute left-0 top-9 z-30 w-72 overflow-hidden rounded-lg border border-border bg-surface shadow-lg" role="listbox" aria-label="Matching people">
              {matches.map((m) => (
                <li key={m.id} role="option" aria-selected={false}>
                  <button type="button" onClick={() => find(m.id)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-muted">
                    <EmployeeAvatar id={m.id} name={m.name} hasPhoto={m.hasPhoto} className="size-6 text-[10px]" />
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    <span className="shrink-0 text-xs text-subtle">{m.employeeCode}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" onClick={() => step(-1)} aria-label="Zoom out" className="flex size-8 items-center justify-center rounded-md border border-border hover:bg-surface-muted">
            <Minus className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => setZoom(1)} aria-label="Reset zoom" className="h-8 min-w-12 rounded-md border border-border px-2 text-xs tabular-nums hover:bg-surface-muted">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={() => step(1)} aria-label="Zoom in" className="flex size-8 items-center justify-center rounded-md border border-border hover:bg-surface-muted">
            <Plus className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={fit} aria-label="Fit to screen" title="Fit to screen" className="flex size-8 items-center justify-center rounded-md border border-border hover:bg-surface-muted">
            <Maximize2 className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div ref={scroller} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="max-h-[72vh] min-h-[460px] cursor-grab touch-pan-x touch-pan-y overflow-auto bg-[radial-gradient(circle_at_1px_1px,rgba(113,38,217,0.14)_1px,transparent_0)] [background-size:22px_22px] active:cursor-grabbing" aria-label="Org chart, drag to move around">
        <div ref={inner} className="mx-auto w-max p-8" style={{ zoom }}>
          <ul role="tree" aria-label="Reporting structure" className="flex justify-center">
            <Branch node={root} ctx={ctx} position="top" depth={0} />
          </ul>
        </div>
      </div>
    </div>
  );
}
