import type { RepoRow } from "./ApiClientForms";

// The saved setting, flipped where the user flipped it and not yet saved.
const savedShown = (repo: RepoRow) => !repo.hidden && (!repo.isPrivate || repo.shownPrivate);

export function shownRepoIds(rows: readonly RepoRow[], flipped: ReadonlySet<number>): Set<number> {
  return new Set(rows.filter((repo) => savedShown(repo) !== flipped.has(repo.id)).map((repo) => repo.id));
}
