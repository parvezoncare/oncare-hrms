"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import Link from "next/link";
import { ChevronDown, Maximize2, Minus, Plus, Search, Users, X } from "lucide-react";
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

const CARD_W = 180;
/** One accent per level, so the eye can follow a level across the chart. */
const LEVEL = ["#7126D9", "#4A2CC4", "#0891B2", "#059669", "#D97706", "#DB2777"];
const levelColor = (depth: number) => LEVEL[Math.min(Math.max(depth - 1, 0), LEVEL.length - 1)]!;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 1.8;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Ctx {
  open: Set<string>;
  toggle: (id: string) => void;
  selectedId: string | null;
  /** Ids on the line of whoever the pointer is over (them, their managers, their teams); null when nothing is hovered. */
  lit: Set<string> | null;
  hover: (id: string | null) => void;
}

/**
 * A card that follows the pointer like a physical object: it leans towards it, settles back with a
 * little spring when it leaves, and dips when pressed. A highlight moves under the pointer. All of
 * it is written straight to the element, so moving the mouse never re-renders the chart.
 */
function useTilt(max: number) {
  const ref = useRef<HTMLDivElement>(null);
  const s = useRef({ rx: 0, ry: 0, sc: 1, trx: 0, try: 0, tsc: 1, vrx: 0, vry: 0, vsc: 0, raf: 0 });
  const paint = () => {
    const el = ref.current;
    if (el) el.style.transform = `rotateX(${s.current.rx.toFixed(2)}deg) rotateY(${s.current.ry.toFixed(2)}deg) scale(${s.current.sc.toFixed(4)})`;
  };
  const step = () => {
    const v = s.current;
    // A damped spring per axis: it overshoots a hair and settles, which reads as weight.
    const k = 0.22;
    const d = 0.62;
    v.vrx = (v.vrx + (v.trx - v.rx) * k) * d;
    v.vry = (v.vry + (v.try - v.ry) * k) * d;
    v.vsc = (v.vsc + (v.tsc - v.sc) * k) * d;
    v.rx += v.vrx;
    v.ry += v.vry;
    v.sc += v.vsc;
    paint();
    const still = Math.abs(v.vrx) + Math.abs(v.vry) + Math.abs(v.vsc) < 0.002 && Math.abs(v.trx - v.rx) < 0.02 && Math.abs(v.try - v.ry) < 0.02 && Math.abs(v.tsc - v.sc) < 0.0005;
    v.raf = still ? 0 : requestAnimationFrame(step);
  };
  const wake = () => {
    if (!s.current.raf) s.current.raf = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(s.current.raf), []);
  const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    ref,
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      const el = ref.current;
      if (!el || e.pointerType !== "mouse" || calm()) return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      s.current.trx = (0.5 - y) * 2 * max;
      s.current.try = (x - 0.5) * 2 * max;
      el.style.setProperty("--mx", `${(x * 100).toFixed(0)}%`);
      el.style.setProperty("--my", `${(y * 100).toFixed(0)}%`);
      wake();
    },
    onPointerLeave: () => {
      s.current.trx = 0;
      s.current.try = 0;
      s.current.tsc = 1;
      wake();
    },
    onPointerDown: () => {
      if (calm()) return;
      s.current.tsc = 0.975;
      wake();
      // The chart captures the pointer while it is down, so the release has to be heard on the window.
      window.addEventListener("pointerup", () => {
        s.current.tsc = 1;
        wake();
      }, { once: true });
    },
  };
}

const RAISED = "shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_1px_2px_rgba(40,20,90,0.10),0_8px_18px_-6px_rgba(60,30,130,0.28),0_18px_30px_-12px_rgba(60,30,130,0.20)]";
const RAISED_HOVER = "hover:shadow-[0_1px_0_rgba(255,255,255,0.9)_inset,0_2px_4px_rgba(40,20,90,0.12),0_14px_26px_-6px_rgba(60,30,130,0.38),0_30px_44px_-14px_rgba(60,30,130,0.30)]";

