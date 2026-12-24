// Camera, springs, input and canvas drawing. Framework-free: React never re-renders per frame.
import { interpolateZoom } from "d3-interpolate";
import { CARD_H, CARD_W, chainOf, ROOT, type Layout, type Tree } from "./layout";

export type Lod = "dot" | "compact" | "full";
type Spring = { v: number; vel: number; to: number };
const spring = (v: number, to = v): Spring => ({ v, to, vel: 0 });

function step(s: Spring, dt: number, k: number, c: number): boolean {
  s.vel += (-k * (s.v - s.to) - c * s.vel) * dt;
  s.v += s.vel * dt;
  if (Math.abs(s.v - s.to) < 0.001 && Math.abs(s.vel) < 0.01) { s.v = s.to; s.vel = 0; return false; }
  return true;
}

interface Body { x: Spring; y: Spring; z: Spring; a: Spring; wait: number; exiting: boolean; }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class OrgEngine {
  private bodies = new Map<string, Body>();
  private lay: Layout = { pos: new Map(), teams: [], order: [] };
  private tree: Tree = { parent: new Map(), children: new Map() };
  private cam = { x: 0, y: 0, k: 1 };
  private w = 1; private h = 1;
  private raf = 0; private last = 0;
  private fly: { at: ReturnType<typeof interpolateZoom>; t: number; ms: number } | null = null;
  private glide = { x: 0, y: 0 };
  private lock: { id: string; dx: number; dy: number } | null = null;
  private focus: string | null = null;
  private forced: string | null = null;
  private visibleKey = "";
  private pointers = new Map<number, { x: number; y: number; t: number }>();
  private dragged = false;
  private reduced: boolean;
  private off: (() => void)[] = [];

  constructor(
    private host: HTMLElement,
    private canvas: HTMLCanvasElement,
    private mini: HTMLCanvasElement,
    private els: Map<string, HTMLElement>,
    private onView: (ids: Set<string>, lod: Lod) => void,
  ) {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.reduced = mq.matches;
    this.listen(mq, "change", () => { this.reduced = mq.matches; this.wake(); });
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.off.push(() => ro.disconnect());
    this.resize();
    this.bindInput();
  }

  destroy() { cancelAnimationFrame(this.raf); this.off.forEach(f => f()); }

  private listen(t: EventTarget, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions) {
    t.addEventListener(type, fn, opts);
    this.off.push(() => t.removeEventListener(type, fn, opts));
  }

