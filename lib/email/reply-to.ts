import { assertAddress } from "@sahan-sac/email-kit";

/**
 * Where a reply to an outgoing mail lands. A message that names its own
 * reply-to keeps it (the contact notification answers the person who wrote).
 * Every other message answers to the site owner, the first address in
 * RESEND_RECIPIENT_EMAILS, instead of the sending address, which may be a
 * mailbox nobody reads. A missing or malformed owner address means no
 * reply-to: a typo in that variable must never stop a password reset.
 */
export function replyToFor(own: string | undefined, ownerAddresses: readonly string[] | undefined): string | undefined {
  if (own !== undefined) return own;
  const owner = ownerAddresses?.[0];
  if (!owner) return undefined;
  try {
    return assertAddress(owner, "reply-to");
  } catch {
    return undefined;
  }
}
