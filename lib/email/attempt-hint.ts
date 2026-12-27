// What to do about a provider's refusal, shown beside the stored error class in
// the delivery log. The class is the provider's own code (or one this app
// derives from it); anything not listed here shows the class alone.

const HINTS: Record<string, string> = {
  brevo_ip_not_authorised:
    "Brevo blocked this server's IP address. The key is fine. In Brevo, open Security, then Authorised IPs, and turn the restriction off: a serverless host has no fixed address to list.",
  brevo_unauthorized:
    "Brevo refused the API key. Either the key is wrong or revoked, or Brevo's Authorised IPs restriction is on and this server's address is not listed.",
  brevo_not_enough_credits: "The Brevo account has no sending credits left for today.",
  brevo_permission_denied: "The Brevo key or account is not allowed to send transactional mail.",
  brevo_account_under_validation: "Brevo has not finished validating the account, so it cannot send yet.",
  brevo_transport: "Brevo could not be reached.",
  resend_validation_error:
    "Resend rejected the message. The usual cause is a sender address on a domain that is not verified in Resend. Check RESEND_SENDER_EMAIL against the verified domains.",
  resend_domain_not_verified: "The sender address is on a domain that is not verified in Resend. Verify it there, or send from a verified domain.",
  resend_testing_recipients_only: "This Resend account has no verified domain, so it can only send to its own address.",
  resend_invalid_api_key: "Resend refused the API key.",
  resend_restricted_api_key: "The Resend key is not allowed to send mail.",
  resend_rate_limit_exceeded: "Resend's rate limit was reached.",
  resend_daily_quota_exceeded: "The Resend account reached its daily limit.",
  resend_transport: "Resend could not be reached.",
  smtp_EAUTH: "The SMTP server refused the login.",
  smtp_rejected: "The SMTP server refused every recipient.",
  quota_reached: "This provider reached today's limit set in the app, so it was skipped.",
  timeout: "The provider did not answer in time.",
};

export function attemptHint(errorClass: string | null | undefined): string | null {
  // hasOwn: the class is the provider's text, and "constructor" must not find Object's.
  return errorClass && Object.hasOwn(HINTS, errorClass) ? HINTS[errorClass] : null;
}