  private resize() {
    this.w = this.host.clientWidth || 1; this.h = this.host.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // cap GPU memory on phones
    for (const [c, w, h] of [[this.canvas, this.w, this.h], [this.mini, 180, 110]] as const) {
      c.width = w * dpr; c.height = h * dpr;
      c.getContext("2d")!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.wake();
  }

  setLayout(tree: Tree, lay: Layout, anchor?: string) {
    const first = this.bodies.size === 0;
    const a = anchor ? this.bodies.get(anchor) : undefined;
    this.lock = a ? { id: anchor!, dx: this.cam.x - a.x.v, dy: this.cam.y - a.y.v } : null;
    this.tree = tree; this.lay = lay;
    const now = performance.now();
    let entering = 0;
    for (const id of lay.order) {
      const p = lay.pos.get(id)!;
      let b = this.bodies.get(id);
      if (!b) {
        let up = tree.parent.get(id);
        while (up && !this.bodies.has(up)) up = tree.parent.get(up);
        const from = up ? this.bodies.get(up)! : null;
        b = {
          x: spring(from?.x.v ?? p.x), y: spring(from?.y.v ?? p.y), z: spring(1),
          a: spring(first ? 1 : 0, 1), exiting: false,
          wait: first || this.reduced ? 0 : now + Math.min(entering++ * 18, 240),
        };
        this.bodies.set(id, b);
      }
      b.exiting = false; b.x.to = p.x; b.y.to = p.y; b.a.to = 1;
    }
    for (const [id, b] of this.bodies) {
      if (lay.pos.has(id)) continue;
      let up = tree.parent.get(id);
      while (up && !lay.pos.has(up)) up = tree.parent.get(up);
      const to = up ? lay.pos.get(up)! : null;
      if (!to) { this.bodies.delete(id); continue; }
      b.exiting = true; b.wait = 0; b.x.to = to.x; b.y.to = to.y; b.a.to = 0;
    }
    this.setFocus(this.focus);
    if (first) this.fit(false);
  }

  /** "3D": the reporting line comes forward, everyone else steps back. */
  setFocus(id: string | null) {
    this.focus = id && this.bodies.has(id) ? id : null;
    const chain = this.focus ? chainOf(this.tree, this.focus) : null;
    for (const [n, b] of this.bodies) {
      b.z.to = !chain || this.reduced ? 1 : n === this.focus ? 1.08 : chain.has(n) ? 1.04 : 0.95;
      const el = this.els.get(n);
      if (el) el.dataset.state = !chain ? "" : chain.has(n) ? "chain" : "dim";
    }
    this.wake();
  }

  /** Position and style newly mounted cards now, so they can take focus. */
  refresh(activeId: string) { this.forced = activeId; this.setFocus(this.focus); this.paint(); }

  private flyView(x: number, y: number, k: number, animate = true) {
    this.lock = null; this.glide = { x: 0, y: 0 };
    if (!animate || this.reduced) { this.fly = null; this.cam = { x, y, k }; return this.wake(); }
    const at = interpolateZoom([this.cam.x, this.cam.y, this.w / this.cam.k], [x, y, this.w / k]);
    this.fly = { at, t: 0, ms: clamp(at.duration * 0.7, 350, 900) };
    this.wake();
  }

  flyTo(id: string) {
    const p = this.lay.pos.get(id);
    if (p) this.flyView(p.x, p.y + CARD_H / 2, Math.max(this.cam.k, 1));
  }

  /** Pan only if the node is off screen (keyboard navigation). */
  ensure(id: string) {
    const p = this.lay.pos.get(id);
    if (!p) return;
    const sx = (p.x - this.cam.x) * this.cam.k, sy = (p.y - this.cam.y) * this.cam.k;
    if (Math.abs(sx) > this.w / 2 - 120 || Math.abs(sy) > this.h / 2 - 90 || this.cam.k < 0.75)
      this.flyView(p.x, p.y + CARD_H / 2, Math.max(this.cam.k, 0.9));
  }

  fit(animate = true) {
    const pts = [...this.lay.pos.values()];
    if (!pts.length) return;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(...xs) - CARD_W / 2, x1 = Math.max(...xs) + CARD_W / 2;
    const y0 = Math.min(...ys), y1 = Math.max(...ys) + CARD_H;
    const k = clamp(Math.min(this.w / (x1 - x0 + 80), this.h / (y1 - y0 + 80)), 0.08, 1);
    this.flyView((x0 + x1) / 2, (y0 + y1) / 2, k, animate);
  }

  zoomBy(f: number, sx = this.w / 2, sy = this.h / 2) {
    const k = clamp(this.cam.k * f, 0.08, 2.5);
    const dx = sx - this.w / 2, dy = sy - this.h / 2;
    // Keep the world point under the cursor fixed.
    this.cam.x += dx / this.cam.k - dx / k;
    this.cam.y += dy / this.cam.k - dy / k;
    this.cam.k = k;
    this.fly = null; this.lock = null; this.wake();
  }

  private bindInput() {
    const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
      const r = this.host.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    this.listen(this.host, "wheel", (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      if (e.ctrlKey || e.metaKey) this.zoomBy(Math.exp(-clamp(e.deltaY, -50, 50) * 0.01), p.x, p.y);
      else { this.fly = null; this.lock = null; this.cam.x += e.deltaX / this.cam.k; this.cam.y += e.deltaY / this.cam.k; this.wake(); }
    }, { passive: false });

    this.listen(this.host, "pointerdown", (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (this.pointers.size === 0) this.dragged = false;
      this.fly = null; this.lock = null; this.glide = { x: 0, y: 0 };
      this.pointers.set(e.pointerId, { ...local(e), t: e.timeStamp });
    });
    this.listen(window, "pointermove", (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const p = local(e);
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1];
      if (!this.dragged && !other && Math.hypot(p.x - prev.x, p.y - prev.y) < 6) return;
      this.dragged = true;
      const dx = p.x - prev.x, dy = p.y - prev.y;
      if (other) {
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(p.x - other.x, p.y - other.y);
        this.zoomBy(after / Math.max(before, 1), (p.x + other.x) / 2, (p.y + other.y) / 2);
        this.cam.x -= dx / 2 / this.cam.k; this.cam.y -= dy / 2 / this.cam.k;
      } else {
        const dt = Math.max(e.timeStamp - prev.t, 8) / 1000;
        this.cam.x -= dx / this.cam.k; this.cam.y -= dy / this.cam.k;
        this.glide = { x: -dx / dt, y: -dy / dt }; // screen px/s
      }
      this.pointers.set(e.pointerId, { ...p, t: e.timeStamp });
      this.wake();
    });
    const up = (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      this.pointers.delete(e.pointerId);
      if (e.timeStamp - prev.t > 80 || this.reduced || this.pointers.size) this.glide = { x: 0, y: 0 };
      this.wake();
    };
    this.listen(window, "pointerup", up);
    this.listen(window, "pointercancel", up);
    // A drag must not also count as a click on a card.
    this.listen(this.host, "click", (e: MouseEvent) => {
      if (this.dragged && e.detail > 0) { e.stopPropagation(); e.preventDefault(); return; }
      // Zoomed out to dots there are no cards to hit, so hit-test the maths.
      if (this.cam.k >= 0.4 || e.target !== this.canvas) return;
      const p = local(e);
      const wx = (p.x - this.w / 2) / this.cam.k + this.cam.x, wy = (p.y - this.h / 2) / this.cam.k + this.cam.y;
      const hit = [...this.lay.pos].find(([, n]) => Math.abs(wx - n.x) <= CARD_W / 2 && wy >= n.y && wy <= n.y + CARD_H);
      if (hit) this.flyTo(hit[0]);
    }, { capture: true });
    this.listen(this.mini, "pointerdown", (e: PointerEvent) => {
      e.stopPropagation();
      const m = this.miniMap(), r = this.mini.getBoundingClientRect();
      this.flyView((e.clientX - r.left - m.ox) / m.s, (e.clientY - r.top - m.oy) / m.s, this.cam.k);
    });
  }

