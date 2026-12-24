import type { OrgChartItemDto } from "@peopleos/shared-types";

export interface TreeNode extends OrgChartItemDto {
  children: TreeNode[];
}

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
  const sort = (list: TreeNode[]) => {
    list.sort((a, b) => a.name.localeCompare(b.name));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

export function countBelow(n: TreeNode): number {
  return n.children.reduce((sum, c) => sum + 1 + countBelow(c), 0);
}

/** Every id that has people reporting to it. */
export function openableIds(tree: TreeNode[]): string[] {
  const ids: string[] = [];
  const walk = (n: TreeNode) => {
    if (n.children.length) ids.push(n.id);
    n.children.forEach(walk);
  };
  tree.forEach(walk);
  return ids;
}