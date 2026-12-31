// Standby database command line. Run from the repo root:
//   pnpm db:standby status            what is active, and what is due
//   pnpm db:standby copy   --yes      copy the active database to the other one now
//   pnpm db:standby switch --yes      copy, check, then move the site to the other database
//
// Both databases must be reachable. copy and switch replace every table of the
// schema on the database that is not active. See docs/backups.md.
import { standbyConfigured } from "../lib/db/active";
import { dueStep, runStandby } from "../lib/standby/run";

const USAGE = "Usage: pnpm db:standby status | copy --yes | switch --yes";

async function main(): Promise<void> {
  const [command, ...flags] = process.argv.slice(2);
  if (!standbyConfigured()) throw new Error("DATABASE_URL and BACKUP_DATABASE_URL must both be set, with the same schema");
  if (command === "status") return console.log(await dueStep());
  if ((command !== "copy" && command !== "switch") || !flags.includes("--yes")) throw new Error(USAGE);
  const result = await runStandby({ forced: command, timeoutMs: 300_000 });
  console.log(result);
  if (result.step === "failed" || result.step === "busy") process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
