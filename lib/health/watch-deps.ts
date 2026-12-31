import "server-only";

import { quotaKey } from "@sahan-sac/email-kit/quota";

import { checkBrevo, checkIndexNow, checkResend } from "@/lib/admin/integrations";
import { kv } from "@/lib/cache/redis";
import { activeDatabase, standbyConfigured } from "@/lib/db/active";
import { brevoDailyLimit } from "@/lib/email";
import { mailDevelopers } from "@/lib/email/developers";
import { siteAlert } from "@/lib/email/templates";
import { budgetOff, readUsage } from "@/lib/neon/rest";

import { alertDevelopersOnce } from "./alert-once";
import type { WatchDeps, WatchState } from "./watch";

// The production wiring of ./watch.ts, and the "database is down" email. No part of it reads the database.

const STATE_KEY = "health:watch";
const STATE_TTL_SECONDS = 40 * 86_400;

const readState = () => kv.get<WatchState>(STATE_KEY);

/** The last results, in the shape of healthState.integrationResults(). Empty while Redis is away. */
export async function watchedResults(): Promise<Array<{ name: string; failures: number; checkedAt: Date }>> {
  const state = await readState().catch(() => null);
  return Object.entries(state ?? {}).map(([name, { failures, checkedAt }]) => ({ name, failures, checkedAt: new Date(checkedAt) }));
}

export function watchDeps(): WatchDeps {
  return {
    now: Date.now,
    read: readState,
    write: (state) => kv.set(STATE_KEY, state, { ttlSeconds: STATE_TTL_SECONDS }),
    probes: [checkResend, checkBrevo, checkIndexNow].map((check) => ({
      name: check.name,
      run: async () => {
        const { name, reachable } = await check();
        return [{ name, reachable }];
      },
    })),
    allowances: async () => {
      const limit = brevoDailyLimit();
      if (limit <= 0) return [];
      const key = quotaKey("brevo-api", new Date());
      return [{ key, name: "Brevo emails today", used: Number((await kv.get<number>(key)) ?? 0), limit, effect: "At the limit the site sends through the next email provider until midnight UTC." }];
    },
    usageReportedAt: async () => {
      if (budgetOff()) return undefined;
      const usage = await readUsage(await activeDatabase());
      // Without a standby database a site that never reported simply does not use the workflow.
      return usage?.at ?? (standbyConfigured() ? null : undefined);
    },
    mail: mailDevelopers,
    once: alertDevelopersOnce,
  };
}

/** One email a day while the database does not answer. */
export function alertDatabaseDown(): Promise<void> {
  return alertDevelopersOnce(
    "database-down",
    86_400,
    siteAlert({
      title: "The database is not answering",
      lines: [
        "Public pages, the chatbot and the forms keep working from saved copies, and what visitors send waits in the encrypted queue. The admin and sign-in need the database.",
        "Check the project in the Neon console. A used-up compute or transfer limit stops it until the next period or an upgrade.",
      ],
    }),
  );
}
