import { constantTimeEqual } from "@sahan-sac/auth-kit/login-unlock";

// Cron route authorization: every caller sends `Authorization: Bearer
// <CRON_SECRET>`. Compared through SHA-256 digests in constant time, so neither the
// secret nor its length leaks through timing. No "server-only" import: this is pure and
// unit tested without a request. Design: docs/plan/admin-cms-adr.md, Step 16.

/**
 * True only when `authorizationHeader` is exactly `Bearer <secret>` for the
 * configured CRON_SECRET. An unset secret never authorizes (a route handler
 * cannot be accidentally left open by a missing environment variable).
 */
export function isValidCronSecret(
  authorizationHeader: string | null | undefined,
  secret: string | undefined
): boolean {
  if (!secret) return false;

  return constantTimeEqual(authorizationHeader ?? "", `Bearer ${secret}`);
}
