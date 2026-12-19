import { z } from "zod";

import { githubFeedSchema, packageChoiceSchema, type PackageChoice } from "@/lib/settings/schema";

// What one API client's feed shows, stored on its row (api_clients.config).
// An empty object is the default: the site's repository choices and no
// packages, which is the response every client got before this existed.

export const apiClientConfigSchema = z.object({
  /** null: follow the site's GitHub feed choices (/admin/api-clients). */
  github: githubFeedSchema.nullable().default(null),
  packages: packageChoiceSchema(false).prefault({}),
});
export type ApiClientConfig = z.infer<typeof apiClientConfigSchema>;

export const DEFAULT_API_CLIENT_CONFIG: ApiClientConfig = apiClientConfigSchema.parse({});

/**
 * Reads a stored config. A value that no longer fits the schema falls back to
 * the default, which shows no more than the site does: never to a wider view.
 */
export function parseApiClientConfig(value: unknown): ApiClientConfig {
  const parsed = apiClientConfigSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : DEFAULT_API_CLIENT_CONFIG;
}

export type { PackageChoice };

/**
 * Featured order from the submitted positions. An entry the form did not list
 * keeps its saved position (its place in `saved`), so a partial list does not
 * push it to the end. With everything listed, only the submitted positions count.
 */
export function orderFeatured<T>(submitted: [number, T][], saved: readonly T[], listed: ReadonlySet<T>): T[] {
  const kept = saved.flatMap((key, index): [number, T][] => (listed.has(key) ? [] : [[index + 1, key]]));
  return [...submitted, ...kept].sort((a, b) => a[0] - b[0]).map(([, key]) => key);
}
