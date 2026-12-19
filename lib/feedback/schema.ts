import { z } from "zod";

// The public Feedback form (app/api/feedback). Pure, so it is unit-tested.

export const FEEDBACK_MESSAGE_MIN = 20;
export const FEEDBACK_MESSAGE_MAX = 1000;

const oneLine = z.string().refine((value) => !/[\r\n]/.test(value), "Cannot contain line breaks.");
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} is too long.`)
    .pipe(oneLine)
    .optional()
    .transform((value) => value || null);

/** A form checkbox arrives as "on"/"true" when ticked and is missing otherwise. */
const ticked = z.preprocess((value) => value === "on" || value === "true" || value === true, z.boolean());

export const feedbackFormSchema = z.object({
  name: z.string().trim().min(1, "Your name is required.").max(120, "Name is too long.").pipe(oneLine),
  email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254, "Email is too long.").pipe(oneLine),
  roleLine: optionalText(160, "Role or company"),
  message: z
    .string()
    .trim()
    .min(FEEDBACK_MESSAGE_MIN, `Write at least ${FEEDBACK_MESSAGE_MIN} characters.`)
    .max(FEEDBACK_MESSAGE_MAX, `Keep it under ${FEEDBACK_MESSAGE_MAX} characters.`),
  rating: z.preprocess(
    (value) => (value === "" || value === undefined || value === null ? null : Number(value)),
    z.number().int().min(1).max(5).nullable(),
  ),
  serviceGroupId: optionalText(64, "Service"),
  consent: ticked.refine((value) => value, "Please agree so it can be shown on the site."),
  /** Honeypot: humans never see or fill it. */
  website: z.string().optional().default(""),
  token: z.string().min(1, "Reload the page and try again."),
  turnstileToken: z.string().optional().default(""),
});

export type FeedbackFormData = z.infer<typeof feedbackFormSchema>;

/** Field name to first error, for inline messages. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
