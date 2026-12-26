/** A Media account as an editor sees it: its name, and nothing about its setup. */
export interface AccountOption {
  id: string;
  name: string;
}

/**
 * Every account a file can be on: the panel's by name, the Environment accounts
 * by id, then the ids files still name although nobody configures them.
 */
export function accountOptions(input: {
  panel: ReadonlyArray<{ id: string; name: string }>;
  configured: ReadonlyArray<{ id: string; source: "panel" | "environment" }>;
  inFiles: Iterable<string>;
}): AccountOption[] {
  const names = new Map(input.panel.map(({ id, name }) => [id, name]));
  for (const id of [...input.configured.map((account) => account.id), ...input.inFiles]) if (!names.has(id)) names.set(id, id);
  return [...names].map(([id, name]) => ({ id, name }));
}
