import { signInLinkMessage } from "@sahan-sac/email-kit";
import { oneLine, renderEmail as renderLayout, type EmailContent, type EmailTheme, type Rendered } from "@sahan-sac/email-kit/layout";

import { SiteMetadata } from "@/config/site";

// The emails the admin sends (docs/plan/admin-cms-adr.md, step 5). Every
// function takes plain values and returns { subject, html, text }. Subjects are
// flattened to one line and cut short, so a name with a line break in it cannot
// add a header. Links must already be absolute; they are checked in the layout.

export type { Rendered } from "@sahan-sac/email-kit/layout";

const brand = SiteMetadata.title;
// Hex copies of the design tokens: mail has no CSS variables. Button text is white on
// `accent` and dark on `accentDark`; both pairs are above 4.5:1.
/** The admin's violet on its mint paper (app/admin/admin.css). */
const ADMIN_THEME: EmailTheme = { accent: "#5d38f0", accentDark: "#b3a3ff", canvas: "#f3f6f5", mark: "S" };
/** The public site's red on its paper (style/globals.css), for people who wrote through the site. */
const SITE_THEME: EmailTheme = { accent: "#ad230e", accentDark: "#ff8f75", canvas: "#e7e7e3", mark: "S" };

const renderEmail = (subject: string, content: EmailContent, copy = false) => renderLayout(subject, content, { brand, copy, theme: ADMIN_THEME });
const renderVisitorEmail = (subject: string, content: EmailContent) => renderLayout(subject, content, { brand, theme: SITE_THEME });

/** `copy`: the redacted version for EMAIL_CC, with every link left out (lib/email/account-mail.ts). */
export interface CopyOption {
  copy?: boolean;
}

/** A sign-in link (lib/auth/links.ts) under the main button, so the recipient can find the login page again later. */
const signInLater = (url: string | undefined, label = "Sign in later") =>
  url ? { secondaryLink: { label, url, note: "Opens the sign-in page on any device. Your password is still needed." } } : {};
const who = (name: string | null | undefined) => (name ? oneLine(name) : "there");

type CodePurpose = "SIGN_IN" | "ENABLE" | "DISABLE" | "STEP_UP";

/** What each kind of emailed code is for, in the words the email uses. */
const CODE_PURPOSE: Record<CodePurpose, { title: string; use: string; footnote: string }> = {
  SIGN_IN: { title: "sign-in code", use: "finish signing in to", footnote: "If you did not try to sign in, change your password now." },
  ENABLE: { title: "code to turn on two-factor sign-in", use: "turn on two-factor sign-in for", footnote: "If you did not ask for this, change your password now." },
  DISABLE: { title: "code to turn off two-factor sign-in", use: "turn off two-factor sign-in for", footnote: "If you did not ask for this, change your password now." },
  STEP_UP: { title: "confirmation code", use: "confirm a security change in", footnote: "If you did not ask for this, change your password now and tell your team." },
};

export function mfaCode(input: { name?: string | null; code: string; minutes: number; purpose?: CodePurpose }): Rendered {
  const purpose = CODE_PURPOSE[input.purpose ?? "SIGN_IN"];
  return renderEmail(`Your ${purpose.title}: ${oneLine(input.code, 12)}`, {
    preheader: `Your ${brand} admin ${purpose.title}`,
    heading: `Your ${purpose.title}`,
    paragraphs: [
      `Hi ${who(input.name)}, use this code to ${purpose.use} the ${brand} admin. It works once and expires in ${input.minutes} minutes.`,
    ],
    code: oneLine(input.code, 12),
    notice: { text: `Nobody from the site will ask you for this code. ${purpose.footnote}`, tone: "neutral" },
  });
}

export interface SignInDetails {
  name?: string | null;
  ip?: string | null;
  browser?: string | null;
  os?: string | null;
  when: string;
}

const deviceRows = (input: SignInDetails): Array<[string, string]> => [
  ["When", oneLine(input.when)],
  ["Device", oneLine([input.browser, input.os].filter(Boolean).join(" on ") || "Unknown")],
  ["IP address", oneLine(input.ip || "Unknown")],
];

