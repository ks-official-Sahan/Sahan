import { z } from "zod";
import type { MonitorKind } from "./types";

const isHttpUrl = (raw: string) => {
  try {
    const { protocol } = new URL(raw);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

const resourceId = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);

export const httpConfigSchema = z.object({
  url: z.string().max(2000).refine(isHttpUrl, "URL must use http or https"),
  expectedStatus: z.int().min(100).max(599).optional(),
  keyword: z.string().max(200).optional(),
});

export const tcpConfigSchema = z.object({
  host: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .refine((h) => !h.includes("/") && !/\s/.test(h), "host must not contain / or spaces"),
  port: z.int().min(1).max(65535).default(443),
});

export const dnsConfigSchema = z.object({
  name: z.string().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/),
  type: z.enum(["A", "AAAA", "CNAME", "MX", "TXT"]),
  expected: z.string().max(500).optional(),
});

export const vercelConfigSchema = z.object({
  projectId: resourceId,
  teamId: resourceId.optional(),
});

// Owner and repo must not start with "." so "." and ".." cannot climb the API path.
export const githubActionsConfigSchema = z.object({
  repo: z.string().max(200).regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]*\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/),
  workflow: z.string().max(200).regex(/^[A-Za-z0-9_.-]+\.(yml|yaml)$/),
  branch: z.string().min(1).max(200).regex(/^\S+$/).optional(),
});

export type HttpConfig = z.infer<typeof httpConfigSchema>;
export type TcpConfig = z.infer<typeof tcpConfigSchema>;
export type DnsConfig = z.infer<typeof dnsConfigSchema>;
export type VercelConfig = z.infer<typeof vercelConfigSchema>;
export type GithubActionsConfig = z.infer<typeof githubActionsConfigSchema>;
export type AnyConfig = HttpConfig | TcpConfig | DnsConfig | VercelConfig | GithubActionsConfig;

const schemas = {
  HTTP: httpConfigSchema,
  TCP: tcpConfigSchema,
  DNS: dnsConfigSchema,
  VERCEL: vercelConfigSchema,
  GITHUB_ACTIONS: githubActionsConfigSchema,
} as const;

export function parseMonitorConfig(
  kind: MonitorKind,
  raw: unknown,
): { ok: true; config: AnyConfig } | { ok: false; error: string } {
  const result = schemas[kind].safeParse(raw);
  if (!result.success) return { ok: false, error: result.error.issues[0]?.message ?? "invalid config" };
  return { ok: true, config: result.data };
}

// Config never holds secrets, so the summary is safe to show.
export function configSummary(kind: MonitorKind, config: AnyConfig): string {
  switch (kind) {
    case "HTTP":
      return `GET ${(config as HttpConfig).url}`;
    case "TCP":
      return `tcp ${(config as TcpConfig).host}:${(config as TcpConfig).port}`;
    case "DNS":
      return `${(config as DnsConfig).type} ${(config as DnsConfig).name}`;
    case "VERCEL":
      return `Vercel project ${(config as VercelConfig).projectId}`;
    case "GITHUB_ACTIONS":
      return `GitHub ${(config as GithubActionsConfig).repo} ${(config as GithubActionsConfig).workflow}`;
  }
}
