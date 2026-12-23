import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["cjs", "esm"],
  dts: true,
  clean: true,
  sourcemap: true,
  // The generated Prisma client is bundled into dist; the adapter and driver stay external.
  external: ["@prisma/client", "@prisma/adapter-pg", "pg"],
  noExternal: [],
});