/** `signIn`: a sign-in link, so the latest of these emails is always a way back to the login page. */
export function newLogin(input: SignInDetails & { signIn?: { url: string; validUntil?: string | null } }): Rendered {
  const until = input.signIn?.validUntil ? ` This link works until ${oneLine(input.signIn.validUntil)}.` : "";
  return renderEmail(`New sign-in to the ${brand} admin`, {
    preheader: input.signIn ? "A new device signed in. Keep this email: it has your sign-in link." : "A new device signed in to your account",
    heading: "New sign-in to your account",
    paragraphs: [`Hi ${who(input.name)}, your account was just used to sign in on a device it has not used before.`],
    details: deviceRows(input),
    notice: { text: "Not you? Change your password now, then sign out all other sessions on your account page.", tone: "warning" },
    ...(input.signIn
      ? {
          button: {
            label: "Open the sign-in page",
            url: input.signIn.url,
            note: `Keep this email to find the sign-in page again. Your password is still needed.${until}`,
          },
        }
      : {}),
  });
}

export function passwordChanged(input: SignInDetails): Rendered {
  return renderEmail(`Your ${brand} admin password was changed`, {
    preheader: "Your password was changed",
    heading: "Password changed",
    paragraphs: [`Hi ${who(input.name)}, the password of your admin account was changed and other sessions were signed out.`],
    details: deviceRows(input),
    notice: { text: "Not you? Ask the site owner to disable the account.", tone: "warning" },
  });
}

export function mfaToggled(input: SignInDetails & { enabled: boolean }): Rendered {
  const state = input.enabled ? "turned on" : "turned off";
  return renderEmail(`Two-factor sign-in ${state}`, {
    preheader: `Two-factor sign-in was ${state}`,
    heading: `Two-factor sign-in ${state}`,
    paragraphs: [`Hi ${who(input.name)}, two-factor sign-in was ${state} for your admin account.`],
    details: deviceRows(input),
    notice: { text: "Not you? Change your password now.", tone: "warning" },
  });
}

export function forcedLogout(input: {
  name?: string | null;
  by?: string | null;
  reason?: string | null;
  /** A sign-in link (lib/auth/links.ts), so the login page opens without the unlock secret. */
  signInUrl?: string;
}): Rendered {
  return renderEmail(`You were signed out of the ${brand} admin`, {
    preheader: "Your sessions were ended",
    heading: "Signed out",
    paragraphs: [
      `Hi ${who(input.name)}, all your sessions were ended${input.by ? ` by ${oneLine(input.by)}` : ""}.`,
      "Sign in again to continue.",
    ],
    ...(input.reason ? { details: [["Reason", oneLine(input.reason, 200)]] } : {}),
    ...(input.signInUrl ? { button: { label: "Sign in again", url: input.signInUrl } } : {}),
  });
}

export function invite(
  input: {
    name?: string | null;
    inviterName: string;
    role: string;
    url: string;
    expiresHours: number;
    signInUrl?: string;
  },
  options: CopyOption = {}
): Rendered {
  return renderEmail(`You are invited to the ${brand} admin`, {
    preheader: `${oneLine(input.inviterName)} invited you`,
    heading: "You are invited",
    paragraphs: [
      `Hi ${who(input.name)}, ${oneLine(input.inviterName)} invited you to the ${brand} admin. Choose a password to accept.`,
    ],
    details: [
      ["Your role", oneLine(input.role)],
      ["The link", `Works once, expires in ${input.expiresHours} hours`],
    ],
    button: { label: "Accept invitation", url: input.url },
    ...signInLater(input.signInUrl),
    footnote: "If you were not expecting this, ignore this email and nothing happens.",
  }, options.copy);
}

export function accountCreated(
  input: { name?: string | null; creatorName: string; role: string; signInUrl: string },
  options: CopyOption = {}
): Rendered {
  return renderEmail(`Your ${brand} admin account is ready`, {
    preheader: `${oneLine(input.creatorName)} created your account`,
    heading: "Your account is ready",
    paragraphs: [
      `Hi ${who(input.name)}, ${oneLine(input.creatorName)} created an account for you in the ${brand} admin.`,
      "Sign in with the password they gave you. You choose your own the first time.",
    ],
    details: [["Your role", oneLine(input.role)]],
    button: { label: "Sign in", url: input.signInUrl },
    footnote: "The password is never sent by email. If you were not expecting this, tell the site owner.",
  }, options.copy);
}

