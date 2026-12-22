import type { Permission } from "@/lib/auth/permissions";

/** Who hears about a ready draft: people who can publish it and manage the queue. */
export const READY_PERMISSIONS = ["publishBlog", "generateAI", "editBlog"] as const satisfies readonly Permission[];

export interface NotifyDeps<TRole extends string> {
  roles(): Promise<readonly TRole[]>;
  roleCan(role: TRole, permission: Permission): Promise<boolean>;
  emailsOf(role: TRole): Promise<string[]>;
  claim(key: string): Promise<boolean>;
  release(key: string): Promise<void>;
  /** True when at least one message was accepted. */
  send(recipients: string[]): Promise<boolean>;
}

/**
 * One email for each topic. The claim is taken before sending, so a repeated
 * step sends nothing; it is given back only when nobody was sent the email, and
 * the error makes QStash try the step again.
 */
export async function notifyReady<TRole extends string>(topicId: string, deps: NotifyDeps<TRole>): Promise<void> {
  const allowed = await Promise.all(
    (await deps.roles()).map(async (role) => ((await Promise.all(READY_PERMISSIONS.map((permission) => deps.roleCan(role, permission)))).every(Boolean) ? role : null)),
  );
  const emails = await Promise.all(allowed.filter((role) => role !== null).map((role) => deps.emailsOf(role)));
  const recipients = [...new Set(emails.flat())];
  if (recipients.length === 0) return;

  const key = `blog-topic-ready:${topicId}`;
  if (!(await deps.claim(key))) return;
  const sent = await deps.send(recipients).catch(() => false);
  if (sent) return;
  await deps.release(key);
  throw new Error("The draft ready email was not sent");
}
