/**
 * Copies every collection (documents and indexes) from one MongoDB database to another, for example
 * from the development database to the production one.
 *
 * Safe by default: without --apply it only reports what it would copy. It refuses to write into a
 * database that already has data unless you pass --force (then documents with an id that already exists
 * are skipped, nothing is overwritten or deleted). The source is never changed.
 *
 * Usage (from apps/api):
 *   pnpm db:migrate --to "mongodb://127.0.0.1:27017/hrms?replicaSet=rs0"            report only
 *   pnpm db:migrate --to "mongodb://127.0.0.1:27017/hrms?replicaSet=rs0" --apply     copy
 *   --from <uri>   source database (default: MONGODB_URI from .env)
 *   --force        allow writing into a database that already has data
 *
 * Uploaded files (documents, photos, selfies, resumes) are NOT in the database: copy the whole
 * STORAGE_DIR folder (default <repo>/storage) to the production server as well.
 */
import mongoose from "mongoose";
import { loadEnv } from "../src/config/env";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);
const hide = (uri: string) => uri.replace(/\/\/[^@/]*@/, "//***@");

async function main() {
  const from = arg("from") ?? loadEnv().MONGODB_URI;
  const to = arg("to");
  if (!to) throw new Error('Say where to copy to: --to "mongodb://127.0.0.1:27017/hrms?replicaSet=rs0"');
  if (from === to) throw new Error("The source and the target are the same database.");
  const apply = flag("apply");
  const force = flag("force");

  const src = await mongoose.createConnection(from).asPromise();
  const dst = await mongoose.createConnection(to).asPromise();
  try {
    const sdb = src.db!;
    const ddb = dst.db!;
    // eslint-disable-next-line no-console
    console.log(`From ${hide(from)} (${sdb.databaseName})\nTo   ${hide(to)} (${ddb.databaseName})\n${apply ? "COPYING" : "Report only (add --apply to copy)"}\n`);
    const names = (await sdb.listCollections().toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();

    const existing: string[] = [];
    for (const n of names) if ((await ddb.collection(n).countDocuments({})) > 0) existing.push(n);
    if (existing.length && !force) {
      throw new Error(`The target already has data in: ${existing.join(", ")}. Use an empty database, or pass --force to add only the missing documents.`);
    }

    let total = 0;
    for (const n of names) {
      const count = await sdb.collection(n).countDocuments({});
      total += count;
      if (!apply) {
        // eslint-disable-next-line no-console
        console.log(`${n.padEnd(28)} ${String(count).padStart(7)} documents`);
        continue;
      }
      let copied = 0;
      let skipped = 0;
      let batch: Record<string, unknown>[] = [];
      const flush = async () => {
        if (!batch.length) return;
        try {
          const r = await ddb.collection(n).insertMany(batch as never[], { ordered: false });
          copied += r.insertedCount;
        } catch (e) {
          const w = e as { code?: number; result?: { insertedCount?: number }; insertedCount?: number; writeErrors?: unknown[] };
          // Documents whose id is already there are skipped (only with --force); anything else is a real problem.
          if (w.code !== 11000 && !(w.writeErrors && w.writeErrors.length)) throw e;
          const ok = w.result?.insertedCount ?? w.insertedCount ?? 0;
          copied += ok;
          skipped += batch.length - ok;
        }
        batch = [];
      };
      for await (const doc of sdb.collection(n).find({})) {
        batch.push(doc as Record<string, unknown>);
        if (batch.length >= 500) await flush();
      }
      await flush();
      // Indexes (the unique ones matter): same definitions as the source.
      const indexes = (await sdb.collection(n).indexes()).filter((i) => i.name !== "_id_");
      for (const ix of indexes) {
        const { key, v: _v, ns: _ns, ...options } = ix as unknown as Record<string, unknown>;
        void _v;
        void _ns;
        await ddb.collection(n).createIndex(key as never, options as never).catch((e: Error) => console.log(`  index ${String(ix.name)} on ${n}: ${e.message}`));
      }
      // eslint-disable-next-line no-console
      console.log(`${n.padEnd(28)} ${String(copied).padStart(7)} copied${skipped ? `, ${skipped} already there` : ""}`);
    }
    // eslint-disable-next-line no-console
    console.log(`\n${apply ? "Done" : "Would copy"}: ${total} documents in ${names.length} collections.${apply ? "" : " Nothing was written."}`);
  } finally {
    await src.close();
    await dst.close();
  }
}
main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