export function passwordReset(
  input: { name?: string | null; url: string; expiresMinutes: number; signInUrl?: string },
  options: CopyOption = {}
): Rendered {
  return renderEmail(`Reset your ${brand} admin password`, {
    preheader: "Choose a new password",
    heading: "Reset your password",
    paragraphs: [
      `Hi ${who(input.name)}, someone asked to reset the password of your admin account.`,
      `The link works once and expires in ${input.expiresMinutes} minutes.`,
    ],
    button: { label: "Choose a new password", url: input.url },
    ...signInLater(input.signInUrl, "Sign in afterwards"),
    footnote: "If you did not ask for this, ignore this email; your password stays as it is.",
  }, options.copy);
}

export function signInLinkMail(
  input: { name?: string | null; url: string; validUntil: string; renewal?: boolean },
  options: CopyOption = {},
): Rendered {
  return signInLinkMessage({ brand, name: input.name, url: input.url, validUntil: input.validUntil, renewal: input.renewal, copy: options.copy, theme: ADMIN_THEME });
}

export function contactNotify(input: {
  name: string;
  email: string;
  subject?: string | null;
  message: string;
  receivedAt: string;
  adminUrl?: string | null;
}): Rendered {
  return renderEmail(`New message from ${oneLine(input.name)}`, {
    preheader: oneLine(input.message, 90),
    heading: `New message from ${oneLine(input.name)}`,
    paragraphs: [],
    quote: input.message,
    details: [
      ["From", oneLine(input.name)],
      ["Email", oneLine(input.email, 254)],
      ...(input.subject ? [["Subject", oneLine(input.subject, 200)] as [string, string]] : []),
      ["Received", oneLine(input.receivedAt)],
    ],
    ...(input.adminUrl ? { button: { label: "Open in the admin", url: input.adminUrl } } : {}),
    footnote: "Reply to this email to answer them directly.",
  });
}

export function emailChangeVerify(input: { name?: string | null; url: string; expiresMinutes: number }): Rendered {
  return renderEmail(`Confirm your new ${brand} admin email`, {
    preheader: "Confirm this address to finish changing your email",
    heading: "Confirm your new email",
    paragraphs: [
      `Hi ${who(input.name)}, confirm this address to finish changing the email on your admin account.`,
      `The link works once and expires in ${input.expiresMinutes} minutes.`,
    ],
    button: { label: "Confirm this email", url: input.url },
    footnote: "If you did not ask for this, ignore this email; your account keeps its current address.",
  });
}

export function emailChanged(input: SignInDetails & { newEmail: string }): Rendered {
  return renderEmail(`Your ${brand} admin email was changed`, {
    preheader: "Your account email was changed",
    heading: "Email address changed",
    paragraphs: [`Hi ${who(input.name)}, the email on your admin account was changed to ${oneLine(input.newEmail, 254)}.`],
    details: deviceRows(input),
    notice: { text: "Not you? Ask the site owner to disable the account.", tone: "warning" },
  });
}

export function contactAutoReply(input: { name: string }): Rendered {
  return renderVisitorEmail(`Thanks for your message, ${oneLine(input.name, 40)}`, {
    preheader: "Your message reached me",
    heading: "Thanks for getting in touch",
    paragraphs: [
      `Hi ${who(input.name)}, your message reached me. I read every one and reply as soon as I can, usually within a few days.`,
      `${brand}`,
    ],
    footnote: "This is an automatic confirmation. You do not need to reply to it.",
  });
}

/** To developers and super admins: new Feedback is waiting for approval. The link signs them in and opens it. */
export function feedbackNotify(input: { name: string; roleLine?: string | null; rating?: number | null; message: string; adminUrl: string }): Rendered {
  return renderEmail(`New feedback from ${oneLine(input.name, 80)}`, {
    preheader: "New Feedback is waiting for approval",
    status: { label: "Waiting for approval", tone: "warning" },
    heading: `New feedback from ${oneLine(input.name, 80)}`,
    paragraphs: [],
    quote: input.message,
    details: [
      ["From", oneLine(input.name)],
      ...(input.roleLine ? [["Role", oneLine(input.roleLine, 200)] as [string, string]] : []),
      ...(input.rating ? [["Rating", `${input.rating} of 5`] as [string, string]] : []),
    ],
    button: { label: "Review in the admin", url: input.adminUrl },
    footnote: "It stays hidden from the site until one of you approves it.",
  });
}

