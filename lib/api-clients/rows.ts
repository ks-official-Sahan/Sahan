import type { PackageRow, RepoRow } from "@/components/admin/api-clients/ApiClientForms";
import { formatDateTime } from "@/lib/admin/format";
import type { GitHubSnapshot } from "@/lib/github-feed/types";
import type { NpmPackage } from "@/lib/npm/view";
import type { GitHubFeedSetting, PackageChoice } from "@/lib/settings/schema";

/** Table rows for the admin choice forms: the fetched list joined with one set of saved choices. */

export function repoRows(snapshot: GitHubSnapshot, feed: GitHubFeedSetting): RepoRow[] {
  const featured = new Map(feed.featured.map((id, index) => [id, index + 1]));
  const hidden = new Set(feed.hidden);
  const shownPrivate = new Set(feed.shownPrivate);
  return snapshot.repos.map((repo) => ({
    id: repo.id,
    name: repo.name,
    isPrivate: repo.isPrivate,
    isFork: repo.isFork,
    isArchived: repo.isArchived,
    language: repo.language,
    featuredAt: featured.get(repo.id) ?? null,
    hidden: hidden.has(repo.id),
    shownPrivate: shownPrivate.has(repo.id),
  }));
}

export function packageRows(packages: NpmPackage[], choice: PackageChoice): PackageRow[] {
  const featured = new Map(choice.featured.map((name, index) => [name, index + 1]));
  const hidden = new Set(choice.hidden);
  return packages.map((pkg) => ({
    name: pkg.name,
    version: pkg.version,
    weeklyDownloads: pkg.weeklyDownloads,
    shown: !hidden.has(pkg.name),
    featuredAt: featured.get(pkg.name) ?? null,
  }));
}

/** Text for "the previous secret works until…", or null once the overlap is over. */
export function overlapUntil(until: Date | null, nowMs: number): string | null {
  return until && until.getTime() > nowMs ? formatDateTime(until) : null;
}
