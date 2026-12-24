// Pure data -> geometry. No React, no DOM.
import { hierarchy, tree } from "d3-hierarchy";

export interface Person {
  id: string; name: string; designation: string; department: string; centre: string;
  employeeCode: string; photoUrl?: string | null; managerId: string | null;
}
export const ROOT = "__oncare__";
export const CARD_W = 208, CARD_H = 76, ROW = 140;
const GAP = 24, CELL_GAP = 10, TEAM_MIN = 4, TEAM_COLS = 4;

export interface Tree { parent: Map<string, string>; children: Map<string, string[]>; }

export function buildTree(people: Person[]): Tree {
  const byId = new Map(people.map(p => [p.id, p]));
  const parent = new Map<string, string>();
  for (const p of people)
    parent.set(p.id, p.managerId && p.managerId !== p.id && byId.has(p.managerId) ? p.managerId : ROOT);
  // Break reporting cycles by hoisting one member to the root.
  const safe = new Set<string>([ROOT]);
  for (const p of people) {
    const path = new Set<string>();
    let id = p.id;
    while (!safe.has(id)) {
      if (path.has(id)) { parent.set(id, ROOT); break; }
      path.add(id);
      id = parent.get(id)!;
    }
    path.forEach(x => safe.add(x));
  }
  const children = new Map<string, string[]>();
  // Deterministic sibling order keeps positions stable across refetches.
  const sorted = [...people].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const p of sorted) {
    const m = parent.get(p.id)!;
    children.set(m, [...(children.get(m) ?? []), p.id]);
  }
  return { parent, children };
}

export interface Pos { x: number; y: number; } // x = card centre, y = card top
export interface Team { managerId: string; members: string[]; x: number; y: number; w: number; h: number; }
export interface Layout { pos: Map<string, Pos>; teams: Team[]; order: string[]; }

interface LNode { id: string; w: number; members?: string[]; h?: number; children: LNode[]; }

export function layout(t: Tree, collapsed: ReadonlySet<string>): Layout {
  const kids = (id: string) => (collapsed.has(id) ? [] : t.children.get(id) ?? []);
  const order: string[] = [];
  const make = (id: string): LNode => {
    order.push(id);
    const all = kids(id);
    const leaves = all.filter(c => kids(c).length === 0);
    const stack = leaves.length >= TEAM_MIN;
    const children = all.filter(c => !stack || kids(c).length > 0).map(make);
    if (stack) {
      order.push(...leaves);
      const cols = Math.min(TEAM_COLS, Math.ceil(Math.sqrt(leaves.length)));
      const rows = Math.ceil(leaves.length / cols);
      const w = cols * CARD_W + (cols - 1) * CELL_GAP;
      const h = rows * CARD_H + (rows - 1) * CELL_GAP;
      // Ghost descendants reserve the block's height in d3's contour, so deeper
      // subtrees next door can never slide underneath it.
      let ghost: LNode[] = [];
      for (let i = Math.ceil(h / ROW) - 1; i > 0; i--) ghost = [{ id: `ghost:${id}:${i}`, w, children: ghost }];
      children.push({ id: `team:${id}`, w, h, members: leaves, children: ghost });
    }
    return { id, w: CARD_W, children };
  };

  const root = tree<LNode>()
    .nodeSize([1, ROW])
    .separation((a, b) => (a.data.w + b.data.w) / 2 + (a.parent === b.parent ? GAP : GAP * 2))(
      hierarchy(make(ROOT), d => d.children),
    );

  const pos = new Map<string, Pos>();
  const teams: Team[] = [];
  root.each(n => {
    const d = n.data;
    if (d.members) {
      const cols = Math.min(TEAM_COLS, Math.ceil(Math.sqrt(d.members.length)));
      d.members.forEach((m, i) => pos.set(m, {
        x: n.x - d.w / 2 + CARD_W / 2 + (i % cols) * (CARD_W + CELL_GAP),
        y: n.y + Math.floor(i / cols) * (CARD_H + CELL_GAP),
      }));
      teams.push({ managerId: n.parent!.data.id, members: d.members, x: n.x - d.w / 2, y: n.y, w: d.w, h: d.h! });
    } else if (!d.id.startsWith("ghost:")) pos.set(d.id, { x: n.x, y: n.y });
  });
  return { pos, teams, order };
}

export function chainOf(t: Tree, id: string): Set<string> {
  const out = new Set<string>();
  for (let x: string | undefined = id; x; x = t.parent.get(x)) out.add(x);
  return out;
}
