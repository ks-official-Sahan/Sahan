import { Projects } from "@/contents/projects";
import { syncProjects } from "@/lib/collections/seed";
import { withTx } from "@/lib/data/prisma";
import { db } from "@/lib/db/prisma";

// Pushes contents/projects.ts into the database (content and order) in one
// transaction. Overwrites admin edits to the file's projects; publish and
// feature flags stay as they are. Run after a deploy whose migrations added
// the columns: pnpm db:sync-projects. Then refresh the site cache by saving
// any project in the admin panel, or wait for the next revalidation.

async function main() {
  // ~30 sequential writes; over a slow link to Neon they outlast Prisma's 15 s
  // default, which rolls the whole sync back. Manual script, so a long tx is fine.
  const result = await withTx((tx) => syncProjects(tx, Projects), { timeout: 120_000, maxWait: 20_000 });
  console.log(`✓ Projects synced: ${result.created.length} created, ${result.updated.length} updated`);
  if (result.created.length) console.log(`  created: ${result.created.join(", ")}`);
}

main()
  .catch((error) => {
    console.error("Project sync failed:", error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
