import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import { EXTERNAL_REVALIDATE_SECONDS } from "@/lib/cache/cached";
import { TAGS } from "@/lib/cache/tags";
import { log } from "@/lib/log";
import type { PackageChoice } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";

import { readNpmSnapshot } from "./source";
import { choosePackages, npmUrl } from "./view";

// The Packages section of the public site (/about). Never throws: npm down
// with no last good copy is null and the page renders without the section, the
// same way the GitHub section behaves (lib/github-feed/public.ts).

export interface ShowcasePackage {
  name: string;
  version: string;
  description: string | null;
  url: string;
  weeklyDownloads: number;
  featured: boolean;
}

export interface PackagesShowcase {
  packages: ShowcasePackage[];
  generatedAt: string;
}

async function cachedPackages(choice: PackageChoice): Promise<PackagesShowcase | null> {
  "use cache";
  cacheTag(TAGS.npmPackages);
  // Switched off: no registry request at all.
  if (!choice.show) return null;
  try {
    const snapshot = await readNpmSnapshot();
    const packages = choosePackages(snapshot.packages, choice).map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      url: npmUrl(pkg.name),
      weeklyDownloads: pkg.weeklyDownloads,
      featured: pkg.featured,
    }));
    cacheLife({ stale: 300, revalidate: EXTERNAL_REVALIDATE_SECONDS, expire: 86_400 });
    return packages.length > 0 ? { packages, generatedAt: snapshot.fetchedAt } : null;
  } catch (error) {
    log.warn("npm packages unavailable", { error: error instanceof Error ? error.message : String(error) });
    cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
    return null;
  }
}

/** The setting is part of the cache key, so an admin change applies on the next render. */
export async function getPackagesShowcase(): Promise<PackagesShowcase | null> {
  return cachedPackages(await getSetting("npm.packages"));
}
