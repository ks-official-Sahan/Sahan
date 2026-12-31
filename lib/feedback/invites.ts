import "server-only";

import { createToken, hashToken, verifyTokenTag } from "@/lib/auth/invite-token";
import { kv } from "@/lib/cache/redis";
import { TAGS } from "@/lib/cache/tags";
import { repos } from "@/lib/data";
import { inviteStatus, type FeedbackInviteRow, type FeedbackInviteStatus } from "@/lib/data/feedback-invites";
import { getEnv } from "@/lib/env";
import { kept } from "@/lib/neon/kept";
import { absoluteUrl } from "@/lib/site-url";

import { feedbackInvitePath } from "./invite-path";
import { inviteUseKey, USED, type InviteUse } from "./invite-use";
import { FEEDBACK_INVITE_DAYS } from "./limits";

/** While the database rests, a saved copy of an invite is trusted this long. */
const COPY_SECONDS = 3600;

const liveDeps = {
  find: (tokenHash: string) => kept("forms", ["feedback-invite", tokenHash], [TAGS.feedbackInvites], () => repos.feedbackInvites.findByHash(tokenHash), COPY_SECONDS),
  kv,
  secret: () => getEnv().AUTH_SECRET,
};
export type FindInviteDeps = { find(tokenHash: string): Promise<FeedbackInviteRow | null>; kv: Pick<typeof kv, "get">; secret(): string | undefined };

export type FoundInvite = { status: "OPEN"; invite: FeedbackInviteRow; use: InviteUse } | { status: Exclude<FeedbackInviteStatus, "OPEN"> };

/**
 * The invite behind a link. Null for a token this site never signed. A signed
 * token without a row was replaced by a new link or deleted: it counts as Revoked.
 */
export async function findInvite(token: string, now = new Date(), deps: FindInviteDeps = liveDeps): Promise<FoundInvite | null> {
  const random = verifyTokenTag(token, deps.secret());
  if (!random) return null;
  const tokenHash = hashToken(random);
  const [invite, mark] = await Promise.all([deps.find(tokenHash), deps.kv.get<string>(inviteUseKey(tokenHash)).catch(() => null)]);
  if (!invite) return { status: "REVOKED" };
  const status = mark === USED ? "USED" : inviteStatus(invite, now);
  return status === "OPEN" ? { status, invite, use: { tokenHash, expiresAt: invite.expiresAt } } : { status };
}

/** A new link: what to store, and the URL to give out once. */
export async function newInviteLink(now = Date.now()): Promise<{ tokenHash: string; expiresAt: Date; url: string }> {
  const secret = getEnv().AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  const { token, hash } = createToken(secret);
  return { tokenHash: hash, expiresAt: new Date(now + FEEDBACK_INVITE_DAYS * 86_400_000), url: await absoluteUrl(feedbackInvitePath(token)) };
}
