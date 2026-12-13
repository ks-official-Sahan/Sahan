// CLI entry for the monitoring seed. Run through the package script:
//   db:seed-monitoring = node --env-file-if-exists=.env.local --conditions=react-server --import tsx prisma/seed-monitoring.ts
// Idempotent: only writes when no Product exists (lib/monitoring/seed.ts).
// Not run against the real database by this agent (docs/plan/admin-cms-adr.md, Step 12).

import { createRepos } from "../lib/data/prisma";
import { db } from "../lib/db/prisma";
import { seedMonitoring } from "../lib/monitoring/seed";

async function main(): Promise<void> {
  const outcome = await seedMonitoring(createRepos(db).monitors);
  console.log(JSON.stringify(outcome));
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Monitoring seed failed");
    process.exit(1);
  });