/** To a client the owner asks for Feedback. `note` is the owner's own words, as plain text. */
export function feedbackInvite(input: { name: string; note?: string | null; url: string; days: number }): Rendered {
  return renderVisitorEmail(`${oneLine(input.name, 40)}, how was it working with me?`, {
    preheader: "A short form, about two minutes",
    heading: "How was it working together?",
    paragraphs: [`Hi ${who(input.name)}, I would love to hear how it was to work with me. It takes about two minutes, and you choose what to say.`],
    ...(input.note ? { quote: input.note } : {}),
    button: { label: "Share your feedback", url: input.url },
    footnote: `This link is only for you, works once and ends in ${input.days} days. I asked you personally: there is no mailing list and no reminder. Reply to this email to have your details removed.`,
  });
}

/** To the writer, on submit. Fixed words and their name only: their message is never echoed back. */
export function feedbackThanks(input: { name: string }): Rendered {
  return renderVisitorEmail(`Thank you for your feedback, ${oneLine(input.name, 40)}`, {
    preheader: "Your feedback reached me",
    heading: "Thank you for your feedback",
    paragraphs: [
      `Hi ${who(input.name)}, thank you for taking the time to write about working together. It means a lot.`,
      "I review every piece of feedback before it appears on the site, so yours will be approved soon. I will email you when it is live.",
      `${brand}`,
    ],
    footnote: "Changed your mind? Reply to this email and I will remove it.",
  });
}

/** To the writer, once approved: it is live, with a link to it. */
export function feedbackApproved(input: { name: string; url: string }): Rendered {
  return renderVisitorEmail(`Your feedback is live, ${oneLine(input.name, 40)}`, {
    preheader: "Your feedback is now on the site",
    status: { label: "Live", tone: "success" },
    heading: "Your feedback is live",
    paragraphs: [
      `Hi ${who(input.name)}, your feedback is now on the site. Thank you again for your kind words and for working with me.`,
      `${brand}`,
    ],
    button: { label: "See it on the site", url: input.url },
    footnote: "Want it changed or removed? Reply to this email.",
  });
}

const alertStatus = (down: boolean): NonNullable<EmailContent["status"]> => (down ? { label: "Down", tone: "danger" } : { label: "Recovered", tone: "success" });

/** Uptime alert: a Monitor went DOWN, or recovered. Names the Product, the Monitor and the check's message. */
export function monitorAlert(input: { state: "down" | "recovered"; product: string; monitor: string; message: string }): Rendered {
  const down = input.state === "down";
  return renderEmail(`${down ? "Down" : "Recovered"}: ${oneLine(input.product, 80)} / ${oneLine(input.monitor, 80)}`, {
    preheader: oneLine(input.message, 90),
    status: alertStatus(down),
    heading: `${oneLine(input.product, 80)} ${down ? "is failing a check" : "is passing its check again"}`,
    paragraphs: [],
    details: [
      ["Product", oneLine(input.product, 200)],
      ["Monitor", oneLine(input.monitor, 200)],
      ["Message", oneLine(input.message, 200)],
    ],
  });
}

/** AI provider incident: a Purpose lost its last working Provider, or has one again. Names and error classes only. */
export function providerAlert(input: { state: "down" | "recovered"; purpose: string; providers: Array<{ name: string; errorClass: string | null }> }): Rendered {
  const down = input.state === "down";
  const purpose = oneLine(input.purpose, 80);
  return renderEmail(`${down ? "No AI provider" : "AI provider back"}: ${purpose}`, {
    preheader: down ? `${purpose} has no working provider` : `${purpose} has a working provider again`,
    status: alertStatus(down),
    heading: down ? "No working AI provider" : "AI provider working again",
    paragraphs: [],
    details: [
      ["Purpose", purpose],
      ...(down
        ? input.providers.map((p): [string, string] => [oneLine(p.name, 80), `Failing${p.errorClass ? `, last error ${oneLine(p.errorClass, 40)}` : ""}`])
        : []),
    ],
  });
}

