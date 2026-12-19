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
