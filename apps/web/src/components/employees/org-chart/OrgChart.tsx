"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { OrgEngine, type Lod } from "./engine";
import { buildTree, chainOf, layout, ROOT, type Person } from "./layout";
import "./org-chart.css";

interface Props {
  people: Person[];
  onSelect: (id: string) => void;
  /** Set by your "find a person" search. */
  findId?: string | null;
}

/** Fetched only when a full card mounts. Add your auth header here if you use bearer tokens. */
function Photo({ url, name }: { url?: string | null; name: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (!url) return;
    const ac = new AbortController();
    let made: string | undefined;
    fetch(url, { credentials: "include", signal: ac.signal })
      .then(r => (r.ok ? r.blob() : Promise.reject(r.status)))
      .then(b => { made = URL.createObjectURL(b); setSrc(made); })
      .catch(() => {}); // initials stay
    return () => { ac.abort(); if (made) URL.revokeObjectURL(made); setSrc(undefined); };
  }, [url]);
  const initials = name.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
  // eslint-disable-next-line @next/next/no-img-element -- the image optimiser does not forward auth headers
  return <span className="org-avatar" aria-hidden>{src ? <img src={src} alt="" draggable={false} /> : initials}</span>;
}

export function OrgChart({ people, onSelect, findId }: Props) {
  const tree = useMemo(() => buildTree(people), [people]);
  const byId = useMemo(() => new Map(people.map(p => [p.id, p])), [people]);
  // Start with teams two levels down closed. Mount this only once "people" has loaded.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set([...tree.children.keys()].filter(id => chainOf(tree, id).size === 3)));
  const lay = useMemo(() => layout(tree, collapsed), [tree, collapsed]);
  const [view, setView] = useState<{ ids: Set<string>; lod: Lod }>({ ids: new Set(), lod: "full" });
  const [active, setActive] = useState(ROOT);
  const [message, setMessage] = useState("");

  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const engine = useRef<OrgEngine | null>(null);
  const anchor = useRef<string | undefined>(undefined);
  const wantFocus = useRef(false);
  const pendingFly = useRef<string | null>(null);

  useLayoutEffect(() => {
    const e = new OrgEngine(host.current!, canvas.current!, mini.current!, els.current,
      (ids, lod) => setView({ ids, lod }));
    engine.current = e;
    return () => { e.destroy(); engine.current = null; };
  }, []);

  useLayoutEffect(() => {
    engine.current?.setLayout(tree, lay, anchor.current);
    anchor.current = undefined;
    const id = pendingFly.current;
    if (id) { engine.current?.setFocus(id); engine.current?.flyTo(id); pendingFly.current = null; }
  }, [tree, lay]);

  useEffect(() => {
    if (!findId || !byId.has(findId)) return;
    const up = chainOf(tree, findId);
    up.delete(findId);
    pendingFly.current = findId;
    setActive(findId);
    setCollapsed(c => new Set([...c].filter(id => !up.has(id))));
  }, [findId, tree, byId]);

  const nameOf = (id: string) => (id === ROOT ? "Oncare" : byId.get(id)?.name ?? "");

  function toggle(id: string) {
    anchor.current = id; // the clicked card stays put on screen
    const next = new Set(collapsed);
    const opening = next.delete(id);
    if (!opening) next.add(id);
    setCollapsed(next);
    setMessage(`${nameOf(id)} ${opening ? "expanded" : "collapsed"}, ${tree.children.get(id)?.length ?? 0} direct reports`);
  }

  function move(id: string | undefined) {
    if (!id) return;
    wantFocus.current = true;
    setActive(id);
    engine.current?.ensure(id);
  }

  function onKey(e: KeyboardEvent, id: string) {
    const i = lay.order.indexOf(id);
    const kids = tree.children.get(id) ?? [];
    const open = kids.length > 0 && !collapsed.has(id);
    const actions: Record<string, () => void> = {
      ArrowDown: () => move(lay.order[i + 1]),
      ArrowUp: () => move(lay.order[i - 1]),
      ArrowRight: () => (open ? move(kids[0]) : kids.length ? toggle(id) : undefined),
      ArrowLeft: () => (open ? toggle(id) : move(tree.parent.get(id))),
      Home: () => move(lay.order[0]),
      End: () => move(lay.order[lay.order.length - 1]),
      Enter: () => { if (id !== ROOT) onSelect(id); },
      " ": () => { if (id !== ROOT) onSelect(id); },
      "+": () => engine.current?.zoomBy(1.25),
      "-": () => engine.current?.zoomBy(0.8),
      "0": () => engine.current?.fit(),
    };
    const run = actions[e.key];
    if (run) { e.preventDefault(); run(); }
  }

  const activeId = lay.pos.has(active) ? active : ROOT;

  // Newly mounted cards need a position and focus state before they can be focused.
  useLayoutEffect(() => {
    engine.current?.refresh(activeId);
    if (!wantFocus.current) return;
    const el = els.current.get(activeId);
    el?.focus({ preventScroll: true });
    if (el && document.activeElement === el) wantFocus.current = false;
  }, [view, activeId]);

  useEffect(() => { if (!findId) engine.current?.setFocus(null); }, [findId]);
  // Preorder DOM order. The roving tab stop is always mounted.
  const shown = [...new Set([...lay.order.filter(id => view.ids.has(id) || id === activeId),
    ...[...view.ids].filter(id => !lay.pos.has(id))])]; // exiting cards

  return (
    <div className="org">
      <div className="org-tools">
        <button onClick={() => engine.current?.zoomBy(1.25)} aria-label="Zoom in">+</button>
        <button onClick={() => engine.current?.zoomBy(0.8)} aria-label="Zoom out">−</button>
        <button onClick={() => engine.current?.fit()}>Fit to screen</button>
      </div>
      <div ref={host} className="org-stage" data-lod={view.lod}>
        <canvas ref={canvas} className="org-edges" aria-hidden />
        <div role="tree" aria-label="Organisation chart">
          {shown.map(id => {
            const p = byId.get(id);
            const up = tree.parent.get(id);
            const siblings = up ? tree.children.get(up)! : [ROOT];
            const count = tree.children.get(id)?.length ?? 0;
            return (
              <div
                key={id}
                ref={el => {
                  if (el) els.current.set(id, el);
                  return () => { els.current.delete(id); };
                }}
                className="org-card"
                role="treeitem"
                tabIndex={id === activeId ? 0 : -1}
                aria-level={chainOf(tree, id).size}
                aria-setsize={siblings.length}
                aria-posinset={siblings.indexOf(id) + 1}
                aria-expanded={count ? !collapsed.has(id) : undefined}
                aria-label={p ? `${p.name}, ${p.designation}, ${p.centre}, ${count} direct reports` : "Oncare"}
                onPointerEnter={e => { if (e.pointerType === "mouse") engine.current?.setFocus(id); }}
                onPointerLeave={() => engine.current?.setFocus(findId ?? null)}
                onFocus={() => { setActive(id); engine.current?.setFocus(id); }}
                onClick={() => { setActive(id); if (p) onSelect(id); }}
                onDoubleClick={() => engine.current?.flyTo(id)}
                onKeyDown={e => onKey(e, id)}
              >
                {p && view.lod === "full" && <Photo url={p.photoUrl} name={p.name} />}
                <span className="org-text">
                  <strong>{p?.name ?? "Oncare"}</strong>
                  {p && <span>{p.designation}</span>}
                  {p && <span>{p.centre}</span>}
                </span>
                {count > 0 && (
                  <button className="org-toggle" tabIndex={-1} aria-hidden
                    onClick={e => { e.stopPropagation(); toggle(id); }}>
                    {collapsed.has(id) ? `+${count}` : "−"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <canvas ref={mini} className="org-mini" aria-hidden />
      </div>
      <p className="org-sr" aria-live="polite">{message}</p>
    </div>
  );
}
