import { describe, expect, it } from "vitest";
import { buildTree, CARD_H, CARD_W, layout, ROOT, type Person } from "./layout";

const person = (id: string, managerId: string | null): Person =>
  ({ id, managerId, name: id, designation: "d", department: "x", centre: "c", employeeCode: id });

function random(n: number, seed: number) {
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: n }, (_, i) =>
    person(`p${i}`, i < 3 ? null : `p${Math.floor(r() ** 2 * i)}`));
}

describe("layout", () => {
  it("never overlaps cards, on 200 random organisations", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const pts = [...layout(buildTree(random(20 + (seed % 7) * 30, seed)), new Set()).pos.values()];
      let overlaps = 0;
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++)
          if (Math.abs(pts[i]!.x - pts[j]!.x) < CARD_W - 0.01 && Math.abs(pts[i]!.y - pts[j]!.y) < CARD_H - 0.01) overlaps++;
      expect(overlaps).toBe(0);
    }
  }, 30_000);
  it("places everyone once, including cycles and missing managers", () => {
    const t = buildTree([person("a", "b"), person("b", "a"), person("c", "gone"), person("d", "d")]);
    expect(layout(t, new Set()).pos.size).toBe(5);
  });
  it("stacks 24 leaf reports into a block under 900px wide", () => {
    const t = buildTree([person("m", null), ...Array.from({ length: 24 }, (_, i) => person(`r${i}`, "m"))]);
    expect(layout(t, new Set()).teams[0]!.w).toBeLessThan(900);
  });
  it("is deterministic and hides collapsed reports", () => {
    const p = random(90, 5);
    expect(layout(buildTree(p), new Set())).toEqual(layout(buildTree([...p].reverse()), new Set()));
    expect([...layout(buildTree(p), new Set([ROOT])).pos.keys()]).toEqual([ROOT]);
  });
});
