import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The monorepo root (the folder with pnpm-workspace.yaml), found by walking up from `from`, so it
 * is the same whether the code runs from src, dist or a script build. Falls back to four levels up.
 */
export function repoRoot(from: string): string {
  for (let dir = from, i = 0; i < 8; i++, dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
  }
  return path.resolve(from, "../../../../");
}