// Who an alert email goes to: the configured addresses and the developer
// users, each address once whatever its letter case. Pure, so it is tested alone.
export function alertRecipients(configured: readonly string[], developers: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const address of [...configured, ...developers]) {
    const key = address.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(address.trim());
  }
  return out;
}
