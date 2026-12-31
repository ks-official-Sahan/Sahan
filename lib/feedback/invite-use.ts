// The Redis mark that a Feedback invite was used, for the time a post waits in
// the queue (lib/neon/outbox) and the database still shows the invite as open.

export interface InviteUse {
  tokenHash: string;
  expiresAt: Date;
}

export const SENDING = "sending";
export const USED = "used";

export const inviteUseKey = (tokenHash: string) => `feedback:invite:${tokenHash}`;

/** Until the invite expires, plus two days: the queue empties within a day. */
export const inviteUseSeconds = ({ expiresAt }: InviteUse, now: Date) => Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)) + 2 * 86_400;
