import { z } from "zod";

// A data-subject request from /privacy/request (PDPA sections 13-16). Stored
// as an Inquiry with source "privacy-request", so it lands in Leads.

export const PRIVACY_REQUEST_KINDS = {
  access: "See my data",
  correct: "Correct my data",
  delete: "Delete my data",
  other: "Something else about my data",
} as const;

export type PrivacyRequestKind = keyof typeof PRIVACY_REQUEST_KINDS;

const oneLine = z.string().refine((value) => !/[\r\n]/.test(value), "Cannot contain line breaks.");

export const privacyRequestSchema = z.object({
  name: z.string().trim().min(1, "Your name is required.").max(120, "Name is too long.").pipe(oneLine),
  email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254, "Email is too long.").pipe(oneLine),
  kind: z.enum(Object.keys(PRIVACY_REQUEST_KINDS) as [PrivacyRequestKind, ...PrivacyRequestKind[]], {
    message: "Choose what you need.",
  }),
  details: z.string().trim().max(2000, "Keep it under 2000 characters.").optional().default(""),
  website: z.string().optional().default(""),
  token: z.string().min(1, "Reload the page and try again."),
  turnstileToken: z.string().optional().default(""),
});

export type PrivacyRequestData = z.infer<typeof privacyRequestSchema>;

/** The Lead's topic: marks it as a privacy request in the list and the owner's email. */
export function privacyTopic(kind: PrivacyRequestKind): string {
  return `Privacy request: ${PRIVACY_REQUEST_KINDS[kind]}`;
}

/** The Lead's message, which must be non-empty even when no details were given. */
export function privacyMessage(data: Pick<PrivacyRequestData, "kind" | "details">): string {
  return data.details || `${PRIVACY_REQUEST_KINDS[data.kind]}. No details given.`;
}
