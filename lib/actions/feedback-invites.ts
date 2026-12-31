"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, fieldErrorsFrom, formValues, type ActionState } from "@/lib/actions/state";
import { audit } from "@/lib/admin/audit";
import { limit } from "@/lib/cache/ratelimit";
import { TAGS } from "@/lib/cache/tags";
import { repos, withTx } from "@/lib/data";
import { sendEmail } from "@/lib/email";
import { feedbackInvite } from "@/lib/email/templates";
import { newInviteLink } from "@/lib/feedback/invites";
import { FEEDBACK_INVITE_DAYS, FEEDBACK_INVITE_NOTE_MAX } from "@/lib/feedback/limits";
import { log } from "@/lib/log";
import { forgetKept } from "@/lib/neon/kept";

// Feedback invites. Every action needs feedback:approve, like the moderation
// of Feedback itself (lib/actions/feedback.ts). Audit rows never hold the
// invited person's email or the note.

const INVITES_PATH = "/admin/feedback/invites";
const UNEXPECTED = "Something went wrong. Nothing was changed.";
const TOO_MANY = "You made many links. Try again in an hour.";

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .optional()
    .transform((value) => value || null);

const inviteSchema = z
  .object({
    name: z.string().trim().min(1, "Enter their name.").max(120, "Use at most 120 characters.").regex(/^[^\r\n]*$/, "Cannot contain line breaks."),
    email: z.union([z.literal(""), z.email("Enter a valid email address.").max(254)], "Enter a valid email address.").transform((value) => value || null),
    serviceGroupId: optional(64),
    note: optional(FEEDBACK_INVITE_NOTE_MAX),
    notify: z.string().optional(),
  })
  .refine((value) => value.email || value.notify !== "1", { path: ["email"], message: "Enter an email, or turn off emailing the link." });

const logged = (what: string, error: unknown) => {
  log.error(what, { error: error instanceof Error ? error.message : String(error) });
  return fail(UNEXPECTED);
};

export async function createFeedbackInviteAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const access = await authorizeAction("feedback:approve");
  if (!access.ok) return fail(access.error);
  const { user: actor } = access;

  const values = formValues(formData);
  const parsed = inviteSchema.safeParse({ ...values, email: (values.email ?? "").trim().toLowerCase() });
  if (!parsed.success) return fail("Check the form.", fieldErrorsFrom(parsed.error.issues));
  if (!(await limit("invite:actor", actor.id)).ok) return fail(TOO_MANY);
  const { name, email, serviceGroupId, note, notify } = parsed.data;
  if (serviceGroupId && !(await repos.serviceGroups.find(serviceGroupId))) return fail("Check the form.", { serviceGroupId: "Choose a service from the list." });

  let url: string;
  let id: string;
  try {
    const link = await newInviteLink();
    url = link.url;
    id = await withTx(async (tx) => {
      // One Open invite per person: a new one replaces the old link.
      if (email) await tx.feedbackInvites.revokeUnusedTo(email, new Date());
      const row = await tx.feedbackInvites.create({ name, email, note, serviceGroupId, tokenHash: link.tokenHash, expiresAt: link.expiresAt, createdById: actor.id });
      await audit({ action: "feedback.invite.created", actor, entityType: "FeedbackInvite", entityId: row.id, after: { name, expiresAt: link.expiresAt, emailed: notify === "1" } }, tx);
      return row.id;
    });
  } catch (error) {
    return logged("feedback invite create failed", error);
  }
  await forgetKept(TAGS.feedbackInvites);
  revalidatePath(INVITES_PATH);

  if (!email || notify !== "1") return done(`Link ready for ${name}. Copy it now: it is shown only once.`, { link: url });
  const mail = feedbackInvite({ name, note, url, days: FEEDBACK_INVITE_DAYS });
  const sent = await sendEmail({ to: email, subject: mail.subject, html: mail.html, text: mail.text, category: "contact", ref: `feedback-invite:${id}` }, { actor }).catch(() => ({ ok: false as const }));
  // Kept when the email fails: the link works and can be shared another way.
  if (!sent.ok) return { ...fail("The link was made, but the email could not be sent. Copy the link and share it yourself."), link: url };
  return done(`Invite emailed to ${email}.`, { link: url });
}

/** A new link for an unused invite, Open or Expired. The old link stops working and the 30 days restart. */
export async function renewFeedbackInviteAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const access = await authorizeAction("feedback:approve");
  if (!access.ok) return fail(access.error);
  const id = formData.get("id");
  if (typeof id !== "string" || !id) return fail("Missing invite.");
  if (!(await limit("invite:actor", access.user.id)).ok) return fail(TOO_MANY);

  try {
    const link = await newInviteLink();
    const row = await withTx(async (tx) => {
      const before = await tx.feedbackInvites.get(id);
      if (!before || !(await tx.feedbackInvites.renew(id, link.tokenHash, link.expiresAt))) return null;
      // An Expired invite may have been followed by another one to the same person.
      if (before.email) await tx.feedbackInvites.revokeUnusedTo(before.email, new Date(), id);
      await audit({ action: "feedback.invite.renewed", actor: access.user, entityType: "FeedbackInvite", entityId: id, before: { expiresAt: before.expiresAt }, after: { expiresAt: link.expiresAt } }, tx);
      return before;
    });
    if (!row) return fail("That invite was already used or revoked.");
    await forgetKept(TAGS.feedbackInvites);
    revalidatePath(INVITES_PATH);
    return done(`New link for ${row.name}. The previous link no longer works.`, { link: link.url });
  } catch (error) {
    return logged("feedback invite renew failed", error);
  }
}

export async function revokeFeedbackInviteAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const access = await authorizeAction("feedback:approve");
  if (!access.ok) return fail(access.error);
  const id = formData.get("id");
  if (typeof id !== "string" || !id) return fail("Missing invite.");

  try {
    const revoked = await withTx(async (tx) => {
      if (!(await tx.feedbackInvites.revoke(id, new Date()))) return false;
      await audit({ action: "feedback.invite.revoked", actor: access.user, entityType: "FeedbackInvite", entityId: id }, tx);
      return true;
    });
    if (!revoked) return fail("That invite was already used or revoked.");
  } catch (error) {
    return logged("feedback invite revoke failed", error);
  }
  await forgetKept(TAGS.feedbackInvites);
  revalidatePath(INVITES_PATH);
  return done("Invite revoked. Its link no longer works.");
}
