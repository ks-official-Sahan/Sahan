import { PACKAGE_NAME, type PackageChoice } from "@/lib/settings/schema";

// The owner's npm packages: what the registry answer is trimmed to, and what
// the site and the signed feed show of it. Every field is copied by name, so a
// new registry field (a publisher's email, for one) cannot leak.

export const NPM_SCOPE = "@sahan-sac";
const NPM = "https://www.npmjs.com/package/";
const GITHUB = "https://github.com/";

export interface NpmPackage {
  name: string;
  version: string;
  description: string | null;
  /** Null unless the package names a GitHub repository. */
  repositoryUrl: string | null;
  weeklyDownloads: number;
  publishedAt: string | null;
}

export interface NpmSnapshot {
  fetchedAt: string;
  packages: NpmPackage[];
}

export interface FeedPackage {
  name: string;
  version: string;
  description: string | null;
  npm_url: string;
  repository_url: string | null;
  weekly_downloads: number;
  published_at: string | null;
  featured: boolean;
}

const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** "git+https://github.com/owner/repo.git" as a plain https link; anything else is dropped. */
function repositoryUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.replace(/^git\+/, "").replace(/\.git$/, "");
  return /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(url) && url.startsWith(GITHUB) ? url : null;
}

/** The registry's search answer (/-/v1/search), kept to this scope's packages. */
export function toNpmPackages(body: unknown, scope = NPM_SCOPE): NpmPackage[] {
  const objects = (body as { objects?: unknown } | null)?.objects;
  if (!Array.isArray(objects)) throw new Error("npm search answered without a package list");
  const packages = new Map<string, NpmPackage>();
  for (const entry of objects) {
    const item = (entry ?? {}) as { package?: Record<string, unknown>; downloads?: { weekly?: unknown } };
    const name = item.package?.name;
    const version = text(item.package?.version, 64);
    if (typeof name !== "string" || !name.startsWith(`${scope}/`) || !PACKAGE_NAME.test(name) || !version) continue;
    const weekly = Number(item.downloads?.weekly);
    const date = text(item.package?.date, 40);
    packages.set(name, {
      name,
      version,
      description: text(item.package?.description, 300),
      repositoryUrl: repositoryUrl((item.package?.links as { repository?: unknown } | undefined)?.repository),
      weeklyDownloads: Number.isFinite(weekly) && weekly > 0 ? Math.floor(weekly) : 0,
      publishedAt: date && !Number.isNaN(Date.parse(date)) ? date : null,
    });
  }
  return [...packages.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The name is checked against PACKAGE_NAME before it gets here, so it is safe in a path. */
export const npmUrl = (name: string) => `${NPM}${name}`;

/** Featured packages first, in the order chosen; then the rest, most downloaded first. Empty when switched off. */
export function choosePackages(packages: readonly NpmPackage[], choice: PackageChoice): (NpmPackage & { featured: boolean })[] {
  if (!choice.show) return [];
  const shown = packages.filter((pkg) => !choice.hidden.includes(pkg.name));
  const byName = new Map(shown.map((pkg) => [pkg.name, pkg]));
  const featured = [...new Set(choice.featured)].flatMap((name) => byName.get(name) ?? []);
  const featuredNames = new Set(featured.map((pkg) => pkg.name));
  const rest = shown.filter((pkg) => !featuredNames.has(pkg.name)).sort((a, b) => b.weeklyDownloads - a.weeklyDownloads || a.name.localeCompare(b.name));
  return [...featured.map((pkg) => ({ ...pkg, featured: true })), ...rest.map((pkg) => ({ ...pkg, featured: false }))];
}

/** The `packages` field of the signed feed (/api/github/v1). */
export function toFeedPackages(packages: readonly NpmPackage[], choice: PackageChoice): FeedPackage[] {
  return choosePackages(packages, choice).map((pkg) => ({
    name: pkg.name,
    version: pkg.version,
    description: pkg.description,
    npm_url: npmUrl(pkg.name),
    repository_url: pkg.repositoryUrl,
    weekly_downloads: pkg.weeklyDownloads,
    published_at: pkg.publishedAt,
    featured: pkg.featured,
  }));
}
