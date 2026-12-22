import "server-only";

import { repos } from "@/lib/data";
import { getGitHubSnapshot } from "@/lib/github-feed/source";
import { getNpmSnapshot } from "@/lib/npm/source";
import { getSetting } from "@/lib/settings/service";

import type { SourceDeps } from "./core";
import { sourceReaders } from "./kinds";
import { withPrivateReaders } from "./private-kinds";

/** The readers over this app's own data. */
export const realSourceDeps = (): SourceDeps =>
  withPrivateReaders(
    sourceReaders({
      repos,
      github: getGitHubSnapshot,
      githubSettings: () => getSetting("github.feed"),
      npm: getNpmSnapshot,
      npmSettings: () => getSetting("npm.packages"),
      now: Date.now,
    }),
    { repos, github: getGitHubSnapshot, now: Date.now },
  );