/** Integration health: a check failed three times in a row, or passed again. Name and count only. */
export function integrationAlert(input: { state: "down" | "recovered"; name: string; failures: number }): Rendered {
  const down = input.state === "down";
  const name = oneLine(input.name, 80);
  return renderEmail(`${down ? "Down" : "Recovered"}: ${name}`, {
    preheader: down ? "An integration is failing its checks" : "An integration is passing its checks again",
    status: alertStatus(down),
    heading: `${name} ${down ? "is failing its checks" : "is working again"}`,
    paragraphs: [],
    details: [["Integration", oneLine(input.name, 200)], ...(down ? [["Failed in a row", String(input.failures)] as [string, string]] : [])],
  });
}

/** A scheduled topic became a draft. Nothing is published: a person reviews it. */
export function topicReady(input: { title: string; url: string }): Rendered {
  return renderEmail(`Draft ready: ${oneLine(input.title, 120)}`, {
    preheader: "A draft from the Topic queue is ready to review",
    status: { label: "Draft", tone: "neutral" },
    heading: oneLine(input.title, 200),
    paragraphs: ["This draft was written from the Topic queue. It stays unpublished until a person publishes it."],
    button: { label: "Review the draft", url: input.url },
  });
}

/** The weekly Draft answers run. Numbers only: a question may still hold something private. */
export function draftAnswersReady(input: { count: number; url: string }): Rendered {
  const ready = `${input.count} new draft answer${input.count === 1 ? " is" : "s are"} waiting for review`;
  return renderEmail(ready, {
    preheader: "The chatbot uses none of them until someone approves it",
    heading: ready,
    paragraphs: ["They come from questions the chatbot could not answer well. It uses none of them until someone approves it."],
    button: { label: "Review draft answers", url: input.url },
  });
}

/** The GitHub token is close to its end. The subject states the real days left. */
export function tokenExpiry(input: { daysLeft: number; expiresAt: string }): Rendered {
  const when = input.daysLeft <= 0 ? "today" : input.daysLeft === 1 ? "tomorrow" : `in ${input.daysLeft} days`;
  return renderEmail(`GitHub token expires ${when}`, {
    preheader: "The GitHub feed stops updating after that",
    status: { label: input.daysLeft <= 1 ? "Urgent" : "Action needed", tone: input.daysLeft <= 1 ? "danger" : "warning" },
    heading: `Your GitHub token expires ${when}`,
    paragraphs: [
      "After that, the GitHub feed and the GitHub section of the about page stop updating.",
      "Create a new GitHub token, update the GITHUB_TOKEN environment variable, and redeploy.",
    ],
    details: [["Expires", oneLine(input.expiresAt)]],
  });
}

/** A usage limit reached 80%. Provider, scope, period and metric only. */
export function limitAlert(input: { provider: string; model: string | null; period: "daily" | "monthly"; metric: string; percent: number }): Rendered {
  const scope = input.model ? `${oneLine(input.provider, 80)} / ${oneLine(input.model, 120)}` : oneLine(input.provider, 80);
  return renderEmail(`Limit at ${input.percent}%: ${scope}`, {
    preheader: "A usage limit is close to its end",
    status: input.percent >= 100 ? { label: "Limit reached", tone: "danger" } : { label: "Near the limit", tone: "warning" },
    heading: `${input.percent}% of a usage limit is used`,
    paragraphs: [],
    details: [
      ["Limit", scope],
      ["Period", input.period === "daily" ? "Daily" : "Monthly"],
      ["Counts", oneLine(input.metric, 20)],
    ],
  });
}

/** An operational notice for developers: a scheduler, database or plan-limit problem. */
export function siteAlert(input: { title: string; lines: string[] }): Rendered {
  return renderEmail(oneLine(input.title, 120), {
    preheader: oneLine(input.lines[0] ?? "The site needs attention", 90),
    status: { label: "Needs attention", tone: "warning" },
    heading: oneLine(input.title, 120),
    paragraphs: input.lines.map((line) => oneLine(line, 300)),
  });
}