function Card({ node, ctx, depth, compact }: { node: TreeNode; ctx: Ctx; depth: number; compact?: boolean }) {
  const tilt = useTilt(compact ? 5 : 7);
  const hasKids = node.children.length > 0;
  const isOpen = ctx.open.has(node.id);
  const below = hasKids ? countBelow(node) : 0;
  const dim = !!ctx.lit && !ctx.lit.has(node.id);
  const selected = ctx.selectedId === node.id;
  const toggle = hasKids && (
    <button
      type="button"
      onClick={() => ctx.toggle(node.id)}
      aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.name}`}
      className="absolute -bottom-3 left-1/2 z-10 flex h-6 -translate-x-1/2 items-center gap-0.5 rounded-full border border-border-strong bg-gradient-to-b from-white to-surface-muted px-1.5 text-[11px] font-medium tabular-nums text-muted shadow-[0_3px_6px_-1px_rgba(60,30,130,0.35)] transition-transform hover:-translate-y-px hover:text-foreground active:translate-y-0"
    >
      {below}
      <ChevronDown className={cn("size-3 transition-transform duration-300", isOpen && "rotate-180")} aria-hidden />
    </button>
  );
  const stage = cn("[perspective:700px] transition-opacity duration-200", dim && "opacity-35");
  const body = "relative rounded-xl [transform-style:preserve-3d] transition-shadow duration-200 will-change-transform";
  const events = { onPointerMove: tilt.onPointerMove, onPointerLeave: tilt.onPointerLeave, onPointerDown: tilt.onPointerDown };
  const gloss = <span aria-hidden className="pointer-events-none absolute inset-0 rounded-xl opacity-0 transition-opacity duration-150 group-hover/card:opacity-100" style={{ background: "radial-gradient(180px circle at var(--mx,50%) var(--my,0%), rgba(255,255,255,0.7), transparent 60%)" }} />;

  if (node.group) {
    const isRoot = node.id === ROOT_ID;
    return (
      <div className={cn("group/card", stage)} style={{ width: compact ? undefined : CARD_W }}>
        <div
          ref={tilt.ref}
          {...events}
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
  return (
    <div id={`org-node-${node.id}`} data-org-node={node.id} className={cn("group/card", stage)} style={{ width: compact ? undefined : CARD_W }} onPointerEnter={() => ctx.hover(node.id)} onPointerLeave={() => ctx.hover(null)}>
      <div
        ref={tilt.ref}
        {...events}
        className={cn(body, "cursor-pointer overflow-visible border bg-gradient-to-b from-surface to-surface-muted/80", RAISED, RAISED_HOVER, compact ? "px-2 py-1.5" : "px-2.5 py-2", selected ? "border-primary ring-2 ring-primary/50" : "border-border")}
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
const Dot = ({ className, on }: { className?: string; on: boolean }) => <span aria-hidden className={cn("absolute z-0 size-1.5 -translate-x-1/2 rounded-full shadow-[0_0_0_2px_rgba(255,255,255,0.9)] transition-colors duration-200", on ? "bg-primary" : "bg-primary/50", className)} />;

/** One person with their team below. People whose team is only single people are stacked down a rail instead of spread across. */
function Branch({ node, ctx, position, depth }: { node: TreeNode; ctx: Ctx; position: "only" | "first" | "middle" | "last" | "top"; depth: number }) {
  const isOpen = ctx.open.has(node.id) && node.children.length > 0;
  const stack = isOpen && node.children.length >= 3 && node.children.every((c) => c.children.length === 0);
  // Lines are strongest along the line of whoever the pointer is over, and fade for everyone else.
  const tone = (id: string) => (!ctx.lit ? "bg-primary/25" : ctx.lit.has(id) ? "bg-primary" : "bg-primary/10");
  const mine = tone(node.id);
  return (
    <li role="treeitem" aria-expanded={node.children.length ? isOpen : undefined} aria-label={node.name} className={cn("relative flex flex-col items-center px-2", position === "top" ? "pt-0" : "pt-5")} style={stack ? { width: CARD_W + 48 } : undefined}>
      {position !== "top" && (
        <>
          {position !== "only" && <span aria-hidden className={cn("absolute top-0 h-0.5 transition-colors duration-200", mine, position === "first" ? "left-1/2 right-0" : position === "last" ? "left-0 right-1/2" : "left-0 right-0")} />}
          <span aria-hidden className={cn("absolute left-1/2 top-0 h-5 w-0.5 -translate-x-1/2 transition-colors duration-200", mine)} />
          <Dot on={!!ctx.lit?.has(node.id)} className="left-1/2 top-[18px]" />
        </>
      )}
      <Card node={node} ctx={ctx} depth={depth} />
      {isOpen && !stack && (
        <>
          <span aria-hidden className={cn("h-5 w-0.5 transition-colors duration-200", ctx.lit ? (ctx.lit.has(node.id) ? "bg-primary" : "bg-primary/10") : "bg-primary/25")} />
          <ul role="group" className="flex items-start animate-in fade-in slide-in-from-top-2 duration-300">
            {node.children.map((c, i, all) => (
              <Branch key={c.id} node={c} ctx={ctx} depth={depth + 1} position={all.length === 1 ? "only" : i === 0 ? "first" : i === all.length - 1 ? "last" : "middle"} />
            ))}
          </ul>
        </>
      )}
      {isOpen && stack && (
        <ul role="group" className="mt-5 w-full pl-4 animate-in fade-in slide-in-from-top-2 duration-300">
          {node.children.map((c, i, all) => (
            <li key={c.id} role="treeitem" aria-label={c.name} className="relative pb-2.5 pl-4">
              <span aria-hidden className={cn("absolute left-0 top-0 w-0.5 transition-colors duration-200", tone(c.id), i === all.length - 1 ? "h-[22px]" : "h-full")} />
              <span aria-hidden className={cn("absolute left-0 top-[22px] h-0.5 w-4 transition-colors duration-200", tone(c.id))} />
              <Card node={c} ctx={ctx} depth={depth + 1} compact />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const ZOOM_STEPS = [0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.8];

export function OrgChartView({ root, open, setOpen }: { root: TreeNode | null; open: Set<string>; setOpen: (next: Set<string>) => void }) {
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ px: number; py: number; cx: number; cy: number } | null>(null);
  const motion = useRef(0);
  const fling = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; left: number; top: number; moved: boolean; trail: { x: number; y: number; t: number }[]; target: HTMLElement } | null>(null);
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  const { parentOf, byId, people } = useMemo(() => {
    const parent = new Map<string, string | null>();
    const all = new Map<string, TreeNode>();
    const list: TreeNode[] = [];
    const walk = (n: TreeNode, p: string | null) => {
      parent.set(n.id, p);
      all.set(n.id, n);
      if (!n.group) list.push(n);
      n.children.forEach((c) => walk(c, n.id));
    };
    if (root) walk(root, null);
    return { parentOf: parent, byId: all, people: list };
  }, [root]);

  // Whoever the pointer is over, with their managers and everyone below them.
  const lit = useMemo(() => {
    if (!hoverId) return null;
    const ids = new Set<string>([hoverId]);
    for (let p = parentOf.get(hoverId) ?? null, i = 0; p && i < 100; p = parentOf.get(p) ?? null, i++) ids.add(p);
    const down = (n: TreeNode) => n.children.forEach((c) => (ids.add(c.id), down(c)));
    const me = byId.get(hoverId);
    if (me) down(me);
    return ids;
  }, [hoverId, parentOf, byId]);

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

  // ------------------------------------------------------------------- moving and zooming

  const stopMotion = () => {
    cancelAnimationFrame(motion.current);
    cancelAnimationFrame(fling.current);
  };

  /** Zooms so the point under (clientX, clientY) stays put, like a map. */
  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const el = scroller.current;
    const z = clamp(next, MIN_ZOOM, MAX_ZOOM);
    if (!el || z === zoomRef.current) return;
    const r = el.getBoundingClientRect();
    const cx = at ? at.x - r.left : r.width / 2;
    const cy = at ? at.y - r.top : r.height / 2;
    anchor.current = { px: (el.scrollLeft + cx) / zoomRef.current, py: (el.scrollTop + cy) / zoomRef.current, cx, cy };
    zoomRef.current = z;
    setZoom(z);
  };
  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a) return;
    el.scrollLeft = a.px * zoom - a.cx;
    el.scrollTop = a.py * zoom - a.cy;
    anchor.current = null;
  }, [zoom]);

  /** Eases the zoom to a value, so buttons glide instead of jumping. */
  const glideTo = (target: number) => {
    stopMotion();
    const from = zoomRef.current;
    const to = clamp(target, MIN_ZOOM, MAX_ZOOM);
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / 240);
      zoomTo(from + (to - from) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) motion.current = requestAnimationFrame(tick);
    };
    motion.current = requestAnimationFrame(tick);
  };
  const step = (dir: 1 | -1) => {
    const z = zoomRef.current;
    const i = dir === 1 ? ZOOM_STEPS.findIndex((s) => s > z + 0.001) : ZOOM_STEPS.map((s) => s < z - 0.001).lastIndexOf(true);
    glideTo(ZOOM_STEPS[i < 0 ? (dir === 1 ? ZOOM_STEPS.length - 1 : 0) : i]!);
  };
  const naturalWidth = () => (inner.current ? inner.current.scrollWidth / zoomRef.current : 0);
  const fit = (min = MIN_ZOOM) => {
    const el = scroller.current;
    if (!el) return;
    glideTo(clamp(Math.floor((el.clientWidth / Math.max(naturalWidth(), 1)) * 100) / 100, min, 1));
    el.scrollTo({ left: 0, behavior: "smooth" });
  };

  /** Brings a person to the middle of the view. */
  const centerOn = (id: string) => {
    const el = scroller.current;
    const card = document.getElementById(`org-node-${id}`);
    if (!el || !card) return;
    const sr = el.getBoundingClientRect();
    const cr = card.getBoundingClientRect();
    el.scrollTo({ left: el.scrollLeft + (cr.left - sr.left) - (sr.width - cr.width) / 2, top: el.scrollTop + (cr.top - sr.top) - (sr.height - cr.height) / 2, behavior: "smooth" });
  };

  const select = (id: string, opts: { reveal?: boolean } = {}) => {
    setSelectedId(id);
    if (opts.reveal) {
      const next = new Set(open);
      for (let p = parentOf.get(id) ?? null, i = 0; p && i < 100; p = parentOf.get(p) ?? null, i++) next.add(p);
      setOpen(next);
      setQuery("");
      window.setTimeout(() => centerOn(id), 80);
    }
  };

  // Open centred on the top of the chart, zoomed out just enough to see the top of it.
  const shownKey = `${root?.id ?? ""}:${people.length}`;
  useEffect(() => {
    const el = scroller.current;
    if (!el || !people.length) return;
    const z = clamp(Math.floor((el.clientWidth / Math.max(naturalWidth(), 1)) * 100) / 100, 0.6, 1);
    zoomRef.current = z;
    setZoom(z);
    const t = setTimeout(() => el.scrollTo({ left: Math.max(0, (el.scrollWidth - el.clientWidth) / 2), top: 0 }), 60);
    return () => clearTimeout(t);
    // Only when a different set of people is shown, not on every zoom or expand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey]);

  // Pinch on a trackpad (or Ctrl + wheel) zooms where the pointer is; a plain wheel scrolls.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      stopMotion();
      zoomTo(zoomRef.current * Math.exp(-e.deltaY * 0.01), { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);
  useEffect(() => stopMotion, []);

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest("a,button,input")) return;
    stopMotion();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), zoom: zoomRef.current };
      drag.current = null;
      return;
    }
    const el = scroller.current;
    drag.current = { x: e.clientX, y: e.clientY, left: el?.scrollLeft ?? 0, top: el?.scrollTop ?? 0, moved: false, trail: [{ x: e.clientX, y: e.clientY, t: performance.now() }], target };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (!el) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      zoomTo(pinch.current.zoom * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch.current.dist), { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 });
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    el.scrollLeft = d.left - dx;
    el.scrollTop = d.top - dy;
    d.trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (d.trail.length > 6) d.trail.shift();
  };
  const up = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null;
      return;
    }
    const d = drag.current;
    drag.current = null;
    const el = scroller.current;
    if (!d || !el) return;
    if (!d.moved) {
      // A tap: select the card under it, or clear the selection on empty space.
      const id = d.target.closest("[data-org-node]")?.getAttribute("data-org-node");
      if (id) select(id);
      else setSelectedId(null);
      return;
    }
    // Let go while moving and the chart keeps gliding, slowing down like something with weight.
    const first = d.trail[0]!;
    const last = d.trail[d.trail.length - 1]!;
    const dt = Math.max(last.t - first.t, 1);
    let vx = -(last.x - first.x) / dt;
    let vy = -(last.y - first.y) / dt;
    if (performance.now() - last.t > 80) return;
    let prev = performance.now();
    const glide = (now: number) => {
      const f = now - prev;
      prev = now;
      el.scrollLeft += vx * f;
      el.scrollTop += vy * f;
      const decay = Math.pow(0.94, f / 16);
      vx *= decay;
      vy *= decay;
      if (Math.abs(vx) + Math.abs(vy) > 0.02) fling.current = requestAnimationFrame(glide);
    };
    fling.current = requestAnimationFrame(glide);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ctx: Ctx = { open, toggle, selectedId, lit, hover: setHoverId };
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const manager = selected ? byId.get(parentOf.get(selected.id) ?? "") : undefined;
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
                  <button type="button" onClick={() => select(m.id, { reveal: true })} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-muted">
                    <EmployeeAvatar id={m.id} name={m.name} hasPhoto={m.hasPhoto} className="size-6 text-[10px]" />
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    <span className="shrink-0 text-xs text-subtle">{m.employeeCode}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="hidden text-xs text-subtle lg:block">Drag to move · Ctrl + scroll or pinch to zoom · click a card for details</p>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" onClick={() => step(-1)} aria-label="Zoom out" className="flex size-8 items-center justify-center rounded-md border border-border transition-colors hover:bg-surface-muted active:scale-95">
            <Minus className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => glideTo(1)} aria-label="Reset zoom" className="h-8 min-w-12 rounded-md border border-border px-2 text-xs tabular-nums transition-colors hover:bg-surface-muted active:scale-95">
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={() => step(1)} aria-label="Zoom in" className="flex size-8 items-center justify-center rounded-md border border-border transition-colors hover:bg-surface-muted active:scale-95">
            <Plus className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => fit()} aria-label="Fit to screen" title="Fit to screen" className="flex size-8 items-center justify-center rounded-md border border-border transition-colors hover:bg-surface-muted active:scale-95">
            <Maximize2 className="size-4" aria-hidden />
          </button>
        </div>
      </div>
      <div className="relative">
        <div
          ref={scroller}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="max-h-[72vh] min-h-[460px] cursor-grab touch-none overflow-auto bg-[radial-gradient(circle_at_1px_1px,rgba(113,38,217,0.14)_1px,transparent_0)] [background-size:22px_22px] active:cursor-grabbing"
          aria-label="Org chart, drag to move around"
        >
          <div ref={inner} className="mx-auto w-max p-8" style={{ zoom }}>
            <ul role="tree" aria-label="Reporting structure" className="flex justify-center">
              <Branch node={root} ctx={ctx} position="top" depth={0} />
            </ul>
          </div>
        </div>
        {selected && !selected.group && (
          <aside className="absolute right-3 top-3 z-20 w-72 animate-in fade-in slide-in-from-right-4 rounded-2xl border border-border bg-surface/95 p-4 shadow-[0_20px_40px_-12px_rgba(60,30,130,0.35)] backdrop-blur duration-200" aria-label={`Details for ${selected.name}`}>
            <button type="button" onClick={() => setSelectedId(null)} aria-label="Close details" className="absolute right-2.5 top-2.5 rounded-md p-1 text-subtle hover:bg-surface-muted hover:text-foreground">
              <X className="size-4" aria-hidden />
            </button>
            <div className="flex items-center gap-3">
              <EmployeeAvatar id={selected.id} name={selected.name} hasPhoto={selected.hasPhoto} className="size-14 text-base" />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold">{selected.name}</p>
                <p className="truncate text-[13px] text-muted">{selected.designation ?? "—"}</p>
              </div>
            </div>
            <dl className="mt-3 space-y-1.5 text-[13px]">
              <div className="flex justify-between gap-3"><dt className="text-subtle">Department</dt><dd className="truncate text-right">{selected.department ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-subtle">Centre</dt><dd className="truncate text-right">{selected.centre ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-subtle">Employee code</dt><dd className="font-mono">{selected.employeeCode}</dd></div>
              <div className="flex justify-between gap-3">
                <dt className="text-subtle">Team</dt>
                <dd>{selected.children.length ? `${selected.children.length} direct, ${countBelow(selected)} in all` : "No one reports to them"}</dd>
              </div>
              {manager && !manager.group && (
                <div className="flex justify-between gap-3">
                  <dt className="text-subtle">Reports to</dt>
                  <dd className="min-w-0 truncate text-right">
                    <button type="button" onClick={() => select(manager.id, { reveal: true })} className="text-primary hover:underline">
                      {manager.name}
                    </button>
                  </dd>
                </div>
              )}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={`/employees/${selected.id}`} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground shadow-card hover:bg-primary-hover">
                View profile
              </Link>
              {selected.children.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = new Set(open);
                    const all = (n: TreeNode) => {
                      if (n.children.length) next.add(n.id);
                      n.children.forEach(all);
                    };
                    all(selected);
                    setOpen(next);
                    window.setTimeout(() => centerOn(selected.id), 80);
                  }}
                  className="inline-flex h-8 items-center rounded-md border border-border px-3 text-[13px] hover:bg-surface-muted"
                >
                  Show whole team
                </button>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}