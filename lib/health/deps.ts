import "server-only";

import { BUILTIN_ADAPTERS } from "@sahan-sac/ai-core/adapters";
import { providerOn } from "@sahan-sac/ai-core/config";
import { checkCredential, credentialFieldsOf } from "@sahan-sac/ai-core/credentials";
import { fetchLiveList, LIVE_LIST_ENDPOINTS } from "@sahan-sac/ai-core/live-models";
import { outcomeOf, type Outcome } from "@sahan-sac/ai-core/incidents";
import { MAX_RECIPIENTS } from "@sahan-sac/email-kit/guards";
import type { Rendered } from "@sahan-sac/email-kit/layout";

import { providerLabel } from "@/lib/ai/credentials/deps";
import { sendEmail } from "@/lib/email";
import { checkBrevo, checkDatabase, checkIndexNow, checkMediaAccounts, checkRedis, checkResend, type IntegrationStatus } from "@/lib/admin/integrations";
import { guardedFetch } from "@/lib/ai/credentials/address";
import { readCredentialedEnv } from "@/lib/ai/credentials/server";
import { limitMeters } from "@/lib/ai/activity/analytics";
import { limitUsage, loadAiRuntime, readSavedConfig } from "@/lib/ai/runtime";
import { SUPER_ROLE } from "@/lib/auth/kit-config";
import { withTx, repos } from "@/lib/data";
import type { HealthDeps } from "./run";

// The production wiring of the health pass (#144): the database, the saved
// configuration, the free endpoints and the developers' mailbox. Each part is
// read here; the rules live in the modules next to it.

/** A free key check is short: the whole check group has 10 s. */
const PROVIDER_TIMEOUT_MS = 4_000;
const PURPOSES = ["blog", "chat"] as const;

/** Developers only (SUPER_ROLE is DEVELOPER in code). */
async function mailDevelopers(message: Rendered): Promise<boolean> {
  const developers = await repos.users.activeEmailsByRole(SUPER_ROLE);
  let ok = true;
  for (let start = 0; start < developers.length; start += MAX_RECIPIENTS) {
    const result = await sendEmail({
      to: developers.slice(start, start + MAX_RECIPIENTS),
      subject: message.subject,
      html: message.html,
      text: message.text,
      // No AI or integration category exists in the email kit; "security" is the closest operational class.
      category: "security",
    });
    if (!result.ok) ok = false;
  }
  return ok && developers.length > 0;
}

type Credentialed = Awaited<ReturnType<typeof readCredentialedEnv>>;

/** Providers that are configured and switched on. Their free check is the only thing that runs. */
async function configuredProviderIds(credentials: () => Promise<Credentialed>): Promise<string[]> {
  const [credentialed, read] = await Promise.all([credentials(), readSavedConfig()]);
  const config = read.kind === "saved" ? read.saved.config : {};
  return BUILTIN_ADAPTERS.filter((adapter) => adapter.missing(credentialed.env).length === 0 && providerOn(config, adapter.id)).map((adapter) => adapter.id);
}

/** One free key check: the Provider's own key endpoint. Refreshes its model list when it has one. No tokens are spent. */
async function checkProvider(providerId: string, credentials: () => Promise<Credentialed>): Promise<Outcome | null> {
  const credentialed = await credentials();
  const env = credentialed.env as unknown as Record<string, unknown>;
  const fetchFree = guardedFetch(credentialed.savedOrigins);
  const values = Object.fromEntries(credentialFieldsOf(providerId).map((field) => [field.name, typeof env[field.name] === "string" ? (env[field.name] as string) : undefined]));
  const check = await checkCredential(providerId, values, fetchFree, PROVIDER_TIMEOUT_MS);
  const list = Object.hasOwn(LIVE_LIST_ENDPOINTS, providerId) ? LIVE_LIST_ENDPOINTS[providerId] : undefined;
  const key = list ? env[list.keyVar] : undefined;
  const addressSet = credentialFieldsOf(providerId).some((field) => field.address && typeof env[field.name] === "string" && env[field.name] !== "");
  if (list && typeof key === "string" && key && !addressSet && check.status !== "failed") {
    const models = await fetchLiveList(providerId, key, fetchFree, { timeoutMs: PROVIDER_TIMEOUT_MS, maxBytes: 2 * 1024 * 1024 });
    if (models.ok) await repos.aiProviderState.saveModels(providerId, models.models, new Date());
  }
  if (check.status === "ok") return { ok: true };
  if (check.status === "failed") return outcomeOf(false, check.reason);
  return null;
}

const toProbe = (row: IntegrationStatus) => ({ name: row.name, reachable: row.reachable });

export function healthDeps(now: () => Date = () => new Date()): HealthDeps {
  // One credential read per pass, shared by every Provider check (not one read per Provider).
  let credentialed: Promise<Credentialed> | undefined;
  const credentials = () => (credentialed ??= readCredentialedEnv());
  return {
    now,
    schedule: {
      now,
      transact: (fn) => withTx((tx) => fn(tx)),
      claimClock: (key, at, everyMs) => repos.healthState.claimClock(key, at, everyMs),
      providerIds: () => configuredProviderIds(credentials),
      checkProvider: (id) => checkProvider(id, credentials),
      // One group per check, each capped on its own: a late one gives no outcome and is named in the log. Media names stay out of the log.
      probes: [
        { name: "Database", run: async () => [await checkDatabase()].map(toProbe) },
        { name: "Redis", run: async () => [await checkRedis()].map(toProbe) },
        { name: "Resend", run: async () => [await checkResend()].map(toProbe) },
        { name: "Brevo", run: async () => [await checkBrevo()].map(toProbe) },
        { name: "IndexNow", run: async () => [await checkIndexNow()].map(toProbe) },
        { name: "Media storage", run: async () => (await checkMediaAccounts()).map(toProbe) },
      ],
    },
    purposes: async () =>
      Promise.all(
        PURPOSES.map(async (purpose) => ({
          purpose,
          providerIds: (await loadAiRuntime(purpose)).providers.map((provider) => provider.group ?? provider.name),
        })),
      ),
    open: () => repos.aiIncidents.open(),
    meters: async () => {
      const read = await readSavedConfig();
      if (read.kind !== "saved") return [];
      const usage = await limitUsage(read.saved.config);
      return limitMeters(read.saved.config.limits, usage ?? { kind: "unreadable" }).map(({ providerId, model, period, metric, percent, state }) => ({ providerId, model, period, metric, percent, state }));
    },
    transact: (fn) => withTx((tx) => fn(tx)),
    healthState: {
      claim: (key, at) => repos.healthState.claim(key, at),
      release: (key) => repos.healthState.release(key),
      restore: (key, from, to) => repos.healthState.restore(key, from, to),
    },
    providerName: (id) => providerLabel(id) ?? id,
    mail: mailDevelopers,
  };
}

