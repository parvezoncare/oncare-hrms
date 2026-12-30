/**
 * Adds Oncare's company policies (plain text) as published, mandatory policies.
 * Safe to re-run: a policy with the same title is left as it is.
 * Usage: pnpm --filter @peopleos/api import:policies   (run `pnpm db:seed` first)
 */
import { Database } from "@peopleos/database";
import { loadEnv } from "../src/config/env";
import { POLICIES } from "./policies-data";

async function main() {
  const db = await new Database({ uri: loadEnv().MONGODB_URI }).connect();
  try {
    const org = await db.organization.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
    let created = 0;
    for (const p of POLICIES) {
      if (await db.companyPolicy.findFirst({ where: { organizationId: org.id, title: p.title } })) continue;
      await db.companyPolicy.create({ data: { organizationId: org.id, title: p.title, category: p.category, version: p.version, effectiveDate: null, mandatory: true, published: true, summary: p.summary, content: p.content, createdById: null } });
      created++;
    }
    // eslint-disable-next-line no-console
    console.log(`Organization "${org.name}": added ${created} polic${created === 1 ? "y" : "ies"} (${POLICIES.length - created} already there).`);
  } finally {
    await db.disconnect();
  }
}
main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