  wake() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.frame); } }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    let busy = false;

    if (this.fly) {
      this.fly.t = Math.min(1, this.fly.t + (dt * 1000) / this.fly.ms);
      const t = this.fly.t, eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const [x, y, span] = this.fly.at(eased);
      this.cam = { x, y, k: this.w / span };
      if (t === 1) this.fly = null; else busy = true;
    }
    if (!this.pointers.size && Math.hypot(this.glide.x, this.glide.y) > 8) {
      this.cam.x += (this.glide.x * dt) / this.cam.k; this.cam.y += (this.glide.y * dt) / this.cam.k;
      const decay = Math.exp(-dt / 0.325);
      this.glide.x *= decay; this.glide.y *= decay; busy = true;
    }

    const sub = Math.max(1, Math.ceil(dt * 120));
    let moving = false;
    for (const [id, b] of this.bodies) {
      if (now < b.wait) { moving = true; continue; }
      if (this.reduced) for (const s of [b.x, b.y, b.z, b.a]) { s.v = s.to; s.vel = 0; }
      else for (let i = 0; i < sub; i++) {
        const h = dt / sub;
        const m = [step(b.x, h, 260, 30), step(b.y, h, 260, 30), step(b.z, h, 320, 28), step(b.a, h, 300, 35)];
        if (m.includes(true)) moving = true;
      }
      if (b.exiting && b.a.v < 0.02) this.bodies.delete(id);
    }
    const anchor = this.lock && this.bodies.get(this.lock.id);
    if (anchor) { this.cam.x = anchor.x.v + this.lock!.dx; this.cam.y = anchor.y.v + this.lock!.dy; }
    if (!moving) this.lock = null;

    this.paint();
    if (busy || moving) this.wake();
  };

  private paint() {
    const { x: cx, y: cy, k } = this.cam;
    const sx = (x: number) => (x - cx) * k + this.w / 2;
    const sy = (y: number) => (y - cy) * k + this.h / 2;
    const lod: Lod = k < 0.4 ? "dot" : k < 0.75 ? "compact" : "full";
    const dpr = window.devicePixelRatio || 1;
    const snap = (v: number) => Math.round(v * dpr) / dpr;
    const chain = this.focus ? chainOf(this.tree, this.focus) : null;
    const g = this.canvas.getContext("2d")!;
    g.clearRect(0, 0, this.w, this.h);

    // Background level bands move at 0.9x: the one parallax layer.
    g.fillStyle = "rgba(113,38,217,0.04)";
    const band = 280 * k;
    for (let y = ((this.h / 2 - cy * k * 0.9) % band) - band; y < this.h; y += band) g.fillRect(0, y, this.w, band / 2);

    for (const t of this.lay.teams) {
      g.strokeStyle = "#d6cce9"; g.lineWidth = 1;
      g.strokeRect(sx(t.x - 6), sy(t.y - 6), (t.w + 12) * k, (t.h + 12) * k);
    }

    const edge = (from: string, tx: number, ty: number, hot: boolean) => {
      const p = this.bodies.get(from);
      if (!p) return;
      const x0 = sx(p.x.v), y0 = sy(p.y.v + CARD_H), x1 = sx(tx), y1 = sy(ty), mid = y1 - 24 * k;
      if (Math.max(x0, x1) < 0 || Math.min(x0, x1) > this.w || y1 < 0 || y0 > this.h) return;
      g.strokeStyle = hot ? "#7126d9" : "#cfc5e6"; g.lineWidth = hot ? 2.5 : 1.25;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, mid); g.lineTo(x1, mid); g.lineTo(x1, y1); g.stroke();
    };
    const teamed = new Set(this.lay.teams.flatMap(t => t.members));
    const edges = () => {
      const list: [string, number, number, boolean][] = [];
      for (const [id, b] of this.bodies) {
        const m = this.tree.parent.get(id);
        if (id !== ROOT && m && !teamed.has(id)) list.push([m, b.x.v, b.y.v, !!chain?.has(id)]);
      }
      for (const t of this.lay.teams)
        list.push([t.managerId, t.x + t.w / 2, t.y - 6, t.members.some(x => chain?.has(x))]);
      list.sort((a, b) => Number(a[3]) - Number(b[3])); // highlighted lines on top
      list.forEach(e => edge(...e));
    };
    edges();

    const ids = new Set<string>();
    for (const [id, b] of this.bodies) {
      const z = b.z.v, cw = CARD_W * k * z, ch = CARD_H * k * z;
      const left = sx(b.x.v) - cw / 2, top = sy(b.y.v + CARD_H / 2) - ch / 2;
      const on = left < this.w + 200 && left + cw > -200 && top < this.h + 200 && top + ch > -200;
      if (lod === "dot") {
        if (on) { g.globalAlpha = b.a.v; g.fillStyle = chain?.has(id) ? "#7126d9" : "#a79bc6"; g.fillRect(left, top, cw, ch); g.globalAlpha = 1; }
        if (id !== this.forced) continue;
      } else if (!on && id !== this.forced) continue;
      ids.add(id);
      const el = this.els.get(id);
      if (!el) continue;
      el.style.transform = `translate(${snap(left)}px, ${snap(top)}px) scale(${k * z})`;
      el.style.opacity = String(clamp(b.a.v, 0, 1));
      el.style.zIndex = chain?.has(id) ? "2" : "1";
      el.style.visibility = "visible";
    }

    const key = lod + [...ids].sort().join();
    if (key !== this.visibleKey) { this.visibleKey = key; this.onView(ids, lod); }
    this.paintMini();
  }

  private miniMap() {
    const pts = [...this.lay.pos.values()];
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x0 = Math.min(0, ...xs) - CARD_W, x1 = Math.max(0, ...xs) + CARD_W;
    const y1 = Math.max(0, ...ys) + CARD_H;
    const s = Math.min(180 / (x1 - x0), 110 / y1);
    return { s, ox: (180 - (x1 + x0) * s) / 2, oy: (110 - y1 * s) / 2 };
  }

  private paintMini() {
    const g = this.mini.getContext("2d")!, m = this.miniMap(), { x, y, k } = this.cam;
    g.clearRect(0, 0, 180, 110);
    g.fillStyle = "#a79bc6";
    for (const p of this.lay.pos.values()) g.fillRect(p.x * m.s + m.ox - 1, p.y * m.s + m.oy, 2, 2);
    g.strokeStyle = "#7126d9";
    g.strokeRect((x - this.w / 2 / k) * m.s + m.ox, (y - this.h / 2 / k) * m.s + m.oy, (this.w / k) * m.s, (this.h / k) * m.s);
  }
}
